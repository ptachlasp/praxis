import { isTaskLine, parseTaskLine } from "./parse";
import { updateTaskLine } from "./update";

/**
 * A task's note written under it:
 *
 *     - [ ] Call the bank
 *         note: ask about the fees
 *             and the new card
 *
 * The note line is `note:` (or `- note:`, any case) indented under the task, not under one of its
 * subtasks. Deeper-indented lines after it, up to a blank line, a task or a shallower line, belong
 * to the note.
 */
export interface NoteBlock {
  text: string;
  /** First and last line of the block (zero-based, inclusive). */
  from: number;
  to: number;
  /** The note line's own indent, and its bullet if it has one ("- "). */
  indent: string;
  bullet: string;
}

const NOTE_LINE = /^([ \t]*)((?:[-*+][ \t]+)?)note:[ \t]?(.*)$/i;

function width(s: string): number {
  let w = 0;
  for (const ch of s) w += ch === "\t" ? 4 : 1;
  return w;
}

function indentOf(line: string): number {
  return width(/^[ \t]*/.exec(line)![0]);
}

/** The note under the task on line `at`, if it has one. */
export function readNoteBlock(lines: string[], at: number): NoteBlock | undefined {
  const task = lines[at];
  if (task === undefined || /^[ \t]*>/.test(task)) return undefined;
  const base = indentOf(task);
  for (let i = at + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) return undefined;
    const ind = indentOf(line);
    if (ind <= base) return undefined;
    if (isTaskLine(line)) {
      // A subtask: what's under it is its own.
      while (i + 1 < lines.length && lines[i + 1].trim() && indentOf(lines[i + 1]) > ind) i++;
      continue;
    }
    const m = NOTE_LINE.exec(line);
    if (!m) continue;
    const text = [m[3].trim()];
    let to = i;
    while (to + 1 < lines.length) {
      const next = lines[to + 1];
      if (!next.trim() || indentOf(next) <= ind || isTaskLine(next)) break;
      text.push(next.trim());
      to++;
    }
    return { text: text.join("\n").trim(), from: i, to, indent: m[1], bullet: m[2] };
  }
  return undefined;
}

/** The lines a note becomes under a task with the given indent. */
export function noteLines(text: string, taskIndent: string, existing?: Pick<NoteBlock, "indent" | "bullet">): string[] {
  const parts = text.split(/\r?\n/).map((l) => l.trim()).filter((l, i, all) => l || (i > 0 && i < all.length - 1));
  if (!parts.length) return [];
  const step = /^ +$/.test(taskIndent) ? "    " : "\t";
  const indent = existing?.indent ?? taskIndent + step;
  const bullet = existing?.bullet ?? "";
  const more = indent + step + (bullet ? "  " : "");
  return [`${indent}${bullet}note: ${parts[0]}`, ...parts.slice(1).map((l) => (l ? more + l : ""))].filter((l, i) => i === 0 || l);
}

/**
 * Writes a task's indented note: replaces the one there, adds one under the task line, or removes it
 * when the text is empty. Returns the note's new lines in place of the old.
 */
export function writeNoteBlock(lines: string[], at: number, text: string): string[] {
  const out = [...lines];
  const block = readNoteBlock(lines, at);
  const taskIndent = /^[ \t]*/.exec(lines[at])![0];
  const next = noteLines(text, taskIndent, block);
  if (block) out.splice(block.from, block.to - block.from + 1, ...next);
  else if (next.length) out.splice(at + 1, 0, ...next);
  return out;
}

/**
 * Sets a task's whole note (empty removes it). A one-line note that was on the task line stays
 * there; otherwise the note goes under the task, and any note on the line moves down with it.
 * Returns the note's new lines in full.
 */
export function editNote(lines: string[], at: number, text: string, updateLine: (line: string, note: string | null) => string): string[] {
  const out = [...lines];
  const line = out[at];
  const inline = parseInline(line);
  const block = readNoteBlock(out, at);
  const clean = text.replace(/\r\n/g, "\n").trim();
  if (!clean) {
    if (inline !== undefined) out[at] = updateLine(line, null);
    return block ? writeNoteBlock(out, at, "") : out;
  }
  if (inline !== undefined && !block && !clean.includes("\n")) {
    out[at] = updateLine(line, clean);
    return out;
  }
  if (inline !== undefined) out[at] = updateLine(line, null);
  return writeNoteBlock(out, at, clean);
}

/** The note on a task line, if there is one (as parseTaskLine reads it). */
function parseInline(line: string): string | undefined {
  return parseTaskLine(line)?.note;
}

/** The smallest stretch of lines that differs between two versions of a note. */
export function changedRegion(before: string[], after: string[]): { at: number; before: string[]; after: string[] } {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let endB = before.length;
  let endA = after.length;
  while (endB > start && endA > start && before[endB - 1] === after[endA - 1]) {
    endB--;
    endA--;
  }
  return { at: start, before: before.slice(start, endB), after: after.slice(start, endA) };
}

/**
 * A note's lines with one task rewritten: its line replaced by what `compute` returns, and its note
 * set when one is given. Lines added after the task (the next time a repeating task is due) go below
 * its note.
 */
export function rewriteTask(lines: string[], at: number, compute: (line: string) => string[], note?: string): string[] {
  const [first, ...extra] = compute(lines[at]);
  let next = [...lines];
  next[at] = first;
  if (note !== undefined) next = editNote(next, at, note, (l, n) => updateTaskLine(l, { note: n }));
  if (extra.length) {
    const block = readNoteBlock(next, at);
    next.splice((block?.to ?? at) + 1, 0, ...extra);
  }
  return next;
}
