/**
 * Project groups: an optional `group` property (e.g. Training, Home) that bundles projects
 * together in the project list and timeline, as an alternative to grouping them by status.
 * Group names are matched ignoring case; the spelling shown is the first one found.
 */

/** Shown for projects without a group, always last. */
export const NO_GROUP = "Other";

export const groupKey = (name: string | undefined): string => (name ?? "").trim().toLowerCase();

/**
 * Every group in use, in your order (set by dragging the group headings), then the rest
 * alphabetically. Projects without a group aren't included.
 */
export function groupsInOrder(groups: (string | undefined)[], order: string[]): string[] {
  const names = new Map<string, string>();
  for (const g of groups) {
    const k = groupKey(g);
    if (k && !names.has(k)) names.set(k, g!.trim());
  }
  const rank = (k: string) => {
    const i = order.findIndex((o) => groupKey(o) === k);
    return i < 0 ? Infinity : i;
  };
  return [...names.entries()]
    .sort(([a, an], [b, bn]) => rank(a) - rank(b) || an.localeCompare(bn))
    .map(([, n]) => n);
}

/** The saved group order after renaming a group. */
export function renameGroupInOrder(order: string[], from: string, to: string): string[] {
  const out: string[] = [];
  for (const g of order) {
    const name = groupKey(g) === groupKey(from) ? to.trim() : g;
    if (!out.some((x) => groupKey(x) === groupKey(name))) out.push(name);
  }
  return out;
}
