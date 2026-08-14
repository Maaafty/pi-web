import assert from "node:assert/strict";
import test from "node:test";

const subject = await import("./subagent.ts");

test("parses string tokens and notification id without inventing cost", () => {
  const data = subject.parseSubagentDetails({
    displayName: "worker",
    tokens: "304.5k token",
    tags: ["fast", 4],
    id: "a-1",
  });

  assert.deepEqual(data.tags, ["fast"]);
  assert.equal(data.tokens, "304.5k token");
  assert.equal(data.cost, undefined);
  assert.equal(data.agentId, "a-1");
});

test("extracts real result headers without swallowing later fields", () => {
  const parsed = subject.parseSubagentResultText(
    "Agent: a-1\nType: Luna | Status: running | Tool uses: 3 | 4.2k token | Context: 12% | Duration: 2s",
  );
  const merged = subject.mergeSubagentDetails(
    { displayName: "worker", agentId: "a-1" },
    parsed,
  );

  assert.equal(merged.status, "running");
  assert.equal(merged.tokens, "4.2k token");
  assert.equal(merged.durationMs, 2_000);
  assert.equal(merged.displayName, "worker");
  assert.equal(
    subject.parseSubagentResultText("Output file: /tmp/pi-subagents-1/project with spaces/tasks/a-1.output\nStatus: running").outputFile,
    "/tmp/pi-subagents-1/project with spaces/tasks/a-1.output",
  );
});

test("uses only real nested cost data", () => {
  assert.equal(subject.parseSubagentDetails({ usage: { cost: { total: 0.125 } } }).cost, 0.125);
  assert.equal(subject.parseSubagentDetails({ tokens: "10k token" }).cost, undefined);
});

test("strictly validates only safe subagent ids and steer message size", () => {
  assert.deepEqual(subject.validateSubagentControl({ agentId: "abc:1" }), { agentId: "abc:1" });
  assert.match(subject.validateSubagentControl({ agentId: "../x" }).error, /Invalid/);
  assert.match(subject.validateSubagentControl({ agentId: "x", message: " " }).error, /message/);
  assert.equal(subject.isSubagentTool("Agent"), true);
});

test("aggregates multiple agents in order, updates duplicates, and reads notification others", () => {
  const messages = [
    { role: "assistant", content: [{ type: "toolCall", toolName: "Agent", toolCallId: "call-a", input: { description: "English", model: "m1" } }], model: "", provider: "" },
    { role: "custom", customType: "subagent-notification", content: "中文", display: false, details: { agentId: "b", status: "running", others: [{ agentId: "c", status: "complete" }] } },
    { role: "assistant", content: [{ type: "toolCall", toolName: "Agent", toolCallId: "call-a", input: {} }], model: "", provider: "" },
    { role: "user", content: "<task-notification><task-id>b</task-id><status>Error: failed</status><summary>失败摘要</summary><usage><total_tokens>42</total_tokens><tool_uses>7</tool_uses><duration_ms>1200</duration_ms></usage></task-notification>" },
  ];
  const results = new Map([["call-a", { role: "toolResult", toolCallId: "call-a", content: [{ type: "text", text: "Agent: a\\nStatus: complete" }], details: { agentId: "a", status: "complete" } }]]);
  const items = subject.aggregateSubagents(messages, undefined, results);
  assert.deepEqual(items.map((item) => item.key), ["a", "b", "c"]);
  assert.equal(items[0].status, "complete");
  assert.equal(items[1].status, "error");
  assert.equal(items[1].details.error, "Error: failed");
  assert.equal(items[1].details.tokens, 42);
  assert.equal(items[1].details.toolUses, 7);
  assert.equal(items[1].details.resultPreview, "失败摘要");
});

test("updates background agents from task notifications without replacing their description", () => {
  const messages = [
    { role: "assistant", content: [{ type: "toolCall", toolName: "Agent", toolCallId: "call-a", input: { description: "Inspect files" } }], model: "", provider: "" },
    { role: "toolResult", toolCallId: "call-a", content: [] },
    { role: "user", content: "<task-notification><task-id>a</task-id><status>completed</status><summary>Done</summary><usage><total_tokens>123</total_tokens><tool_uses>4</tool_uses><duration_ms>50</duration_ms></usage></task-notification>" },
  ];
  const results = new Map([["call-a", { role: "toolResult", toolCallId: "call-a", content: [{ type: "text", text: "Agent ID: a\\nStatus: background" }], details: { agentId: "a", status: "background" } }]]);
  const [item] = subject.aggregateSubagents(messages, undefined, results);
  assert.equal(item.status, "completed");
  assert.equal(item.details.description, "Inspect files");
  assert.equal(item.details.resultPreview, "Done");
  assert.equal(item.details.tokens, 123);
  assert.equal(item.details.toolUses, 4);
});

test("splits verbose fallback into readable conversation blocks", () => {
  const entries = subject.parseVerboseSubagentFallback("[User]: hi\n[Assistant]: hello\n[Tool Calls]: {\"x\":1}\n[Tool Result (read)]: ok");
  assert.deepEqual(entries.map((entry) => entry.kind), ["user", "assistant", "toolCall", "toolResult"]);
  assert.equal(entries[3].name, "read");
});
