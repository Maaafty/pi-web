"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { sendAgentCommand } from "@/lib/agent-client";
import { copyText } from "@/lib/clipboard";
import {
  isSubagentRunning,
  parseVerboseSubagentFallback,
  type SubagentConversationEntry,
  type SubagentItem,
} from "@/lib/subagent";
import { useI18n } from "@/hooks/useI18n";
import { MarkdownBody } from "./MarkdownBody";

function statusColor(item: SubagentItem): string {
  if (isSubagentRunning(item.status)) return "#eab308";
  if (item.details.error || /error|failed/i.test(item.status)) return "#f87171";
  if (/complete|completed|success/i.test(item.status)) return "#22c55e";
  return "var(--text-dim)";
}

const button: React.CSSProperties = {
  padding: "5px 8px",
  border: "1px solid var(--border)",
  borderRadius: 5,
  background: "var(--bg)",
  color: "var(--text-muted)",
  cursor: "pointer",
  fontSize: 11,
};

export function SubagentConversation({ entries }: { entries: SubagentConversationEntry[] }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(() => new Set());
  if (!entries.length) return <div style={{ color: "var(--text-dim)", fontSize: 12 }}>{t("subagent.noLog")}</div>;

  const allExpanded = expanded.size === entries.length;
  return (
    <div aria-label={t("subagent.logTitle")}>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 7 }}>
        <button
          type="button"
          style={button}
          onClick={() => setExpanded(allExpanded ? new Set() : new Set(entries.map((_, index) => index)))}
        >
          {allExpanded ? t("subagent.collapseAll") : t("subagent.expandAll")}
        </button>
      </div>
      <div style={{ display: "grid", gap: 6 }}>
        {entries.map((entry, index) => {
          const open = expanded.has(index);
          const label = entry.kind === "toolCall"
            ? `${t("subagent.toolCall")}${entry.name ? `: ${entry.name}` : ""}`
            : entry.kind === "toolResult"
              ? `${t("subagent.toolResult")}${entry.name ? `: ${entry.name}` : ""}`
              : t(`subagent.${entry.kind}`);
          const preview = entry.text.replace(/\s+/g, " ").trim().slice(0, 180);
          return (
            <section
              key={`${entry.kind}-${index}`}
              style={{
                border: "1px solid var(--border)",
                borderLeft: `3px solid ${entry.isError ? "#f87171" : entry.kind === "user" ? "var(--accent)" : "var(--border)"}`,
                borderRadius: 5,
                background: entry.kind === "toolCall" || entry.kind === "toolResult" ? "var(--tool-bg)" : "transparent",
                fontSize: 12,
                minWidth: 0,
                overflow: "hidden",
              }}
            >
              <button
                type="button"
                onClick={() => setExpanded((current) => {
                  const next = new Set(current);
                  if (next.has(index)) next.delete(index); else next.add(index);
                  return next;
                })}
                aria-expanded={open}
                style={{ display: "flex", alignItems: "center", gap: 7, width: "100%", padding: "7px 9px", border: 0, background: "transparent", color: "var(--text)", cursor: "pointer", textAlign: "left" }}
              >
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" style={{ flexShrink: 0, transform: open ? "rotate(90deg)" : "none", transition: "transform .12s" }}><path d="m3 1.5 4 3.5-4 3.5" /></svg>
                <b style={{ color: entry.isError ? "#f87171" : "var(--text-muted)", flexShrink: 0 }}>{label}</b>
                {!open && preview && <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--text-dim)" }}>{preview}</span>}
              </button>
              {open && (
                <div style={{ padding: "0 10px 9px 26px" }}>
                  {entry.kind === "toolCall" || entry.kind === "toolResult" || entry.kind === "thinking" ? (
                    <pre style={{ whiteSpace: "pre-wrap", margin: 0, overflow: "auto", overflowWrap: "anywhere", color: entry.isError ? "#f87171" : "var(--text-muted)" }}>{entry.text}</pre>
                  ) : (
                    <MarkdownBody>{entry.text}</MarkdownBody>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function SubagentPanel({ items, sessionId, mobile }: { items: SubagentItem[]; sessionId?: string; mobile: boolean }) {
  const { t } = useI18n();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [entries, setEntries] = useState<SubagentConversationEntry[]>([]);
  const [usedFallback, setUsedFallback] = useState(false);
  const [busy, setBusy] = useState(false);
  const [steer, setSteer] = useState("");
  const [error, setError] = useState<string | null>(null);

  const selected = selectedKey ? items.find((item) => item.key === selectedKey) : undefined;
  const runningCount = useMemo(() => items.filter((item) => isSubagentRunning(item.status)).length, [items]);

  useEffect(() => {
    if (items.length === 0) {
      setSelectedKey(null);
      setEntries([]);
      setUsedFallback(false);
      setError(null);
      return;
    }
    if (selectedKey && !items.some((item) => item.key === selectedKey)) {
      setSelectedKey(mobile ? null : items[0].key);
      setEntries([]);
      setUsedFallback(false);
      setError(null);
      return;
    }
    if (!mobile && !selectedKey) setSelectedKey(items[0].key);
  }, [items, mobile, selectedKey]);

  const resetDetail = useCallback((key: string | null) => {
    setSelectedKey(key);
    setEntries([]);
    setUsedFallback(false);
    setSteer("");
    setError(null);
  }, []);

  const loadConversation = useCallback(async (allowVerboseFallback: boolean) => {
    if (!sessionId || !selected?.details.agentId) {
      setError(t("subagent.unavailable"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (selected.details.outputFile) {
        try {
          const response = await sendAgentCommand<{ entries?: SubagentConversationEntry[] }>(sessionId, {
            type: "subagent_get_transcript",
            agentId: selected.details.agentId,
            outputFile: selected.details.outputFile,
          });
          if (Array.isArray(response.entries)) {
            setEntries(response.entries);
            setUsedFallback(false);
            return;
          }
        } catch {
          if (!allowVerboseFallback) throw new Error("Transcript unavailable");
        }
      }
      if (!allowVerboseFallback) return;
      const response = await sendAgentCommand<{ content?: string | Array<{ type?: string; text?: string }>; result?: string }>(sessionId, {
        type: "subagent_get_result",
        agentId: selected.details.agentId,
        verbose: true,
      });
      const text = typeof response.content === "string"
        ? response.content
        : Array.isArray(response.content)
          ? response.content.map((block) => block.text ?? "").join("\n")
          : response.result ?? "";
      setEntries(parseVerboseSubagentFallback(text));
      setUsedFallback(true);
    } catch {
      setError(t("subagent.fetchFailed"));
    } finally {
      setBusy(false);
    }
  }, [selected, sessionId, t]);

  // Loading a transcript is read-only. Never auto-call get_subagent_result,
  // because terminal result retrieval can consume an extension notification.
  useEffect(() => {
    if (!selected?.details.outputFile) return;
    void loadConversation(false);
  }, [loadConversation, selected?.key, selected?.details.outputFile]);

  useEffect(() => {
    if (!selected?.details.outputFile || !isSubagentRunning(selected.status)) return;
    const timer = setInterval(() => { void loadConversation(false); }, 3000);
    return () => clearInterval(timer);
  }, [loadConversation, selected?.details.outputFile, selected?.status]);

  const submitSteer = async () => {
    if (!sessionId || !selected?.details.agentId || !steer.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await sendAgentCommand(sessionId, { type: "subagent_steer", agentId: selected.details.agentId, message: steer.trim() });
      setSteer("");
    } catch {
      setError(t("subagent.steerFailed"));
    } finally {
      setBusy(false);
    }
  };

  if (!items.length) {
    return <div role="status" style={{ padding: 16, background: "var(--bg-panel)", borderBottom: "1px solid var(--border)", color: "var(--text-muted)", fontSize: 12 }}>{t("subagent.empty")}</div>;
  }

  const list = (
    <nav aria-label={t("subagent.agents")} style={{ width: mobile ? "100%" : 320, flexShrink: 0, borderRight: mobile ? undefined : "1px solid var(--border)", padding: 8, overflow: "auto" }}>
      <div style={{ padding: "4px 6px 9px", color: "var(--text-muted)", fontSize: 11 }}>
        {t("subagent.agentCount", { count: items.length })} · {t("subagent.runningCount", { count: runningCount })}
      </div>
      <div style={{ display: "grid", gap: 4 }}>
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => resetDetail(item.key)}
            aria-current={item.key === selected?.key ? "true" : undefined}
            style={{ textAlign: "left", padding: 8, border: "none", borderRadius: 5, background: item.key === selected?.key ? "var(--bg-selected)" : "transparent", color: "var(--text)", cursor: "pointer" }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: "50%", background: statusColor(item), flexShrink: 0 }} />
              <b style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 12 }}>{item.details.displayName ?? item.details.subagentType ?? t("subagent.unknown")}</b>
            </div>
            <div style={{ marginTop: 3, fontSize: 11, color: "var(--text-muted)" }}>{item.status} · {item.details.modelName ?? "—"}</div>
            <div style={{ marginTop: 2, fontSize: 10, color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.details.description ?? item.details.agentId ?? item.toolCallId}</div>
          </button>
        ))}
      </div>
    </nav>
  );

  const detail = selected ? (
    <article aria-label={t("subagent.agentDetails")} style={{ padding: 12, minWidth: 0, flex: 1, overflow: "auto" }}>
      <header style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <b>{selected.details.displayName ?? selected.details.subagentType ?? t("subagent.unknown")}</b>
        <span style={{ color: statusColor(selected) }}>{selected.status}</span>
        <span style={{ marginLeft: "auto" }} />
        <button type="button" style={button} disabled={busy || !selected.details.agentId} onClick={() => void loadConversation(true)}>{t("i18n.refresh")}</button>
        <button type="button" style={button} disabled={!entries.length} onClick={() => void copyText(entries.map((entry) => `[${entry.kind}${entry.name ? `:${entry.name}` : ""}] ${entry.text}`).join("\n\n"))}>{t("i18n.copy")}</button>
      </header>
      <p style={{ fontSize: 12, color: "var(--text-muted)" }}>{selected.details.description ?? selected.details.subagentType ?? "—"}</p>
      <div style={{ fontSize: 11, color: "var(--text-dim)", display: "flex", flexWrap: "wrap", gap: 10 }}>
        <span>ID: {selected.details.agentId ?? selected.toolCallId}</span>
        <span>{selected.details.modelName ?? "—"}</span>
        {selected.details.toolUses !== undefined && <span>{t("subagent.toolUses", { count: selected.details.toolUses })}</span>}
        {selected.details.turnCount !== undefined && <span>{selected.details.turnCount}/{selected.details.maxTurns ?? "?"} {t("subagent.turns")}</span>}
        {selected.details.tokens !== undefined && <span>{typeof selected.details.tokens === "number" ? `${selected.details.tokens.toLocaleString()} ${t("session.tokens")}` : selected.details.tokens}</span>}
        {selected.details.durationMs !== undefined && <span>{(selected.details.durationMs / 1000).toFixed(1)}s</span>}
        <span>{selected.details.cost !== undefined ? `$${selected.details.cost.toFixed(4)}` : t("subagent.costUnavailable")}</span>
      </div>
      {error && <div role="alert" style={{ color: "#f87171", fontSize: 12, marginTop: 8 }}>{error}</div>}
      {!selected.details.agentId && <div style={{ color: "var(--text-dim)", fontSize: 12, marginTop: 8 }}>{t("subagent.liveControlsUnavailable")}</div>}
      {isSubagentRunning(selected.status) && (
        <div style={{ display: "flex", gap: 6, margin: "10px 0" }}>
          <input value={steer} onChange={(event) => setSteer(event.target.value)} maxLength={4000} placeholder={t("subagent.steerPlaceholder")} aria-label={t("subagent.steerPlaceholder")} style={{ flex: 1, minWidth: 0, padding: "5px 7px", border: "1px solid var(--border)", borderRadius: 5, background: "var(--bg)", color: "var(--text)" }} />
          <button type="button" style={button} disabled={busy || !steer.trim() || !selected.details.agentId} onClick={() => void submitSteer()}>{t("chat.steer")}</button>
        </div>
      )}
      {!entries.length && selected.details.resultPreview && <div style={{ marginTop: 12, maxHeight: 160, overflow: "auto", padding: 8, borderRadius: 5, background: "var(--bg)", color: "var(--text-muted)", whiteSpace: "pre-wrap", fontSize: 12 }}>{selected.details.resultPreview}</div>}
      <div style={{ marginTop: 12 }}><SubagentConversation entries={entries} /></div>
      {usedFallback && <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 8 }}>{t("subagent.fallbackNote")}</div>}
    </article>
  ) : null;

  if (mobile) {
    return (
      <div style={{ minHeight: 280, maxHeight: "calc(100dvh - 40px)", overflow: "auto", background: "var(--bg-panel)", borderBottom: "1px solid var(--border)" }}>
        {selected ? (
          <>
            <button type="button" style={{ ...button, margin: 8 }} onClick={() => resetDetail(null)}>{t("subagent.back")}</button>
            {detail}
          </>
        ) : list}
      </div>
    );
  }

  return <div style={{ display: "flex", minHeight: 330, maxHeight: "min(650px, 75vh)", background: "var(--bg-panel)", borderBottom: "1px solid var(--border)" }}>{list}{detail}</div>;
}
