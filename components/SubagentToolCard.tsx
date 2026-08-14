"use client";

import {
  isSubagentTool,
  mergeSubagentDetails,
  parseSubagentToolResult,
  type SubagentDetails,
} from "@/lib/subagent";
import { useI18n } from "@/hooks/useI18n";
import type { ToolCallContent, ToolResultMessage } from "@/lib/types";

function resultText(result?: ToolResultMessage): string {
  return result?.content
    .filter((block): block is { type: "text"; text: string } => block.type === "text")
    .map((block) => block.text)
    .join("\n") ?? "";
}

function detailsFor(block: ToolCallContent, result?: ToolResultMessage): SubagentDetails {
  const input = block.input && typeof block.input === "object"
    ? block.input as Record<string, unknown>
    : {};
  return mergeSubagentDetails({
    description: typeof input.description === "string" ? input.description : undefined,
    subagentType: typeof input.subagent_type === "string" ? input.subagent_type : undefined,
    modelName: typeof input.model === "string" ? input.model : undefined,
  }, parseSubagentToolResult(result?.details, resultText(result)));
}

/**
 * The inline card is deliberately informational only. Refresh, transcript,
 * copy, and steer controls live in the shared Agents panel in the top bar.
 */
export function SubagentToolCard({ block, result }: { block: ToolCallContent; result?: ToolResultMessage; sessionId?: string }) {
  const { t } = useI18n();
  if (!isSubagentTool(block.toolName)) return null;

  const details = detailsFor(block, result);
  const inputAgentId = block.input && typeof block.input === "object"
    ? (block.input as { agent_id?: unknown }).agent_id
    : undefined;

  if (block.toolName !== "Agent") {
    return (
      <div style={{ border: "1px solid var(--border)", borderRadius: 7, padding: "7px 10px", fontSize: 12, background: "var(--tool-bg)" }}>
        <b>{block.toolName}</b>
        <span style={{ marginLeft: 8, color: "var(--text-muted)" }}>{details.agentId ?? (typeof inputAgentId === "string" ? inputAgentId : "")}</span>
        {result?.isError && <div style={{ marginTop: 4, color: "#f87171" }}>{details.error ?? resultText(result)}</div>}
      </div>
    );
  }

  const status = details.status ?? (result?.isError ? "error" : result ? "complete" : "running");
  const active = /running|pending|started|background|queued/i.test(status);
  const failed = Boolean(result?.isError || details.error || /error|failed/i.test(status));
  const terminalSummary = !active ? details.error ?? details.resultPreview : undefined;

  return (
    <section
      aria-label={`Agent: ${details.description ?? details.subagentType ?? status}`}
      style={{
        border: `1px solid ${failed ? "rgba(248,113,113,.45)" : "rgba(59,130,246,.35)"}`,
        borderRadius: 8,
        overflow: "hidden",
        background: "var(--tool-bg)",
        fontSize: 12,
      }}
    >
      <header style={{ padding: "7px 10px", borderBottom: "1px solid var(--border)", display: "flex", gap: 8, alignItems: "center" }}>
        <b style={{ fontFamily: "var(--font-mono)" }}>Agent</b>
        <span style={{ color: failed ? "#f87171" : active ? "#eab308" : "#22c55e" }}>{status}</span>
        <span style={{ marginLeft: "auto", color: "var(--text-dim)" }}>{details.displayName ?? details.subagentType ?? t("subagent.unknown")}</span>
      </header>
      <div style={{ padding: "8px 10px", display: "grid", gap: 5 }}>
        {details.description && <div style={{ fontWeight: 500 }}>{details.description}</div>}
        <div style={{ color: "var(--text-muted)", display: "flex", gap: 10, flexWrap: "wrap" }}>
          {details.agentId && <span>ID: {details.agentId}</span>}
          {details.modelName && <span>{details.modelName}</span>}
          {details.tags?.map((tag) => <span key={tag}>#{tag}</span>)}
          {details.toolUses !== undefined && <span>{t("subagent.toolUses", { count: details.toolUses })}</span>}
          {details.turnCount !== undefined && <span>{details.turnCount}/{details.maxTurns ?? "?"} {t("subagent.turns")}</span>}
          {details.durationMs !== undefined && <span>{(details.durationMs / 1000).toFixed(1)}s</span>}
          {details.tokens !== undefined && <span>{typeof details.tokens === "number" ? `${details.tokens.toLocaleString()} ${t("session.tokens")}` : details.tokens}</span>}
          <span>{details.cost !== undefined ? `$${details.cost.toFixed(4)}` : t("subagent.costUnavailable")}</span>
        </div>
        {terminalSummary && (
          <div style={{ color: failed ? "#f87171" : "var(--text-muted)", display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 3, overflow: "hidden", whiteSpace: "pre-wrap" }}>
            {terminalSummary}
          </div>
        )}
      </div>
    </section>
  );
}
