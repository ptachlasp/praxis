import { displayName } from "../model/build";
import { Model } from "../model/types";
import { humanDate, humanRange, minutesToTime, showTime, timeToMinutes } from "../task/datetime";
import { parseTaskLine } from "../task/parse";
import { readNoteBlock } from "../task/note";
import { isClosed } from "../task/types";
import { describeReminder } from "../nl/remindWords";

export type ChipKind = "project" | "date" | "deadline" | "repeat" | "remind" | "priority" | "done" | "duration" | "note" | "notelabel" | "hidden";

export interface ChipSpec {
  /** Offsets within the line. */
  from: number;
  to: number;
  kind: ChipKind;
  label: string;
  /** Tooltip. */
  title?: string;
  /** CSS colour for project chips. */
  colour?: string;
  state?: "overdue" | "today" | "closed";
}

/**
 * Which parts of a task line become chips in Live Preview. Pure: the editor
 * extension turns these into decorations.
 */
export function chipSpecs(line: string, model: Model, today: string, colourOf: (path: string) => string | undefined): ChipSpec[] {
  const task = parseTaskLine(line);
  if (!task || !task.tokens.length && !task.projects.length) return [];
  const year = Number(today.slice(0, 4));
  const closed = isClosed(task.status);
  const out: ChipSpec[] = [];
  const dateState = (start: string, end: string): ChipSpec["state"] =>
    closed ? "closed" : end < today ? "overdue" : start <= today && end >= today ? "today" : undefined;

  for (const mention of task.projects) {
    const p = model.byShort.get(mention.name.toLowerCase())?.[0];
    if (!p) continue;
    out.push({
      from: mention.from,
      to: mention.to,
      kind: "project",
      label: p.shorts.find((s) => s.toLowerCase() === mention.name.toLowerCase()) ?? p.short ?? mention.name,
      title: displayName(p),
      colour: colourOf(p.path),
    });
  }

  let repeatShown = false;
  for (const tok of task.tokens) {
    switch (tok.kind) {
      case "scheduled": {
        const s = task.scheduled!;
        let label = s.endDate ? humanRange(s.date, s.endDate, year) : humanDate(s.date, year);
        const end = s.end ?? (s.start && task.durationMinutes ? minutesToTime(timeToMinutes(s.start) + task.durationMinutes) : undefined);
        if (s.start) label += end ? ` · ${showTime(s.start)}–${showTime(end)}` : ` · ${showTime(s.start)}`;
        out.push({ from: tok.from, to: tok.to, kind: "date", label, state: dateState(s.date, s.endDate ?? s.date) });
        break;
      }
      case "duration":
        // Folded into the date chip when there's a start time.
        if (task.scheduled?.start) out.push({ from: tok.from, to: tok.to, kind: "hidden", label: "" });
        else out.push({ from: tok.from, to: tok.to, kind: "duration", label: tok.text });
        break;
      case "deadline": {
        const d = task.deadline!;
        out.push({
          from: tok.from,
          to: tok.to,
          kind: "deadline",
          label: `Due ${humanDate(d.date, year)}${d.time ? ` ${showTime(d.time)}` : ""}`,
          state: dateState(d.date, d.date),
        });
        break;
      }
      case "repeat":
        out.push(
          repeatShown
            ? { from: tok.from, to: tok.to, kind: "hidden", label: "" }
            : { from: tok.from, to: tok.to, kind: "repeat", label: task.repeat ?? tok.text },
        );
        repeatShown = true;
        break;
      case "remind": {
        const list = task.reminders ?? [];
        const label = list.map((r) => describeReminder(r, today)).join(", ");
        out.push({ from: tok.from, to: tok.to, kind: "remind", label, title: `Reminder: ${label}`, state: closed ? "closed" : undefined });
        break;
      }
      case "priority":
        out.push({ from: tok.from, to: tok.to, kind: "priority", label: tok.text.toLowerCase() });
        break;
      case "note": {
        // A note on the line (0.8.12): a short chip, the whole note in the tooltip.
        const text = (task.note ?? tok.text.replace(/^note:\s*/i, "")).trim();
        const label = text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text;
        out.push({ from: tok.from, to: tok.to, kind: "note", label, title: text });
        break;
      }
      case "completion":
        out.push({ from: tok.from, to: tok.to, kind: "done", label: humanDate(task.completion!.date, year) });
        break;
      default:
        break;
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

const NOTE_PREFIX = /^([ \t]+)((?:[-*+][ \t]+)?note:[ \t]?)/i;

/**
 * A task's note written under it (0.8.12): the `note:` (or `- note:`) at the start of line `at`
 * becomes a small "Note" label, when that line is the note of the task above it. The text stays.
 */
export function noteLineChip(line: (n: number) => string | undefined, at: number): ChipSpec | undefined {
  const text = line(at);
  const m = text === undefined ? null : NOTE_PREFIX.exec(text);
  if (!m) return undefined;
  const ind = indentWidth(m[1]);
  // Look up for the task it sits under: the nearest line indented less, with no blank line between.
  for (let i = at - 1, seen = 0; i >= 0 && seen < 40; i--, seen++) {
    const l = line(i);
    if (l === undefined || !l.trim()) return undefined;
    if (indentWidth(/^[ \t]*/.exec(l)![0]) >= ind) continue;
    if (!parseTaskLine(l)) return undefined;
    const lines: string[] = [];
    for (let k = i; k <= at; k++) lines.push(line(k) ?? "");
    const block = readNoteBlock(lines, 0);
    if (!block || block.from !== at - i) return undefined;
    return { from: m[1].length, to: m[0].length, kind: "notelabel", label: "Note" };
  }
  return undefined;
}

function indentWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += ch === "\t" ? 4 : 1;
  return w;
}
