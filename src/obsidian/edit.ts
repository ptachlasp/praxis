import { App, Notice, TFile } from "obsidian";
import { IndexedTask } from "../model/types";
import { changedRegion, rewriteTask } from "../task/note";
import { LineChange } from "../undo/lines";

/**
 * Replaces one task line in its note with the lines `compute` returns.
 * Checks the line is still what the index read; if the note has changed
 * since, it looks for the same line elsewhere and otherwise does nothing.
 * Returns what changed, so it can be undone, or undefined if nothing did.
 */
export async function replaceTaskLine(
  app: App,
  task: IndexedTask,
  compute: (line: string) => string[],
  /** The task's whole note, when the editor changed it. */
  note?: string,
): Promise<LineChange | undefined> {
  const file = app.vault.getAbstractFileByPath(task.path);
  if (!(file instanceof TFile)) {
    new Notice("Praxis: couldn't find the note for that task.");
    return undefined;
  }
  let change: LineChange | undefined;
  await app.vault.process(file, (data) => {
    const eol = data.includes("\r\n") ? "\r\n" : "\n";
    const lines = data.split(/\r?\n/);
    let at = task.lineNo;
    if (lines[at] !== task.line) {
      const matches = lines.flatMap((l, i) => (l === task.line ? [i] : []));
      if (matches.length !== 1) return data;
      at = matches[0];
    }
    const next = rewriteTask(lines, at, compute, note);
    change = { path: task.path, ...changedRegion(lines, next) };
    return next.join(eol);
  });
  if (!change) new Notice("Praxis: the task changed meanwhile, so nothing was saved. Try again.");
  return change;
}

