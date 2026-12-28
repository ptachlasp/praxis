import { parseTaskLine } from "../task/parse";
import type { NoteChange } from "../migrate/itm";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * A project's short name changed in its note: which one went and which came.
 * Only a plain rename counts: the main short is gone from the list and the new main one wasn't there before.
 * A change of capitals only, an added second short or a reordering returns nothing.
 */
export function shortChange(before: string[] | undefined, after: string[]): { old: string; now: string } | undefined {
  const old = before?.[0];
  const now = after[0];
  if (!old || !now) return undefined;
  if (after.some((s) => same(s, old))) return undefined;
  if (before.some((s) => same(s, now))) return undefined;
  return { old, now };
}

/** A task line with every +Old marker written as +New; undefined when the line isn't a task or doesn't use it. */
export function renameShortInLine(line: string, old: string, now: string): string | undefined {
  const task = parseTaskLine(line);
  if (!task) return undefined;
  const hits = task.projects.filter((m) => same(m.name, old) && same(line.slice(m.from, m.to).replace(/^\+/, ""), old));
  if (!hits.length) return undefined;
  let out = line;
  // From the end, so earlier positions stay right.
  for (const m of [...hits].sort((a, b) => b.from - a.from)) out = `${out.slice(0, m.from)}+${now}${out.slice(m.to)}`;
  return out === line ? undefined : out;
}

/** The changes for "Update all tasks": each note with a task using +Old, with its lines before and after. */
export function planShortRename(texts: Map<string, string>, old: string, now: string, skip: (path: string) => boolean = () => false): NoteChange[] {
  const changes: NoteChange[] = [];
  for (const [path, text] of [...texts].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (skip(path) || !text.toLowerCase().includes(`+${old.toLowerCase()}`)) continue;
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const lines = text.split(/\r?\n/);
    const pairs: { before: string; after: string }[] = [];
    const next = lines.map((l) => {
      const r = renameShortInLine(l, old, now);
      if (r === undefined) return l;
      pairs.push({ before: l, after: r });
      return r;
    });
    if (!pairs.length) continue;
    changes.push({ path, text: next.join(eol), summary: [`${pairs.length} task${pairs.length === 1 ? "" : "s"}: +${old} → +${now}`], lines: pairs });
  }
  return changes;
}

/** In a project's properties: the old short replaced by the new one, in the same place. */
export function replaceShort(frontmatter: Record<string, unknown>, old: string, now: string): void {
  const key = Object.keys(frontmatter).find((k) => k.toLowerCase() === "short") ?? "short";
  const current = frontmatter[key];
  const list = Array.isArray(current) ? current.map(String) : typeof current === "string" && current.trim() ? current.split(/[,\s]+/).filter(Boolean) : [];
  const bare = (s: string) => s.replace(/^\+/, "");
  const kept = list.filter((s) => !same(bare(s), now));
  const at = kept.findIndex((s) => same(bare(s), old));
  if (at >= 0) kept[at] = now;
  else kept.unshift(now);
  frontmatter[key] = kept.length === 1 ? kept[0] : kept;
}

/** In a project's properties: the new short first, the old one kept after it ("Keep both"). */
export function keepBothShorts(frontmatter: Record<string, unknown>, old: string, now: string): void {
  const key = Object.keys(frontmatter).find((k) => k.toLowerCase() === "short") ?? "short";
  const current = frontmatter[key];
  const list = Array.isArray(current) ? current.map(String) : typeof current === "string" && current.trim() ? current.split(/[,\s]+/).filter(Boolean) : [];
  const bare = (s: string) => s.replace(/^\+/, "");
  const rest = list.filter((s) => !same(bare(s), now) && !same(bare(s), old));
  frontmatter[key] = [now, old, ...rest];
}

/**
 * Remembers each project's short names, to spot one renamed in the note's properties (0.8).
 * A note that stops being a project for a moment (half-typed properties) or whose short is
 * empty for a moment keeps its last known shorts, so the rename is still seen when it settles.
 */
export class ShortTracker {
  private known = new Map<string, string[]>();
  private seeded = false;

  /** After a rebuild: true when some project's shorts differ from the ones remembered. */
  seen(projects: Iterable<[string, string[]]>): boolean {
    let differs = false;
    for (const [path, shorts] of projects) {
      const before = this.known.get(path);
      if (!before) {
        if (shorts.length) this.known.set(path, [...shorts]);
      } else if (before.join("\n") !== shorts.join("\n")) differs = true;
    }
    if (!this.seeded) {
      this.seeded = true;
      return false;
    }
    return differs;
  }

  /** The shorts have stopped changing: the plain renames since last time. Empty shorts are waited out. */
  settle(projects: Iterable<[string, string[]]>): { path: string; old: string; now: string }[] {
    const out: { path: string; old: string; now: string }[] = [];
    for (const [path, shorts] of projects) {
      if (!shorts.length) continue;
      const change = shortChange(this.known.get(path), shorts);
      this.known.set(path, [...shorts]);
      if (change) out.push({ path, ...change });
    }
    return out;
  }

  /** Our own change: not one to ask about again. */
  set(path: string, shorts: string[]): void {
    this.known.set(path, [...shorts]);
  }

  renamed(oldPath: string, path: string): void {
    const v = this.known.get(oldPath);
    if (!v) return;
    this.known.delete(oldPath);
    this.known.set(path, v);
  }

  forget(path: string): void {
    this.known.delete(path);
  }
}
