import assert from "node:assert/strict";
import test from "node:test";

const subject = await import("./subagent-ui.ts");

test("filters only the native pi-subagents shelf keys", () => {
  const result = subject.filterNativeSubagentShelf(
    [{ key: "subagents", text: "old" }, { key: "other", text: "kept" }],
    [{ key: "agents", lines: [], placement: "belowEditor" }, { key: "other", lines: [], placement: "aboveEditor" }],
  );
  assert.deepEqual(result.statuses.map((item) => item.key), ["other"]);
  assert.deepEqual(result.widgets.map((item) => item.key), ["other"]);
});

test("uses the hidden native shelf as the live-process authority", () => {
  const items = [
    { key: "old", status: "background", details: { agentId: "old", description: "old task", status: "background" } },
    { key: "live", status: "background", details: { agentId: "live", description: "live task", status: "background" } },
    { key: "done", status: "complete", details: { agentId: "done", status: "complete" } },
  ];
  const reconciled = subject.reconcileNativeSubagentActivity(
    items,
    [{ key: "subagents", text: "1 running agent" }],
    [{ key: "agents", lines: ["Agents", "live task · thinking…"], placement: "belowEditor" }],
  );
  assert.deepEqual(reconciled.map((item) => item.status), ["unknown", "running", "complete"]);

  const historical = subject.reconcileNativeSubagentActivity(items, [], []);
  assert.deepEqual(historical.map((item) => item.status), ["unknown", "unknown", "complete"]);
});
