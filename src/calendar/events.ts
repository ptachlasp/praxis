import { IndexedTask } from "../model/types";
import { addDays, daysBetween, timeToMinutes } from "../task/datetime";
import { occurrencesAfter } from "../task/recurrence";
import { isClosed } from "../task/types";

export type EventKind = "timed" | "allday" | "deadline";

/** One thing drawn on the calendar. */
export interface CalEvent {
  /** Unique per drawn item (a recurring task has one per occurrence). */
  key: string;
  task: IndexedTask;
  kind: EventKind;
  /** First day. */
  date: string;
  /** Last day (same as date unless it spans several days). */
  endDate: string;
  /** Minutes after midnight, for timed events. */
  start?: number;
  end?: number;
  /** A future occurrence of a recurring task, not yet written anywhere. */
  ghost: boolean;
  /** For ghosts: the occurrence's date (what its scheduled date, or deadline, would be). */
  occurrence?: string;
  closed: boolean;
}

export interface EventOptions {
  showDone: boolean;
  /** Length shown for a timed task with a start but no end or duration. */
  defaultMinutes?: number;
}

const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) => aStart <= bEnd && aEnd >= bStart;

/** The calendar events for one task, without recurrence. Shifted by `shift` days for ghosts. */
function eventsFor(task: IndexedTask, shift: number, ghost: boolean, opts: EventOptions): CalEvent[] {
  const out: CalEvent[] = [];
  const closed = isClosed(task.status);
  const tag = ghost ? `~${shift}` : "";
  const s = task.scheduled;
  if (s) {
    const date = addDays(s.date, shift);
    const endDate = s.endDate ? addDays(s.endDate, shift) : date;
    if (s.start && !s.endDate) {
      const start = timeToMinutes(s.start);
      let end: number;
      if (s.end) end = timeToMinutes(s.end);
      else if (task.durationMinutes) end = start + task.durationMinutes;
      else end = start + (opts.defaultMinutes ?? 30);
      // An end before the start runs past midnight; the block stops at the end of the day.
      if (end <= start) end = 24 * 60;
      out.push({ key: `${task.id}${tag}`, task, kind: "timed", date, endDate: date, start, end: Math.min(end, 24 * 60), ghost, closed });
    } else {
      out.push({ key: `${task.id}${tag}`, task, kind: "allday", date, endDate, ghost, closed });
    }
  }
  if (task.deadline) {
    const date = addDays(task.deadline.date, shift);
    out.push({ key: `${task.id}${tag}:due`, task, kind: "deadline", date, endDate: date, ghost, closed });
  }
  return out;
}

/**
 * Everything to draw between two dates (inclusive). Recurring open tasks also
 * show their future occurrences in the range, as ghosts.
 */
export function buildEvents(tasks: IndexedTask[], rangeStart: string, rangeEnd: string, opts: EventOptions): CalEvent[] {
  const out: CalEvent[] = [];
  for (const task of tasks) {
    const closed = isClosed(task.status);
    if (closed && !opts.showDone) continue;
    for (const e of eventsFor(task, 0, false, opts)) {
      if (overlaps(e.date, e.endDate, rangeStart, rangeEnd)) out.push(e);
    }
    if (!task.repeat || closed) continue;
    const base = task.scheduled?.date ?? task.deadline?.date;
    if (!base) continue;
    for (const next of occurrencesAfter(task.repeat, base, rangeEnd, task)) {
      const shift = daysBetween(base, next);
      for (const e of eventsFor(task, shift, true, opts)) {
        if (overlaps(e.date, e.endDate, rangeStart, rangeEnd)) out.push({ ...e, occurrence: next });
      }
    }
  }
  return out;
}
