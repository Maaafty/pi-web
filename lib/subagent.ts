import type { AgentMessage, ToolResultMessage } from "./types";

export interface SubagentDetails {
  displayName?: string;
  description?: string;
  subagentType?: string;
  modelName?: string;
  tags?: string[];
  toolUses?: number;
  tokens?: string | number;
  turnCount?: number;
  maxTurns?: number;
  durationMs?: number;
  status?: string;
  agentId?: string;
  error?: string;
  outputFile?: string;
  resultPreview?: string;
  cost?: number;
  usage?: Record<string, unknown>;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function parseSubagentDetails(value: unknown, fallback?: unknown): SubagentDetails {
  const source = record(value);
  const tags = Array.isArray(source.tags)
    ? source.tags.filter((tag): tag is string => typeof tag === "string")
    : undefined;
  const usage = record(source.usage);
  const costRecord = record(source.cost);
  const usageCost = record(usage.cost);

  return {
    displayName: text(source.displayName),
    description: text(source.description),
    subagentType: text(source.subagentType),
    modelName: text(source.modelName),
    tags,
    toolUses: numberValue(source.toolUses),
    tokens: typeof (source.tokens ?? source.totalTokens) === "string" || numberValue(source.tokens ?? source.totalTokens) !== undefined
      ? (source.tokens ?? source.totalTokens) as string | number
      : undefined,
    turnCount: numberValue(source.turnCount),
    maxTurns: numberValue(source.maxTurns),
    durationMs: numberValue(source.durationMs),
    status: text(source.status),
    agentId: text(source.agentId) ?? text(source.id),
    error: text(source.error),
    outputFile: text(source.outputFile) ?? (typeof fallback === "string" ? fallback.match(/Output file:\s*([^\r\n]+)/i)?.[1]?.trim() : undefined),
    resultPreview: text(source.resultPreview) ?? (typeof fallback === "string" ? fallback : undefined),
    cost: numberValue(source.cost)
      ?? numberValue(costRecord.total)
      ?? numberValue(usageCost.total),
    usage: Object.keys(usage).length > 0 ? usage : undefined,
  };
}

export function parseSubagentResultText(output: string): SubagentDetails {
  const pick = (pattern: RegExp) => output.match(pattern)?.[1]?.trim();
  const duration = pick(/duration\s*:\s*([\d.]+\s*(?:ms|s|m))/i);
  let durationMs: number | undefined;
  if (duration) {
    const match = duration.match(/^([\d.]+)\s*(ms|s|m)$/i);
    if (match) {
      durationMs = Number(match[1]) * (match[2].toLowerCase() === "m" ? 60_000 : match[2].toLowerCase() === "s" ? 1_000 : 1);
    }
  }

  return {
    agentId: pick(/agent(?:\s+id)?\s*:\s*([^\s|]+)/i),
    outputFile: pick(/output\s+file\s*:\s*([^\r\n]+)/i),
    status: pick(/status\s*:\s*([^|\n]+)/i),
    toolUses: Number(pick(/tool\s*uses?\s*:\s*(\d+)/i)) || undefined,
    tokens: pick(/(?:tokens?|lifetime tokens?)\s*:\s*([^|\n]+)/i)
      ?? pick(/\|\s*([\d.]+[kKmM]?\s+tokens?)\s*(?:\||$)/i),
    durationMs,
  };
}

export function mergeSubagentDetails(
  previous: SubagentDetails,
  next: SubagentDetails,
): SubagentDetails {
  return Object.fromEntries(
    Object.entries({ ...previous, ...next })
      .filter(([, value]) => value !== undefined && value !== ""),
  ) as SubagentDetails;
}

export function parseSubagentToolResult(
  details: unknown,
  output: string,
): SubagentDetails {
  return mergeSubagentDetails(
    parseSubagentResultText(output),
    parseSubagentDetails(details, output),
  );
}

export function subagentResultSummary(details: SubagentDetails): string | undefined {
  return details.error ?? details.resultPreview ?? details.outputFile;
}

export function validateSubagentControl(
  command: unknown,
): { agentId: string; message?: string } | { error: string } {
  if (!command || typeof command !== "object") {
    return { error: "Invalid subagent control request" };
  }

  const { agentId, message } = command as { agentId?: unknown; message?: unknown };
  if (typeof agentId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(agentId)) {
    return { error: "Invalid subagent agent ID" };
  }
  if (message !== undefined && (
    typeof message !== "string"
    || !message.trim()
    || message.length > 4_000
  )) {
    return { error: "Subagent steering message must be 1-4000 characters" };
  }

  return message === undefined
    ? { agentId }
    : { agentId, message: message.trim() };
}

export function isSubagentTool(name: string | undefined): boolean {
  return name === "Agent" || name === "get_subagent_result" || name === "steer_subagent";
}

export interface SubagentItem {
  /** Stable local fallback when pi did not include an agent id yet. */
  key: string;
  toolCallId?: string;
  details: SubagentDetails;
  status: string;
}

export interface SubagentConversationEntry {
  kind: "user" | "assistant" | "thinking" | "toolCall" | "toolResult";
  text: string;
  name?: string;
  isError?: boolean;
}

export function isSubagentRunning(status: string | undefined): boolean {
  return /running|pending|started|queued/i.test(status ?? "");
}

function mergeSubagentStatus(previous: string, next: string): string {
  const terminal = /complete|completed|error|failed|cancelled|canceled|stopped/i;
  return terminal.test(previous) && !terminal.test(next) ? previous : next;
}

function resultText(result: ToolResultMessage | undefined): string {
  return result?.content.filter((block): block is { type: "text"; text: string } => block.type === "text")
    .map((block) => block.text).join("\n") ?? "";
}

function taskNotificationItem(content: string): SubagentItem | null {
  if (!content.includes("<task-notification>")) return null;
  const value = (name: string) => content.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "i"))?.[1]?.trim();
  const agentId = value("task-id");
  if (!agentId) return null;
  const rawStatus = value("status") ?? "complete";
  const status = /^error\b/i.test(rawStatus) ? "error" : rawStatus;
  const summary = value("result") ?? value("summary");
  const usageText = value("usage") ?? "";
  const metric = (name: string) => {
    const raw = usageText.match(new RegExp(`<${name}>([\\d.]+)</${name}>`, "i"))?.[1];
    return raw === undefined ? undefined : Number(raw);
  };
  const details: SubagentDetails = {
    agentId,
    status,
    error: /^error\b/i.test(rawStatus) ? rawStatus : undefined,
    outputFile: value("output-file"),
    resultPreview: summary,
    tokens: metric("total_tokens"),
    toolUses: metric("tool_uses"),
    durationMs: metric("duration_ms"),
  };
  return { key: agentId, details, status };
}

