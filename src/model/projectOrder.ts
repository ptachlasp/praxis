/**
 * The order of projects in the project list and timeline. Projects you've dragged keep their
 * place (a list of note paths in the settings); any others follow, alphabetically. Filters only
 * hide projects, so the order is the same whatever is showing.
 */

/** Compares two projects by the saved order, then by name. */
export function compareByOrder(order: string[], a: { path: string; name: string }, b: { path: string; name: string }): number {
  const ia = order.indexOf(a.path);
  const ib = order.indexOf(b.path);
  return (ia < 0 ? Infinity : ia) - (ib < 0 ? Infinity : ib) || a.name.localeCompare(b.name);
}

/**
 * The new saved order after moving `path` just before or after `target` (or to the end when
 * there's no target). `all` is every project in its current order.
 */
export function reorder(all: string[], path: string, target: string | null, before: boolean): string[] {
  const list = all.filter((p) => p !== path);
  const i = target ? list.indexOf(target) : -1;
  const at = i < 0 ? list.length : i + (before ? 0 : 1);
  list.splice(at, 0, path);
  return list;
}

/** The saved order after a project note is renamed or moved. */
export function renameInOrder(order: string[], from: string, to: string): string[] {
  return order.map((p) => (p === from ? to : p));
}
