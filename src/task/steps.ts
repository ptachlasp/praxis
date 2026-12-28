import { subtreeLength } from "../undo/lines";
import { formatTaskLine } from "./format";
import { parseTaskLine } from "./parse";
import { Schedule, StepGap } from "./types";
import { updateTaskLine } from "./update";

/**
 * Editing a sequence's steps from the edit window (0.8.11). Pure: works on a note's lines.
 *
 * The steps are the numbered task lines directly under the parent. Each step keeps the lines under
 * it (its note, its own subtasks) when it moves. Bulleted subtasks and notes under the parent stay
 * where they are.
 */

export interface StepEdit {
  /** Position of an existing step (0-based, in the order they're written); none for a new step. */
  from?: number;
  title: string;
  /** Its own date; null removes it. Undefined leaves it. */
  scheduled?: Schedule | null;
  /** Its gap after the step before; null removes it. Undefined leaves it. */
  after?: StepGap | null;
}

const indentOf = (line: string) => (/^[ \t]*/.exec(line)?.[0] ?? "");
const width = (s: string) => s.replace(/\t/g, "    ").length;

/** The step blocks under the parent at `at`: [start line, line count]. */
export function stepBlocks(lines: string[], at: number): { start: number; count: number }[] {
  const end = at + subtreeLength(lines, at);
  const base = width(indentOf(lines[at]));
  let childIndent: number | undefined;
  const out: { start: number; count: number }[] = [];
  for (let i = at + 1; i < end; i++) {
    const l = lines[i];
    if (!l.trim()) continue;
    const w = width(indentOf(l));
    if (w <= base) break;
    childIndent ??= w;
    if (w !== childIndent) continue;
    const t = parseTaskLine(l);
    if (t && /^\d/.test(t.bullet)) {
      const count = subtreeLength(lines, i);
      out.push({ start: i, count });
      i += count - 1;
    }
  }
  return out;
}

/** Renumbers a numbered list line: "3. [ ] x" → "1. [ ] x". */
const renumber = (line: string, n: number) => line.replace(/^([ \t]*(?:>[ \t]?)*[ \t]*)\d+([.)])/, `$1${n}$2`);

/**
 * Rewrites the steps under the parent at `at` to match `edits`, in that order. Existing steps move
 * with their sub-lines; removed steps go with theirs; new steps are written at the steps' indent.
 */
export function applyStepEdits(lines: string[], at: number, edits: StepEdit[]): string[] {
  const blocks = stepBlocks(lines, at);
  const parentIndent = indentOf(lines[at]);
  const stepIndent = blocks.length ? indentOf(lines[blocks[0].start]) : `${parentIndent}${parentIndent.includes("\t") ? "\t" : "    "}`;
  const built: string[] = [];
  edits.forEach((e, i) => {
    const n = i + 1;
    if (e.from !== undefined && blocks[e.from]) {
      const b = blocks[e.from];
      const chunk = lines.slice(b.start, b.start + b.count);
      let first = renumber(chunk[0], n);
      first = updateTaskLine(first, {
        title: e.title,
        ...(e.scheduled !== undefined ? { scheduled: e.scheduled } : {}),
        ...(e.after !== undefined ? { after: i === 0 ? null : e.after } : {}),
      });
      built.push(first, ...chunk.slice(1));
    } else {
      built.push(
        formatTaskLine({
          title: e.title,
          indent: stepIndent,
          bullet: `${n}.`,
          ...(e.scheduled ? { scheduled: e.scheduled } : {}),
          ...(e.after && i > 0 ? { after: e.after } : {}),
        }),
      );
    }
  });
  // Where the steps go: where the first one was, else at the end of the parent's lines.
  const insertAt = blocks.length ? blocks[0].start : at + subtreeLength(lines, at);
  const drop = new Set<number>();
  for (const b of blocks) for (let k = 0; k < b.count; k++) drop.add(b.start + k);
  const out: string[] = [];
  for (let i = 0; i <= lines.length; i++) {
    if (i === insertAt) out.push(...built);
    if (i < lines.length && !drop.has(i)) out.push(lines[i]);
  }
  return out;
}