function itemFromDetails(details: unknown, output: string, toolCallId?: string, input?: Record<string, unknown>): SubagentItem | null {
  const inputDetails: SubagentDetails = {
    description: typeof input?.description === "string" ? input.description : undefined,
    subagentType: typeof input?.subagent_type === "string" ? input.subagent_type : undefined,
    modelName: typeof input?.model === "string" ? input.model : undefined,
  };
  const parsed = mergeSubagentDetails(inputDetails, parseSubagentToolResult(details, output));
  const key = parsed.agentId ?? toolCallId;
  if (!key) return null;
  return { key, toolCallId, details: parsed, status: parsed.status ?? "running" };
}

/** Collapses historical, streaming and extension notification representations into one ordered list. */
export function aggregateSubagents(
  messages: AgentMessage[],
  streamingMessage?: AgentMessage,
  results: Map<string, ToolResultMessage> = new Map(),
): SubagentItem[] {
  const collected: SubagentItem[] = [];
  const add = (candidate: SubagentItem | null) => { if (candidate) collected.push(candidate); };
  for (const message of [...messages, ...(streamingMessage ? [streamingMessage] : [])]) {
    if (message.role === "user") {
      const content = typeof message.content === "string"
        ? message.content
        : message.content.filter((block) => block.type === "text").map((block) => block.text).join("\n");
      add(taskNotificationItem(content));
    }
    if (message.role === "assistant") {
      for (const block of message.content) {
        if (block.type !== "toolCall" || block.toolName !== "Agent") continue;
        const result = results.get(block.toolCallId);
        add(itemFromDetails(result?.details, resultText(result), block.toolCallId, block.input));
      }
    }
    if (message.role === "custom" && message.customType === "subagent-notification") {
      const output = typeof message.content === "string" ? message.content : message.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
      const source = message.details && typeof message.details === "object" ? message.details as Record<string, unknown> : {};
      add(itemFromDetails(source, output, undefined));
      if (Array.isArray(source.others)) {
        for (const other of source.others) add(itemFromDetails(other, output, undefined));
      }
    }
  }
  const seen = new Map<string, SubagentItem>();
  const order: string[] = [];
  for (const item of collected) {
    const previous = seen.get(item.key);
    if (!previous) { seen.set(item.key, item); order.push(item.key); continue; }
    seen.set(item.key, { ...previous, ...item, details: mergeSubagentDetails(previous.details, item.details), status: mergeSubagentStatus(previous.status, item.status) });
  }
  return order.map((key) => seen.get(key)!);
}

/** Parses verbose get_subagent_result output without presenting an opaque raw log. */
export function parseVerboseSubagentFallback(text: string): SubagentConversationEntry[] {
  const entries: SubagentConversationEntry[] = [];
  const header = /^\[(User|Assistant|Thinking|Tool Calls?|Tool Result(?: \(([^)]+)\))?)\]:\s*/gim;
  const matches = [...text.matchAll(header)];
  for (let index = 0; index < matches.length; index++) {
    const match = matches[index];
    const value = text.slice((match.index ?? 0) + match[0].length, matches[index + 1]?.index ?? text.length).trim();
    if (!value) continue;
    const label = match[1].toLowerCase();
    entries.push({
      kind: label === "user" ? "user" : label === "assistant" ? "assistant" : label === "thinking" ? "thinking" : label.startsWith("tool result") ? "toolResult" : "toolCall",
      text: value,
      name: match[2],
    });
  }
  return entries.length ? entries : (text.trim() ? [{ kind: "assistant", text: text.trim() }] : []);
}
