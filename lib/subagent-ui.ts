import type { ExtensionStatusItem, ExtensionWidgetItem } from "./types";
import type { SubagentItem } from "./subagent";

/** Hide only pi-subagents' old input shelf; all other extension UI remains intact. */
export function filterNativeSubagentShelf(
  statuses: ExtensionStatusItem[],
  widgets: ExtensionWidgetItem[],
): { statuses: ExtensionStatusItem[]; widgets: ExtensionWidgetItem[] } {
  return {
    statuses: statuses.filter((status) => status.key !== "subagents"),
    widgets: widgets.filter((widget) => widget.key !== "agents"),
  };
}

function withoutAnsi(value: string): string {
  return value.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "");
}

/**
 * A persisted Agent result can only say `background`; that must not make an
 * old session look permanently active. The hidden native shelf remains the
 * authoritative live-process signal, so reconcile its currently rendered
 * agents into the richer web records before discarding the shelf visually.
 */
export function reconcileNativeSubagentActivity(
  items: SubagentItem[],
  statuses: ExtensionStatusItem[],
  widgets: ExtensionWidgetItem[],
): SubagentItem[] {
  const statusText = statuses.find((status) => status.key === "subagents")?.text ?? "";
  const nativeRunningCount = Number(withoutAnsi(statusText).match(/(\d+)\s+running\s+agents?/i)?.[1] ?? 0);
  const widgetText = withoutAnsi(widgets.find((widget) => widget.key === "agents")?.lines.join("\n") ?? "");
  const candidates = items.map((item, index) => ({ item, index })).filter(({ item }) => /background|started/i.test(item.status));
  const active = new Set<number>();

  for (const { item, index } of candidates) {
    const identities = [item.details.agentId, item.details.description, item.details.displayName]
      .filter((value): value is string => Boolean(value && value.trim()));
    if (identities.some((value) => widgetText.includes(value))) active.add(index);
  }

  // Status-only widget modes expose a count but no rows. Assign any remaining
  // live slots to the newest unresolved background records.
  let remaining = Math.max(0, nativeRunningCount - active.size);
  for (let offset = candidates.length - 1; offset >= 0 && remaining > 0; offset--) {
    const index = candidates[offset].index;
    if (active.has(index)) continue;
    active.add(index);
    remaining -= 1;
  }

  return items.map((item, index) => {
    if (!/background|started/i.test(item.status)) return item;
    const status = active.has(index) ? "running" : "unknown";
    return { ...item, status, details: { ...item.details, status } };
  });
}
