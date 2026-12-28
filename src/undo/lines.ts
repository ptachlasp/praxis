/** A change Praxis made to a note: the lines at `at` went from `before` to `after`. */
export interface LineChange {
  path: string;
  at: number;
  before: string[];
  after: string[];
}

const matchesAt = (lines: string[], at: number, seq: string[]) =>
  at >= 0 && at + seq.length <= lines.length && seq.every((l, i) => lines[at + i] === l);

/**
 * Puts the `before` lines back in place of the `after` lines. Looks where the change
 * was made first, then for the one place the lines moved to (if lines above were added
 * or removed). Returns null if the lines were edited since or appear more than once,
 * so nothing is overwritten by guesswork.
 */
export function revertText(data: string, change: LineChange): string | null {
  const eol = data.includes("\r\n") ? "\r\n" : "\n";
  const lines = data.split(/\r?\n/);
  let at = change.at;
  if (!matchesAt(lines, at, change.after)) {
    const found: number[] = [];
    for (let i = 0; i + change.after.length <= lines.length; i++) if (matchesAt(lines, i, change.after)) found.push(i);
    if (found.length !== 1) return null;
    at = found[0];
  }
  lines.splice(at, change.after.length, ...change.before);
  return lines.join(eol);
}

/** The most recent changes that can still be undone, newest last. */
export class UndoStack<T extends { change: LineChange; time: number }> {
  private items: T[] = [];
  constructor(
    private max = 20,
    /** How long a change stays undoable with the keyboard, in milliseconds. */
    private ttl = 5 * 60_000,
  ) {}

  push(item: T): void {
    this.items.push(item);
    if (this.items.length > this.max) this.items.shift();
  }

  /** Takes the newest change that hasn't expired. */
  pop(now: number): T | undefined {
    this.items = this.items.filter((i) => now - i.time <= this.ttl);
    return this.items.pop();
  }

  /** Takes a particular change (from a message's Undo button). */
  take(item: T): boolean {
    const i = this.items.indexOf(item);
    if (i < 0) return false;
    this.items.splice(i, 1);
    return true;
  }

  peek(now: number): T | undefined {
    const last = this.items[this.items.length - 1];
    return last && now - last.time <= this.ttl ? last : undefined;
  }
}

/** A task's title as plain words for a message: no +markers, link brackets or emphasis. */
export function plainTitle(title: string): string {
  return (
    title
      .replace(/(^|\s)\+\p{L}[\p{L}\p{N}_-]*/gu, "$1")
      .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/[*_`~=]+/g, "")
      .replace(/\s+/g, " ")
      .trim() || "Task"
  );
}

const indentOf = (line: string) => (/^[ \t]*/.exec(line)?.[0] ?? "").replace(/\t/g, "    ").length;

/** The task line at `at` and the lines indented under it (its subtasks and notes), as a count. */
export function subtreeLength(lines: string[], at: number): number {
  const base = indentOf(lines[at]);
  let end = at + 1;
  let lastContent = at;
  for (; end < lines.length; end++) {
    const l = lines[end];
    if (!l.trim()) continue;
    if (indentOf(l) <= base) break;
    lastContent = end;
  }
  return lastContent - at + 1;
}

/**
 * Removes a task line and everything indented under it. The change remembers a neighbouring
 * line too, so Undo puts the lines back in the right place even if lines above were added since.
 * Returns null if the line isn't where (or what) it was expected to be.
 */
export function deleteLines(data: string, path: string, at: number, expected: string): { text: string; change: LineChange; removed: number } | null {
  const eol = data.includes("\r\n") ? "\r\n" : "\n";
  const lines = data.split(/\r?\n/);
  if (lines[at] !== expected) {
    const found = lines.flatMap((l, i) => (l === expected ? [i] : []));
    if (found.length !== 1) return null;
    at = found[0];
  }
  const n = subtreeLength(lines, at);
  const removed = lines.slice(at, at + n);
  let change: LineChange;
  if (at > 0) change = { path, at: at - 1, before: [lines[at - 1], ...removed], after: [lines[at - 1]] };
  else if (at + n < lines.length) change = { path, at: 0, before: [...removed, lines[at + n]], after: [lines[at + n]] };
  else change = { path, at: 0, before: removed, after: [""] };
  lines.splice(at, n);
  return { text: lines.length ? lines.join(eol) : "", change, removed: n };
}

/** The smallest run of lines that differs between two versions of a note, as an undoable change. */
export function diffLines(path: string, before: string, after: string): LineChange | null {
  if (before === after) return null;
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  // Keep at least one line on the "after" side so Undo can find where to put things back.
  if (endB === start) {
    if (start > 0) start--;
    else if (endA < a.length) {
      endA++;
      endB++;
    }
  }
  return { path, at: start, before: a.slice(start, endA), after: b.slice(start, endB) };
}
