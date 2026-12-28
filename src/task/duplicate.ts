/**
 * Duplicate a task (0.8.12): the same line, open again, without its done date or block id,
 * put after the task and everything indented under it, at the task's own indent. Subtasks and
 * the note under it aren't copied. Pure.
 */
import { subtreeLength } from "../undo/lines";
import { parseTaskLine } from "./parse";
import { updateTaskLine } from "./update";

/** The copy of one task line, or undefined if it isn't a task. */
export function duplicateLine(line: string): string | undefined {
  const task = parseTaskLine(line);
  if (!task) return undefined;
  return updateTaskLine(line, { status: "todo", completion: null, blockId: null });
}

/** The note's lines with a copy of the task at `at` put after its subtree; undefined if it isn't a task. */
export function insertDuplicate(lines: string[], at: number): { lines: string[]; at: number } | undefined {
  const copy = duplicateLine(lines[at]);
  if (copy === undefined) return undefined;
  const after = at + subtreeLength(lines, at);
  return { lines: [...lines.slice(0, after), copy, ...lines.slice(after)], at: after };
}
