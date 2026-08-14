"use client";

import { useEffect, useState } from "react";
import { tightestRemaining, type OpenAICodexUsage } from "@/lib/openai-codex-usage";
import { useI18n } from "@/hooks/useI18n";

interface UsagePanelProps {
  compact?: boolean;
  usage?: OpenAICodexUsage | null;
  onUsageChange?: (usage: OpenAICodexUsage) => void;
}

export function OpenAICodexUsagePanel({
  compact = false,
  usage: controlledUsage,
  onUsageChange,
}: UsagePanelProps) {
  const { t } = useI18n();
  const [internalUsage, setInternalUsage] = useState<OpenAICodexUsage | null>(null);
  const [loading, setLoading] = useState(false);
  const usage = controlledUsage === undefined ? internalUsage : controlledUsage;

  const load = async (refresh = false) => {
    setLoading(true);
    try {
      const response = await fetch(`/api/auth/openai-codex-usage${refresh ? "?refresh=1" : ""}`);
      const next = await response.json() as OpenAICodexUsage;
      setInternalUsage(next);
      onUsageChange?.(next);
    } catch {
      setInternalUsage(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (controlledUsage === undefined) void load();
    // This panel loads once on mount; manual refreshes use the button below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!usage) {
    return (
      <span style={{ color: "var(--text-dim)", fontSize: 11 }}>
        {loading ? t("i18n.loading") : t("quota.unavailable")}
      </span>
    );
  }

  const renderWindow = (label: string, value: OpenAICodexUsage["primary"]) => value && (
    <div>
      <b>{label}</b>: {value.remainingPercent ?? "?"}% {t("quota.remaining")}
      {value.windowDurationMins ? ` · ${Math.round(value.windowDurationMins)}m` : ""}
      {value.resetsAt ? ` · ${t("quota.reset")} ${new Date(value.resetsAt).toLocaleString()}` : ""}
    </div>
  );

  const credits = usage.credits.unlimited
    ? t("quota.unlimited")
    : usage.credits.balance ?? (usage.credits.hasCredits === false ? t("quota.noCredits") : t("models.notProvided"));

  return (
    <div style={{ display: "grid", gap: 7, fontSize: compact ? 11 : 12, color: "var(--text-muted)" }}>
      <div><b>OpenAI</b>{usage.planType ? ` · ${usage.planType}` : ""}</div>
      {usage.status === "connected" ? (
        <>
          {renderWindow(t("quota.primary"), usage.primary)}
          {renderWindow(t("quota.secondary"), usage.secondary)}
          <div>{t("quota.credits")}: {credits}</div>
          {usage.spendControlReached !== null && (
            <div>
              {t("quota.spendControl")}: {usage.spendControlReached ? t("quota.reached") : t("quota.notReached")}
            </div>
          )}
          {usage.individualLimit && (
            <div>
              <b>{t("quota.individualLimit")}</b>
              {usage.individualLimit.limit !== null ? ` · ${t("quota.limit")} ${usage.individualLimit.limit}` : ""}
              {usage.individualLimit.used !== null ? ` · ${t("quota.used")} ${usage.individualLimit.used}` : ""}
              {usage.individualLimit.remaining !== null ? ` · ${t("quota.remaining")} ${usage.individualLimit.remaining}` : ""}
              {usage.individualLimit.remainingPercent !== null ? ` (${usage.individualLimit.remainingPercent}%)` : ""}
              {usage.individualLimit.resetsAt ? ` · ${t("quota.reset")} ${new Date(usage.individualLimit.resetsAt).toLocaleString()}` : ""}
            </div>
          )}
          {usage.rateLimitReachedType && (
            <div>{t("quota.rateLimited")}: {usage.rateLimitReachedType}</div>
          )}
          {usage.stale && <div role="status">{t("quota.stale")}</div>}
          <div>{t("quota.fetchedAt")}: {new Date(usage.fetchedAt).toLocaleString()}</div>
          {usage.error && <div role="alert">{usage.error}</div>}
        </>
      ) : (
        <div role="alert">{usage.error ?? t("quota.unavailable")}</div>
      )}
      <button
        type="button"
        onClick={() => void load(true)}
        disabled={loading}
        style={{
          justifySelf: "start",
          padding: "4px 8px",
          border: "1px solid var(--border)",
          borderRadius: 5,
          background: "var(--bg)",
          color: "var(--text)",
          cursor: loading ? "wait" : "pointer",
        }}
      >
        {loading ? t("i18n.loading") : t("i18n.refresh")}
      </button>
    </div>
  );
}

export function OpenAICodexUsageBadge() {
  const { t } = useI18n();
  const [usage, setUsage] = useState<OpenAICodexUsage | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    fetch("/api/auth/openai-codex-usage")
      .then((response) => response.json())
      .then((data: OpenAICodexUsage) => setUsage(data))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);

  if (usage?.status !== "connected") return null;
  const remaining = tightestRemaining(usage);

  return (
    <div style={{ position: "relative", flexShrink: 0 }}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        title={t("quota.title")}
        aria-expanded={open}
        style={{
          height: 28,
          padding: "0 8px",
          border: "1px solid var(--border)",
          borderRadius: 6,
          background: "var(--bg)",
          color: "var(--text-muted)",
          cursor: "pointer",
          fontSize: 11,
        }}
      >
        OpenAI {remaining === null ? "?" : `${remaining}%`}
      </button>
      {open && (
        <>
          <div onMouseDown={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 190 }} />
          <div
            role="dialog"
            aria-label={t("quota.title")}
            style={{
              position: "fixed",
              right: 12,
              top: 48,
              zIndex: 200,
              width: "min(360px, calc(100vw - 24px))",
              maxHeight: "min(520px, calc(100vh - 72px))",
              overflow: "auto",
              padding: 12,
              border: "1px solid var(--border)",
              borderRadius: 8,
              background: "var(--bg)",
              boxShadow: "0 10px 30px rgba(0,0,0,.2)",
            }}
          >
            <OpenAICodexUsagePanel usage={usage} onUsageChange={setUsage} />
          </div>
        </>
      )}
    </div>
  );
}
