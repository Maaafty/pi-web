import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const panelSource = await readFile(new URL("./SubagentPanel.tsx", import.meta.url), "utf8");
const shellSource = await readFile(new URL("./AppShell.tsx", import.meta.url), "utf8");
const chatSource = await readFile(new URL("./ChatWindow.tsx", import.meta.url), "utf8");
const inlineCardSource = await readFile(new URL("./SubagentToolCard.tsx", import.meta.url), "utf8");

test("places the shared Agents entry immediately after System and renders its top panel", () => {
  const systemButton = shellSource.indexOf('ref={systemBtnRef}');
  const agentsButton = shellSource.indexOf('toggleTopPanel("agents", mobile)');
  const followingThemeButton = shellSource.indexOf('{mobile && renderThemeButton(true)}', agentsButton);

  assert.ok(systemButton >= 0 && agentsButton > systemButton);
  assert.ok(followingThemeButton > agentsButton);
  assert.match(shellSource, /activeTopPanel === "agents"[\s\S]*?<SubagentPanel/);
  assert.match(shellSource, /onSubagentsChange=\{handleSubagentsChange\}/);
});

test("aggregates the active conversation and filters both native shelf render sites", () => {
  assert.match(chatSource, /aggregateSubagents\(messages, streamState\.streamingMessage/);
  assert.match(chatSource, /onSubagentsChange\?\.\(subagents\)/);
  assert.equal((chatSource.match(/statuses=\{nativeShelf\.statuses\} widgets=\{nativeShelf\.widgets\}/g) ?? []).length, 2);
});

test("renders structured markdown, thinking, tool calls and mobile list/detail navigation", () => {
  assert.match(panelSource, /<MarkdownBody>\{entry\.text\}<\/MarkdownBody>/);
  assert.match(panelSource, /entry\.kind === "thinking"/);
  assert.match(panelSource, /entry\.kind === "toolCall" \|\| entry\.kind === "toolResult"/);
  assert.match(panelSource, /mobile[\s\S]*setSelectedKey\(null\)/);
  assert.match(panelSource, /subagent_get_transcript/);
  assert.match(panelSource, /useState<ReadonlySet<number>>\(\(\) => new Set\(\)\)/);
  assert.match(panelSource, /subagent\.expandAll/);
});

test("keeps inline Agent cards informational and moves controls to the top panel", () => {
  assert.doesNotMatch(inlineCardSource, /sendAgentCommand|subagent_steer|subagent_get_transcript|steerPlaceholder/);
  assert.match(inlineCardSource, /informational only/);
  assert.match(panelSource, /subagent_steer/);
  assert.match(panelSource, /subagent_get_transcript/);
});
