import { constants } from "fs";
import { lstat, open, realpath } from "fs/promises";
import { tmpdir } from "os";
import { basename, dirname, relative, resolve } from "path";
import type { SubagentConversationEntry } from "./subagent";

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_LINES = 20_000;
const MAX_LINE_BYTES = 512 * 1024;

function safeAgentId(agentId: unknown): agentId is string {
  return typeof agentId === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(agentId);
}

function textContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.filter((part): part is { type: string; text?: string; thinking?: string } => !!part && typeof part === "object" && typeof (part as { type?: unknown }).type === "string")
    .map((part) => part.type === "thinking" ? part.thinking ?? "" : part.text ?? "").filter(Boolean).join("\n");
}

function entryFromRecord(value: unknown, agentId: string): SubagentConversationEntry[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid subagent transcript entry");
  const entry = value as Record<string, unknown>;
  if (entry.isSidechain !== true || entry.agentId !== agentId || !entry.message || typeof entry.message !== "object") throw new Error("Invalid subagent transcript entry");
  const message = entry.message as Record<string, unknown>;
  if (entry.type === "toolResult" || message.role === "toolResult") return [{ kind: "toolResult", text: textContent(message.content), name: typeof message.toolName === "string" ? message.toolName : undefined, isError: message.isError === true }];
  if (message.role === "assistant") {
    const blocks = Array.isArray(message.content) ? message.content : [];
    return blocks.flatMap((block): SubagentConversationEntry[] => {
      if (!block || typeof block !== "object") return [];
      const value = block as Record<string, unknown>;
      if (value.type === "thinking" && typeof value.thinking === "string") return [{ kind: "thinking", text: value.thinking }];
      if (value.type === "toolCall") {
        const name = typeof value.name === "string" ? value.name : typeof value.toolName === "string" ? value.toolName : undefined;
        const input = value.arguments ?? value.input ?? {};
        return [{ kind: "toolCall", name, text: typeof input === "string" ? input : JSON.stringify(input, null, 2) ?? "{}" }];
      }
      if (value.type === "text" && typeof value.text === "string") return [{ kind: "assistant", text: value.text }];
      return [];
    });
  }
  return [{ kind: "user", text: textContent(message.content) }];
}

/** Read only the extension's own agent transcript path. This is deliberately not a general file API. */
export async function readSubagentTranscript(agentId: unknown, outputFile: unknown, parentSessionId?: string): Promise<SubagentConversationEntry[]> {
  if (!safeAgentId(agentId) || typeof outputFile !== "string" || !outputFile) throw new Error("Invalid subagent transcript request");
  if (basename(outputFile) !== `${agentId}.output`) throw new Error("Invalid subagent transcript path");
  const root = resolve(tmpdir(), `pi-subagents-${process.getuid?.() ?? 0}`);
  let resolvedRoot: string;
  let resolvedFile: string;
  try {
    const stat = await lstat(outputFile);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_BYTES) throw new Error("Invalid subagent transcript file");
    [resolvedRoot, resolvedFile] = await Promise.all([realpath(root), realpath(outputFile)]);
  } catch (error) {
    throw new Error(error instanceof Error && error.message === "Invalid subagent transcript file" ? error.message : "Subagent transcript is unavailable");
  }
  const pathRelative = relative(resolvedRoot, resolvedFile);
  if (!pathRelative || pathRelative.startsWith("..") || resolve(resolvedRoot, pathRelative) !== resolvedFile) throw new Error("Invalid subagent transcript path");
  if (parentSessionId && basename(dirname(dirname(resolvedFile))) !== parentSessionId) throw new Error("Invalid subagent transcript session");
  let handle;
  try {
    handle = await open(resolvedFile, constants.O_RDONLY | constants.O_NOFOLLOW);
    const openedStat = await handle.stat();
    if (!openedStat.isFile() || openedStat.size > MAX_BYTES) throw new Error("Invalid subagent transcript file");
    const file = await handle.readFile("utf8");
    const lines = file.split("\n").filter(Boolean);
    if (lines.length > MAX_LINES || lines.some((line) => Buffer.byteLength(line) > MAX_LINE_BYTES)) throw new Error("Subagent transcript is too large");
    return lines.flatMap((line) => {
      let parsed: unknown;
      try { parsed = JSON.parse(line); } catch { throw new Error("Invalid subagent transcript entry"); }
      return entryFromRecord(parsed, agentId);
    });
  } finally {
    await handle?.close();
  }
}
