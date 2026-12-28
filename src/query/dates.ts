import {
  addDays,
  addMonths,
  endOfMonth,
  isValidDate,
  startOfMonth,
  startOfWeek,
  weekday,
  daysBetween,
  getLocale,
} from "../task/datetime";
import { parseWhen } from "../nl/when";

/** An inclusive range of dates. A single day has start === end. */
export interface DateRange {
  start: string;
  end: string;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const SHORT_DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const OTHER_DAYS: Record<string, number> = { tues: 2, weds: 3, thur: 4, thurs: 4 };
const NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12,
};

const day = (d: string): DateRange => ({ start: d, end: d });

function weekdayIndex(word: string): number {
  const w = WEEKDAYS.indexOf(word);
  return w >= 0 ? w : (OTHER_DAYS[word] ?? SHORT_DAYS.indexOf(word));
}

function quantity(word: string): number | undefined {
  if (/^\d+$/.test(word)) return Number(word);
  return NUMBERS[word];
}

function shift(date: string, n: number, unit: string): string {
  const u = unit.replace(/s$/, "");
  if (u === "day") return addDays(date, n);
  if (u === "week") return addDays(date, 7 * n);
  if (u === "month") return addMonths(date, n);
  return addMonths(date, 12 * n);
}

function period(today: string, which: "this" | "next" | "last", unit: string): DateRange | undefined {
  const step = which === "this" ? 0 : which === "next" ? 1 : -1;
  switch (unit) {
    case "week": {
      const start = addDays(startOfWeek(today), 7 * step);
      return { start, end: addDays(start, 6) };
    }
    case "month": {
      const anchor = addMonths(startOfMonth(today), step);
      return { start: anchor, end: endOfMonth(anchor) };
    }
    case "quarter": {
      const q0 = `${today.slice(0, 4)}-${String(Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
      const start = addMonths(q0, 3 * step);
      return { start, end: endOfMonth(addMonths(start, 2)) };
    }
    case "year": {
      const y = Number(today.slice(0, 4)) + step;
      return { start: `${y}-01-01`, end: `${y}-12-31` };
    }
  }
  return undefined;
}

/**
 * Reads a date expression as used in queries, relative to today.
 * Returns an inclusive range, or undefined if it can't be read.
 */
export function parseDateExpression(input: string, today: string): DateRange | undefined {
  const s = input.trim().toLowerCase().replace(/\s+/g, " ");
  if (!s) return undefined;

  // Two absolute dates make a range: "2026-11-01 2026-11-30", "… to …", "…..…".
  const pair = /^(\d{4}-\d{2}-\d{2})(?:\s+to\s+|\s+|\.\.)(\d{4}-\d{2}-\d{2})$/.exec(s);
  if (pair) {
    if (!isValidDate(pair[1]) || !isValidDate(pair[2])) return undefined;
    return pair[1] <= pair[2] ? { start: pair[1], end: pair[2] } : { start: pair[2], end: pair[1] };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return isValidDate(s) ? day(s) : undefined;
  if (/^\d{4}-\d{2}$/.test(s)) {
    const start = `${s}-01`;
    return isValidDate(start) ? { start, end: endOfMonth(start) } : undefined;
  }
  if (/^\d{4}$/.test(s)) return { start: `${s}-01-01`, end: `${s}-12-31` };
  const isoWeek = /^(\d{4})-w(\d{1,2})$/.exec(s);
  if (isoWeek) {
    // ISO week 1 contains 4 January. ISO weeks run Monday to Sunday, whichever day yours starts on.
    const jan4 = `${isoWeek[1]}-01-04`;
    const week1 = addDays(jan4, -((weekday(jan4) + 6) % 7));
    const start = addDays(week1, 7 * (Number(isoWeek[2]) - 1));
    return { start, end: addDays(start, 6) };
  }
  const quarter = /^(\d{4})-q([1-4])$/.exec(s);
  if (quarter) {
    const start = `${quarter[1]}-${String((Number(quarter[2]) - 1) * 3 + 1).padStart(2, "0")}-01`;
    return { start, end: endOfMonth(addMonths(start, 2)) };
  }

  if (s === "today") return day(today);
  if (s === "tomorrow") return day(addDays(today, 1));
  if (s === "yesterday") return day(addDays(today, -1));

  const rel = /^(this|next|last) (week|month|quarter|year)$/.exec(s);
  if (rel) return period(today, rel[1] as "this" | "next" | "last", rel[2]);

  // "friday" = the next Friday from today (today counts); "this/next/last friday" = in this/next/last week.
  const wd = /^(?:(this|next|last) )?([a-z]+)$/.exec(s);
  if (wd) {
    const target = weekdayIndex(wd[2]);
    if (target >= 0) {
      if (!wd[1]) return day(addDays(today, (target - weekday(today) + 7) % 7));
      const weekStart = period(today, wd[1] as "this" | "next" | "last", "week")!.start;
      return day(addDays(weekStart, (target - getLocale().weekStart + 7) % 7));
    }
  }

  const inN = /^in ([a-z0-9]+) (days?|weeks?|months?|years?)$/.exec(s);
  if (inN) {
    const n = quantity(inN[1]);
    return n === undefined ? undefined : day(shift(today, n, inN[2]));
  }
  const ago = /^([a-z0-9]+) (days?|weeks?|months?|years?) ago$/.exec(s);
  if (ago) {
    const n = quantity(ago[1]);
    return n === undefined ? undefined : day(shift(today, -n, ago[2]));
  }
  return taskWords(s, today);
}

const NO_YEAR = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\d\/\d/;
const DAY_ONLY = /^(?:the )?\d{1,2}(?:st|nd|rd|th)$/;

/**
 * The date words tasks take (0.8.20): "3 nov", "this weekend", "the next 7 days". Days only, no
 * times. A task's "3 nov" is the next one, as it's still to come; a query looks back as well, so
 * a day without a year is the nearest one, past or future.
 */
function taskWords(s: string, today: string): DateRange | undefined {
  if (/^(?:for|until|till?|through|thru|from|starting|beginning|by) /.test(s)) return undefined;
  const read = (from: string): DateRange | undefined => {
    const w = parseWhen(s, from, true);
    return w && !w.start && !w.durationMinutes ? { start: w.date, end: w.endDate ?? w.date } : undefined;
  };
  const next = read(today);
  const back = DAY_ONLY.test(s) ? 1 : NO_YEAR.test(s) ? 12 : 0;
  const past = back ? read(addMonths(today, -back)) : undefined;
  if (!next || !past) return next ?? past;
  return daysBetween(past.start, today) < daysBetween(today, next.start) ? past : next;
}

export function describeRange(r: DateRange): string {
  return r.start === r.end ? r.start : `${r.start} to ${r.end}`;
}
