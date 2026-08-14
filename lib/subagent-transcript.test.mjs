import assert from "node:assert/strict";
import { mkdir, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const subject = await import("./subagent-transcript.ts");
const root = join(tmpdir(), `pi-subagents-${process.getuid?.() ?? 0}`);
const agentId = `test-${process.pid}`;
const dir = join(root, "pi-web-tests", "tasks");
const file = join(dir, `${agentId}.output`);

function line(type, message, id = agentId) { return JSON.stringify({ isSidechain: true, agentId: id, type, message, timestamp: "now", cwd: "/tmp" }); }

test("reads validated transcript lines as structured conversation entries", async () => {
  await mkdir(dir, { recursive: true });
  await writeFile(file, [
    line("user", { role: "user", content: "hello" }),
    line("assistant", { role: "assistant", content: [{ type: "thinking", thinking: "plan" }, { type: "toolCall", name: "read", arguments: { path: "x" } }, { type: "text", text: "done" }] }),
    line("toolResult", { role: "toolResult", toolName: "read", content: [{ type: "text", text: "file" }] }),
  ].join("\n"));
  try {
    const entries = await subject.readSubagentTranscript(agentId, file, "pi-web-tests");
    assert.deepEqual(entries.map((entry) => entry.kind), ["user", "thinking", "toolCall", "assistant", "toolResult"]);
    await assert.rejects(() => subject.readSubagentTranscript(agentId, file, "different-session"), /session/i);
    await assert.rejects(() => subject.readSubagentTranscript("other", file), /path|unavailable/i);
    await assert.rejects(() => subject.readSubagentTranscript(agentId, join(root, "outside.output")), /path/i);
  } finally { await rm(join(root, "pi-web-tests"), { recursive: true, force: true }); }
});

test("rejects transcript symlinks, oversized files, and agent-id mismatches", async (t) => {
  await mkdir(dir, { recursive: true });
  const wrong = join(dir, `${agentId}-wrong.output`);
  const link = join(dir, `${agentId}.output`);
  await writeFile(wrong, line("user", { role: "user", content: "x" }, "other"));
  try {
    await assert.rejects(() => subject.readSubagentTranscript(agentId, wrong), /path/i);
    await writeFile(link, line("user", { role: "user", content: "x" }, "other"));
    await assert.rejects(() => subject.readSubagentTranscript(agentId, link), /entry/i);
    await truncate(link, 20 * 1024 * 1024 + 1);
    await assert.rejects(() => subject.readSubagentTranscript(agentId, link), /file/i);
    await rm(link, { force: true });
    try { await symlink(wrong, link); } catch (error) { if (error?.code === "EPERM") return t.skip("symlink unavailable"); throw error; }
    await assert.rejects(() => subject.readSubagentTranscript(agentId, link), /file/i);
  } finally { await rm(join(root, "pi-web-tests"), { recursive: true, force: true }); }
});
