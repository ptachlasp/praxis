import { addDays, addMonths, daysBetween, weekday } from "./datetime";
import { parseTaskLine } from "./parse";
import { isClosed, ParsedTask, TaskPatch } from "./types";
import { updateTaskLine } from "./update";

export type RepeatUnit = "day" | "week" | "month" | "year";

export interface RepeatClause {
  interval: number;
  /** A unit of time, or a weekday number (0 = Sunday). */
  unit: RepeatUnit | number;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const ORDINAL: Record<string, number> = { other: 2, second: 2, third: 3, fourth: 4 };

/** Parses "every week", "every 2 months", "every other monday", "every monday every thursday". */
export function parseRepeat(rule: string): RepeatClause[] {
  const clauses: RepeatClause[] = [];
  const rx = /every\s+(?:(other|second|third|fourth|\d+)(?:st|nd|rd|th)?\s+)?(day|week|month|year|sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?/gi;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(rule))) {
    const raw = m[1]?.toLowerCase();
    const interval = raw ? (ORDINAL[raw] ?? Number(raw)) : 1;
    if (!Number.isInteger(interval) || interval < 1 || interval > 1000) continue;
    const word = m[2].toLowerCase();
    const day = WEEKDAYS.indexOf(word);
    clauses.push({ interval, unit: day >= 0 ? day : (word as RepeatUnit) });
  }
  return clauses;
}

function nextForClause(c: RepeatClause, base: string): string {
  switch (c.unit) {
    case "day":
      return addDays(base, c.interval);
    case "week":
      return addDays(base, 7 * c.interval);
    case "month":
      return addMonths(base, c.interval);
    case "year":
      return addMonths(base, 12 * c.interval);
    default: {
      const ahead = ((c.unit - weekday(base) + 7) % 7) || 7;
      return addDays(base, ahead + 7 * (c.interval - 1));
    }
  }
}

/** Limits on a repeating task: its last day and the occurrences left out. */
export interface RepeatLimits {
  until?: string;
  skip?: string[];
}

/** The first occurrence strictly after the base date, or undefined if the rule can't be read or has ended. */
export function nextOccurrence(rule: string, base: string, limits: RepeatLimits = {}): string | undefined {
  const clauses = parseRepeat(rule);
  if (!clauses.length) return undefined;
  const skip = new Set(limits.skip ?? []);
  let current = base;
  for (let i = 0; i < 1000; i++) {
    const next = clauses.map((c) => nextForClause(c, current)).sort()[0];
    if (limits.until && next > limits.until) return undefined;
    if (!skip.has(next)) return next;
    current = next;
  }
  return undefined;
}

/** Occurrence dates after the base date, up to and including `end` (skipped dates left out). */
export function occurrencesAfter(rule: string, base: string, end: string, limits: RepeatLimits = {}, max = 2000): string[] {
  const clauses = parseRepeat(rule);
  if (!clauses.length) return [];
  const skip = new Set(limits.skip ?? []);
  const out: string[] = [];
  let current = base;
  for (let i = 0; i < max * 4 && out.length < max; i++) {
    const next = clauses.map((c) => nextForClause(c, current)).sort()[0];
    if (next > end || (limits.until && next > limits.until)) break;
    if (!skip.has(next)) out.push(next);
    current = next;
  }
  return out;
}

/** The date a task's occurrences are counted from: its scheduled date, else its deadline. */
export function primaryDate(task: ParsedTask): string | undefined {
  return task.scheduled?.date ?? task.deadline?.date;
}

export interface CompletionOptions {
  today: string;
  linkDates: boolean;
}

/**
 * Ticks or unticks a task line. Returns the replacement lines: one line, or two
 * when a recurring task is completed (the done task, then its next occurrence).
 */
export function toggleTaskLine(line: string, opts: CompletionOptions): string[] {
  const task = parseTaskLine(line);
  if (!task) throw new Error("Not a task line");
  if (isClosed(task.status)) {
    return [updateTaskLine(line, { status: "todo", completion: null })];
  }
  const done = updateTaskLine(line, {
    status: "done",
    completion: { date: opts.today, style: "check", linked: opts.linkDates },
  });
  if (!task.repeat) return [done];

  const primary = task.scheduled?.date ?? task.deadline?.date ?? opts.today;
  const next = nextOccurrence(task.repeat, primary, task);
  if (!next) return [done];
  const shift = daysBetween(primary, next);
  const patch: Parameters<typeof updateTaskLine>[1] = { status: "todo", completion: null, blockId: null };
  if (task.skip?.length) patch.skip = task.skip.filter((d) => d > next);
  if (task.scheduled) {
    patch.scheduled = {
      ...task.scheduled,
      date: addDays(task.scheduled.date, shift),
      endDate: task.scheduled.endDate ? addDays(task.scheduled.endDate, shift) : undefined,
    };
  } else if (!task.deadline) {
    // An undated recurring task gets its next date as the scheduled date.
    patch.scheduled = { date: next, linked: opts.linkDates };
  }
  if (task.deadline) patch.deadline = { ...task.deadline, date: addDays(task.deadline.date, shift) };
  return [done, updateTaskLine(line, patch)];
}

/* ---------- Editing one occurrence of a repeating task ---------- */

/** How far an edit of one occurrence reaches. */
export type RepeatScope = "this" | "following" | "all";

