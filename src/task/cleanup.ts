import type { IndexedTask, Model } from "../model/types";
import type { NoteChange } from "../migrate/itm";
import { subtreeLength } from "../undo/lines";

/** A finished task offered for deletion (0.8). */
export interface CleanupItem {
  id: string;
  path: string;
  lineNo: number;
  line: string;
  title: string;
  status: "done" | "cancelled";
  /** The day it was ticked, when the line says. */
  completed?: string;
  /** Ticked to start with: it has a completion date before the chosen day. */
  ticked: boolean;
  /** Subtasks that go with it. */
  subtasks: number;
}

const closed = (t: IndexedTask) => t.status === "done" || t.status === "cancelled";

function descendants(model: Model, t: IndexedTask): IndexedTask[] {
  const out: IndexedTask[] = [];
  for (const id of t.childIds) {
    const c = model.byId.get(id);
    if (!c) continue;
    out.push(c, ...descendants(model, c));
  }
  return out;
}

/**
 * Done and cancelled tasks that could be deleted, for "Delete tasks before <date>".
 * - Finished before that day: listed and ticked.
 * - No completion date on the line: listed, not ticked.
 * - Finished on or after that day: left out.
 * - A task with a subtask still open is left out; a finished subtask of a listed task goes with it.
 */
export function doneTasksBefore(model: Model, before: string): CleanupItem[] {
  const listed = new Set<string>();
  const out: CleanupItem[] = [];
  for (const t of [...model.tasks].sort((a, b) => a.path.localeCompare(b.path) || a.lineNo - b.lineNo)) {
    if (!closed(t)) continue;
    // Goes with a listed parent.
    let up = t.parentId ? model.byId.get(t.parentId) : undefined;
    let covered = false;
    while (up) {
      if (listed.has(up.id)) covered = true;
      up = up.parentId ? model.byId.get(up.parentId) : undefined;
    }
    if (covered) continue;
    const kids = descendants(model, t);
    if (kids.some((k) => !closed(k))) continue;
    const completed = t.completion?.date;
    if (completed && completed >= before) continue;
    listed.add(t.id);
    out.push({ id: t.id, path: t.path, lineNo: t.lineNo, line: t.line, title: t.title, status: t.status as "done" | "cancelled", completed, ticked: !!completed, subtasks: kids.length });
  }
  return out;
}

/**
 * The notes without the picked tasks. Each task goes with everything indented under it
 * (its note and subtasks). A task that's no longer where it was is left alone.
 */
export function planCleanup(texts: Map<string, string>, picked: CleanupItem[]): NoteChange[] {
  const byPath = new Map<string, CleanupItem[]>();
  for (const p of picked) byPath.set(p.path, [...(byPath.get(p.path) ?? []), p]);
  const changes: NoteChange[] = [];
  for (const [path, items] of [...byPath].sort((a, b) => a[0].localeCompare(b[0]))) {
    const text = texts.get(path);
    if (text === undefined) continue;
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const lines = text.split(/\r?\n/);
    const pairs: { before: string; after: string }[] = [];
    // From the bottom, so line numbers above stay right.
    for (const item of [...items].sort((a, b) => b.lineNo - a.lineNo)) {
      if (lines[item.lineNo] !== item.line) continue;
      const n = subtreeLength(lines, item.lineNo);
      const gone = lines.splice(item.lineNo, n);
      pairs.unshift({ before: gone.join("\n"), after: "" });
    }
    if (!pairs.length) continue;
    changes.push({ path, text: lines.join(eol), summary: [`${pairs.length} finished task${pairs.length === 1 ? "" : "s"} deleted`], lines: pairs });
  }
  return changes;
}

/** The day `days` before `today` (ISO dates). */
export function daysBefore(today: string, days: number): string {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}
