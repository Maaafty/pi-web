export interface UsageWindow {
  usedPercent: number | null;
  remainingPercent: number | null;
  windowDurationMins: number | null;
  resetsAt: string | null;
}

export interface IndividualLimit {
  source: string | null;
  limit: string | null;
  used: string | null;
  remaining: string | null;
  usedPercent: number | null;
  remainingPercent: number | null;
  resetAfterSeconds: number | null;
  resetsAt: string | null;
}

export interface OpenAICodexUsage {
  status: "connected" | "not_connected" | "unsupported" | "error";
  planType: string | null;
  primary: UsageWindow | null;
  secondary: UsageWindow | null;
  credits: {
    hasCredits: boolean | null;
    unlimited: boolean | null;
    balance: string | null;
  };
  individualLimit: IndividualLimit | null;
  spendControlReached: boolean | null;
  rateLimitReachedType: string | null;
  fetchedAt: string;
  stale: boolean;
  error?: string;
}

export interface OpenAICodexUsageCache {
  at: number;
  accountId: string;
  data: OpenAICodexUsage;
}

export function isFreshOpenAICodexUsageCache(
  cache: OpenAICodexUsageCache | undefined,
  accountId: string,
  now = Date.now(),
  ttlMs = 60_000,
): cache is OpenAICodexUsageCache {
  return Boolean(cache?.accountId === accountId && now - cache.at < ttlMs);
}

export function staleOpenAICodexUsage(
  cache: OpenAICodexUsageCache | undefined,
  accountId: string,
): OpenAICodexUsage | null {
  if (!cache || cache.accountId !== accountId) return null;
  return { ...cache.data, stale: true, error: "OpenAI usage is temporarily unavailable; showing cached data." };
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function pick(source: Record<string, unknown>, ...names: string[]): unknown {
  return names.map((name) => source[name]).find((value) => value !== undefined);
}

function numberValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function stringValue(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function booleanValue(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

export function clampPercent(value: number | null): number | null {
  return value === null ? null : Math.max(0, Math.min(100, value));
}

function resetTimestamp(value: unknown): string | null {
  if (typeof value === "string") {
    const timestamp = Date.parse(value);
    return Number.isNaN(timestamp) ? null : new Date(timestamp).toISOString();
  }
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const date = new Date(value > 1e12 ? value : value * 1000);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function accountIdFromJwt(token: string): string | null {
  const part = token.split(".")[1];
  if (!part || !/^[A-Za-z0-9_-]+$/.test(part)) return null;

  try {
    const padded = part
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(part.length / 4) * 4, "=");
    const binary = atob(padded);
    const payload = JSON.parse(
      new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0))),
    ) as Record<string, unknown>;
    const auth = record(payload["https://api.openai.com/auth"]);
    const accountId = auth.chatgpt_account_id;
    return typeof accountId === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(accountId)
      ? accountId
      : null;
  } catch {
    return null;
  }
}

function normalizeWindow(value: unknown): UsageWindow | null {
  const source = record(value);
  if (Object.keys(source).length === 0) return null;

  const usedPercent = clampPercent(numberValue(pick(source, "usedPercent", "used_percent", "percent_used")));
  const explicitRemaining = numberValue(pick(source, "remainingPercent", "remaining_percent", "percent_remaining"));
  const seconds = numberValue(pick(source, "windowDurationSeconds", "window_duration_seconds", "limit_window_seconds"));

  return {
    usedPercent,
    remainingPercent: clampPercent(explicitRemaining ?? (usedPercent === null ? null : 100 - usedPercent)),
    windowDurationMins: numberValue(pick(source, "windowDurationMins", "window_duration_mins", "limit_window_minutes"))
      ?? (seconds === null ? null : seconds / 60),
    resetsAt: resetTimestamp(pick(source, "resetsAt", "resets_at", "reset_at")),
  };
}

function normalizeIndividualLimit(value: unknown): IndividualLimit | null {
  const source = record(value);
  if (Object.keys(source).length === 0) return null;

  const usedPercent = clampPercent(numberValue(pick(source, "usedPercent", "used_percent")));
  const explicitRemaining = numberValue(pick(source, "remainingPercent", "remaining_percent"));

  return {
    source: stringValue(source.source),
    limit: stringValue(source.limit),
    used: stringValue(source.used),
    remaining: stringValue(source.remaining),
    usedPercent,
    remainingPercent: clampPercent(explicitRemaining ?? (usedPercent === null ? null : 100 - usedPercent)),
    resetAfterSeconds: numberValue(pick(source, "resetAfterSeconds", "reset_after_seconds")),
    resetsAt: resetTimestamp(pick(source, "resetsAt", "reset_at")),
  };
}

export function normalizeOpenAICodexUsage(
  payload: unknown,
  fetchedAt = new Date().toISOString(),
): OpenAICodexUsage {
  const root = record(payload);
  const rateLimit = record(pick(root, "rateLimit", "rate_limit"));
  const credits = record(root.credits);
  const spendControl = record(pick(root, "spendControl", "spend_control"));
  const reached = pick(root, "rateLimitReachedType", "rate_limit_reached_type");
  const reachedRecord = record(reached);
  const planType = pick(root, "planType", "plan_type");

  return {
    status: "connected",
    planType: typeof planType === "string" ? planType : null,
    primary: normalizeWindow(pick(rateLimit, "primary", "primaryWindow", "primary_window")),
    secondary: normalizeWindow(pick(rateLimit, "secondary", "secondaryWindow", "secondary_window")),
    credits: {
      hasCredits: booleanValue(pick(credits, "hasCredits", "has_credits")),
      unlimited: booleanValue(pick(credits, "unlimited", "is_unlimited")),
      balance: stringValue(credits.balance),
    },
    individualLimit: normalizeIndividualLimit(pick(spendControl, "individualLimit", "individual_limit")),
    spendControlReached: booleanValue(spendControl.reached)
      ?? booleanValue(pick(root, "spendControlReached", "spend_control_reached")),
    rateLimitReachedType: typeof reached === "string"
      ? reached
      : typeof reachedRecord.type === "string" ? reachedRecord.type : null,
    fetchedAt,
    stale: false,
  };
}

export function tightestRemaining(
  usage: Pick<OpenAICodexUsage, "primary" | "secondary">,
): number | null {
  const values = [usage.primary?.remainingPercent, usage.secondary?.remainingPercent]
    .filter((value): value is number => value !== null && value !== undefined);
  return values.length > 0 ? Math.min(...values) : null;
}

export function usageError(
  status: OpenAICodexUsage["status"],
  error: string,
): OpenAICodexUsage {
  return {
    status,
    planType: null,
    primary: null,
    secondary: null,
    credits: { hasCredits: null, unlimited: null, balance: null },
    individualLimit: null,
    spendControlReached: null,
    rateLimitReachedType: null,
    fetchedAt: new Date().toISOString(),
    stale: false,
    error,
  };
}
