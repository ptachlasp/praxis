import { addDays, daysBetween, minutesToTime } from "../task/datetime";
import { Deadline, Schedule } from "../task/types";
import { CalEvent } from "./events";

export const SNAP = 15;
export const MIN_LENGTH = 15;

export function snap(minutes: number, step = SNAP): number {
  return Math.round(minutes / step) * step;
}

const clampDay = (m: number) => Math.max(0, Math.min(24 * 60, m));

/** A timed event moved to another day and start time, keeping its length. */
export function moveTimed(e: CalEvent, date: string, start: number): Schedule {
  const length = e.end! - e.start!;
  const s = clampDay(snap(start));
  const startClamped = Math.min(s, 24 * 60 - length);
  return {
    date,
    start: minutesToTime(startClamped),
    end: minutesToTime(Math.min(startClamped + length, 24 * 60 - 1)),
    linked: e.task.scheduled?.linked,
  };
}

/** A timed event with a new end time (at least 15 minutes after the start). */
export function resizeTimed(e: CalEvent, end: number): Schedule {
  const newEnd = Math.max(e.start! + MIN_LENGTH, clampDay(snap(end)));
  return {
    date: e.date,
    start: minutesToTime(e.start!),
    end: minutesToTime(Math.min(newEnd, 24 * 60 - 1)),
    linked: e.task.scheduled?.linked,
  };
}

/** An all-day item or span moved by whole days. */
export function moveAllDay(e: CalEvent, toDate: string): Schedule {
  // The drawn item's own dates, so a later occurrence of a repeating task moves from where it's shown.
  const shift = daysBetween(e.date, toDate);
  const s = e.task.scheduled!;
  return {
    date: addDays(e.date, shift),
    endDate: e.endDate !== e.date ? addDays(e.endDate, shift) : undefined,
    linked: s.linked,
  };
}

/** A span with a new last day (never before its first day). */
export function resizeSpan(e: CalEvent, toDate: string): Schedule {
  const s = e.task.scheduled!;
  const end = toDate < e.date ? e.date : toDate;
  return { date: e.date, endDate: end === e.date ? undefined : end, linked: s.linked };
}

/** An all-day item or span with a new first day (never after its last). */
export function resizeSpanStart(e: CalEvent, toDate: string): Schedule {
  const s = e.task.scheduled!;
  const last = e.endDate;
  const start = toDate > last ? last : toDate;
  return { date: start, endDate: start === last ? undefined : last, linked: s.linked };
}

/** An all-day item dropped onto the time grid: becomes an hour-long block. */
export function allDayToTimed(e: CalEvent, date: string, start: number, length = 60): Schedule {
  const s = Math.min(clampDay(snap(start)), 24 * 60 - length);
  return { date, start: minutesToTime(s), end: minutesToTime(Math.min(s + length, 24 * 60 - 1)), linked: e.task.scheduled?.linked };
}

/** A timed block dropped onto the all-day strip: loses its times. */
export function timedToAllDay(e: CalEvent, date: string): Schedule {
  return { date, linked: e.task.scheduled?.linked };
}

export function moveDeadline(e: CalEvent, date: string): Deadline {
  const d = e.task.deadline!;
  return { date, time: d.time, linked: d.linked };
}

/** A new block from a click or drag on empty time, snapped, at least 15 minutes long. */
export function newTimed(date: string, a: number, b: number, clickLength = 60): Schedule {
  let start = snap(Math.min(a, b));
  let end = snap(Math.max(a, b));
  if (end - start < MIN_LENGTH) end = start + clickLength;
  start = clampDay(start);
  end = Math.min(clampDay(end), 24 * 60 - 1);
  return { date, start: minutesToTime(start), end: minutesToTime(end) };
}

/** A new all-day task from a drag across days, in either direction; one day gives a plain date. */
export function newSpan(a: string, b: string): Schedule {
  const date = a < b ? a : b;
  const endDate = a < b ? b : a;
  return endDate === date ? { date } : { date, endDate };
}