/** The line as it would read on one of its occurrences: dates moved there, no block id. */
export function lineAtOccurrence(line: string, occurrence: string): string {
  const task = parseTaskLine(line);
  if (!task) throw new Error("Not a task line");
  const primary = primaryDate(task);
  if (!primary || primary === occurrence) return task.blockId ? updateTaskLine(line, { blockId: null }) : line;
  return updateTaskLine(line, { ...shiftPatch(task, daysBetween(primary, occurrence)), blockId: null });
}

/** A patch that moves a task's dates by a number of days. */
function shiftPatch(task: ParsedTask, shift: number): TaskPatch {
  const patch: TaskPatch = {};
  if (task.scheduled) {
    patch.scheduled = {
      ...task.scheduled,
      date: addDays(task.scheduled.date, shift),
      endDate: task.scheduled.endDate ? addDays(task.scheduled.endDate, shift) : undefined,
    };
  }
  if (task.deadline) patch.deadline = { ...task.deadline, date: addDays(task.deadline.date, shift) };
  return patch;
}

/** A one-off copy of an occurrence: no repeat, until or skip. */
function oneOff(line: string, occurrence: string, patch: TaskPatch): string {
  return updateTaskLine(lineAtOccurrence(line, occurrence), { ...patch, repeat: null });
}

/** The original line with one more skipped date, or moved on to its next occurrence when that date is its own. */
function withoutOccurrence(line: string, occurrence: string): string | undefined {
  const task = parseTaskLine(line)!;
  const primary = primaryDate(task);
  if (primary !== occurrence) return updateTaskLine(line, { skip: [...(task.skip ?? []), occurrence] });
  const next = nextOccurrence(task.repeat!, occurrence, task);
  if (!next) return undefined;
  return updateTaskLine(line, { ...shiftPatch(task, daysBetween(occurrence, next)), skip: (task.skip ?? []).filter((d) => d > next) });
}

/** The original line ending the day before an occurrence, or undefined when nothing is left before it. */
function endBefore(line: string, occurrence: string): string | undefined {
  const task = parseTaskLine(line)!;
  const primary = primaryDate(task)!;
  if (occurrence <= primary) return undefined;
  const until = addDays(occurrence, -1);
  return updateTaskLine(line, { until, skip: (task.skip ?? []).filter((d) => d <= until) });
}

/**
 * Applies a change to one occurrence of a repeating task. `patch` describes the
 * occurrence as it should be (dates as they'll read on that occurrence).
 * Returns the lines that replace the original line: possibly none (the series is gone).
 */
export function editOccurrence(line: string, occurrence: string, patch: TaskPatch, scope: RepeatScope): string[] {
  const task = parseTaskLine(line);
  if (!task?.repeat) return [updateTaskLine(line, patch)];
  const primary = primaryDate(task);
  if (!primary) return [updateTaskLine(line, patch)];

  if (scope === "this") {
    const rest = withoutOccurrence(line, occurrence);
    const single = oneOff(line, occurrence, patch);
    return rest ? [rest, single] : [single];
  }
  if (scope === "following" && occurrence > primary) {
    const before = endBefore(line, occurrence)!;
    const from = updateTaskLine(lineAtOccurrence(line, occurrence), patch);
    const fromTask = parseTaskLine(from)!;
    const start = primaryDate(fromTask);
    const cleaned = updateTaskLine(from, {
      skip: start ? (fromTask.skip ?? []).filter((d) => d > start) : fromTask.skip ?? [],
    });
    return [before, cleaned];
  }
  // All (or "following" from the first one): change the original line. Dates move by
  // the same amount the occurrence moved; skipped dates move with them.
  const offset = daysBetween(occurrence, primary);
  const mapped: TaskPatch = { ...patch };
  let moved = 0;
  if (patch.scheduled) {
    mapped.scheduled = {
      ...patch.scheduled,
      date: addDays(patch.scheduled.date, offset),
      endDate: patch.scheduled.endDate ? addDays(patch.scheduled.endDate, offset) : undefined,
    };
    if (task.scheduled) moved = daysBetween(occurrence, patch.scheduled.date);
  }
  if (patch.deadline) mapped.deadline = { ...patch.deadline, date: addDays(patch.deadline.date, offset) };
  if (!task.scheduled && patch.deadline && task.deadline) moved = daysBetween(occurrence, patch.deadline.date);
  if (moved && task.skip?.length && mapped.skip === undefined) mapped.skip = task.skip.map((d) => addDays(d, moved));
  return [updateTaskLine(line, mapped)];
}

/** Deletes one occurrence, this and the following ones, or the whole repeating task. */
export function deleteOccurrence(line: string, occurrence: string, scope: RepeatScope): string[] {
  if (scope === "all") return [];
  if (scope === "this") {
    const rest = withoutOccurrence(line, occurrence);
    return rest ? [rest] : [];
  }
  const before = endBefore(line, occurrence);
  return before ? [before] : [];
}

/** Ticks one occurrence only: it's skipped on the repeating line and written below as done. */
export function completeOccurrence(line: string, occurrence: string, opts: CompletionOptions): string[] {
  const rest = withoutOccurrence(line, occurrence);
  const done = oneOff(line, occurrence, {
    status: "done",
    completion: { date: opts.today, style: "check", linked: opts.linkDates },
  });
  return rest ? [rest, done] : [done];
}
