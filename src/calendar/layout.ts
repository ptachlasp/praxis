import { addDays, daysBetween, endOfMonth, humanDate, startOfMonth, startOfWeek } from "../task/datetime";
import type { CalEvent } from "./events";
import { AnyItem, CalItem, isFeedEvent, itemTitle } from "./items";

export type CalendarMode = "day" | "week" | "month" | "agenda";

export interface CalendarRange {
  start: string;
  end: string;
  /** Days drawn as columns (day/week) or cells (month). */
  days: string[];
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function rangeFor(mode: CalendarMode, anchor: string, agendaDays = 14): CalendarRange {
  const span = (start: string, n: number) => {
    const days = Array.from({ length: n }, (_, i) => addDays(start, i));
    return { start, end: days[days.length - 1], days };
  };
  switch (mode) {
    case "day":
      return span(anchor, 1);
    case "week":
      return span(startOfWeek(anchor), 7);
    case "agenda":
      return span(anchor, agendaDays);
    case "month": {
      // Whole weeks, Monday to Sunday, covering the month.
      const first = startOfWeek(startOfMonth(anchor));
      const last = addDays(startOfWeek(endOfMonth(anchor)), 6);
      return span(first, daysBetween(first, last) + 1);
    }
  }
}

/**
 * Where a view starts when you switch to it with the view buttons (0.7.10): Day and Agenda on
 * today, Week on this week, Month on the 1st of this month, whatever the previous view showed.
 */
export function switchAnchor(to: CalendarMode, today: string): string {
  return to === "month" ? startOfMonth(today) : today;
}

/** Moves the anchor by one page of the current mode. */
export function stepAnchor(mode: CalendarMode, anchor: string, dir: -1 | 1, agendaDays = 14): string {
  switch (mode) {
    case "day":
      return addDays(anchor, dir);
    case "week":
      return addDays(anchor, 7 * dir);
    case "agenda":
      return addDays(anchor, agendaDays * dir);
    case "month": {
      const [y, m] = anchor.split("-").map(Number);
      const total = y * 12 + (m - 1) + dir;
      return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}-01`;
    }
  }
}

export function titleFor(mode: CalendarMode, range: CalendarRange, anchor: string): string {
  const [y, m] = anchor.split("-").map(Number);
  if (mode === "month") return `${MONTHS[m - 1]} ${y}`;
  if (mode === "day") return `${humanDate(range.start)} ${range.start.slice(0, 4)}`;
  const [y1, m1, d1] = range.start.split("-").map(Number);
  const [y2, m2, d2] = range.end.split("-").map(Number);
  if (y1 !== y2) return `${d1} ${MONTH_SHORT[m1 - 1]} ${y1} – ${d2} ${MONTH_SHORT[m2 - 1]} ${y2}`;
  if (m1 !== m2) return `${d1} ${MONTH_SHORT[m1 - 1]} – ${d2} ${MONTH_SHORT[m2 - 1]} ${y1}`;
  return `${d1}–${d2} ${MONTHS[m1 - 1]} ${y1}`;
}

/** The same for a phone's narrow toolbar: "8 Dec" for a day, else the month, "Dec" ("Dec ’27" in another year). */
export function shortTitleFor(mode: CalendarMode, range: CalendarRange, anchor: string, thisYear: number): string {
  const [y, m, d] = (mode === "month" ? anchor : range.start).split("-").map(Number);
  const month = y === thisYear ? MONTH_SHORT[m - 1] : `${MONTH_SHORT[m - 1]} ’${String(y).slice(2)}`;
  return mode === "day" ? `${d} ${month}` : month;
}

export interface Placed<T extends CalItem = CalEvent> {
  event: T;
  /** Column within its overlap group, and how many columns that group has. */
  column: number;
  columns: number;
}

/** Side-by-side columns for overlapping timed events in one day. */
export function layoutDay<T extends CalItem>(events: T[]): Placed<T>[] {
  const sorted = [...events].sort((a, b) => a.start! - b.start! || b.end! - a.end! || a.key.localeCompare(b.key));
  const placed: Placed<T>[] = [];
  let cluster: Placed<T>[] = [];
  let clusterEnd = -1;
  let columnEnds: number[] = [];
  const close = () => {
    const n = columnEnds.length;
    for (const p of cluster) p.columns = n;
    cluster = [];
    columnEnds = [];
  };
  for (const e of sorted) {
    if (e.start! >= clusterEnd) close();
    let col = columnEnds.findIndex((end) => end <= e.start!);
    if (col < 0) {
      col = columnEnds.length;
      columnEnds.push(e.end!);
    } else {
      columnEnds[col] = e.end!;
    }
    const p: Placed<T> = { event: e, column: col, columns: 1 };
    cluster.push(p);
    placed.push(p);
    clusterEnd = Math.max(clusterEnd, e.end!);
  }
  close();
  return placed;
}

export interface Lane<T extends CalItem = CalEvent> {
  event: T;
  lane: number;
  /** Column indexes within the visible days. */
  from: number;
  to: number;
  /** The event carries on before or after the visible days. */
  clippedStart: boolean;
  clippedEnd: boolean;
}

/** Rows for all-day items and spans across a run of days, so bars don't overlap. */
export function packLanes<T extends CalItem>(events: T[], days: string[]): Lane<T>[] {
  const first = days[0];
  const last = days[days.length - 1];
  const items = events
    .filter((e) => e.date <= last && e.endDate >= first)
    .map((e) => ({
      event: e,
      from: Math.max(0, daysBetween(first, e.date)),
      to: Math.min(days.length - 1, daysBetween(first, e.endDate)),
      clippedStart: e.date < first,
      clippedEnd: e.endDate > last,
    }))
    .sort((a, b) => a.from - b.from || b.to - b.from - (a.to - a.from) || kindOrder(a.event) - kindOrder(b.event) || a.event.key.localeCompare(b.event.key));
  const laneEnds: number[] = [];
  return items.map((it) => {
    let lane = laneEnds.findIndex((end) => end < it.from);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(it.to);
    } else {
      laneEnds[lane] = it.to;
    }
    return { ...it, lane };
  });
}

const kindOrder = (e: CalItem) => (e.kind === "deadline" ? 1 : 0);

/** Events per day for the month grid, in display order: spans and all-day, deadlines, then timed. */
export function eventsByDay<T extends CalItem>(events: T[], days: string[]): Map<string, T[]> {
  const map = new Map<string, T[]>(days.map((d) => [d, []]));
  for (const e of events) {
    for (const d of days) if (d >= e.date && d <= e.endDate) map.get(d)!.push(e);
  }
  const rank = (e: T) => (e.kind === "allday" ? (e.endDate > e.date ? 0 : 1) : e.kind === "deadline" ? 2 : 3);
  for (const list of map.values()) {
    list.sort((a, b) => rank(a) - rank(b) || (a.start ?? 0) - (b.start ?? 0) || itemTitle(a).localeCompare(itemTitle(b)));
  }
  return map;
}

/* ---------- Endless month (0.7.5): weeks stacked in a scroll ---------- */

/** The weeks first drawn for a month: whole weeks covering it, plus some either side. */
export function monthWindow(anchor: string, before = 6, after = 6): { start: string; weeks: number } {
  const first = startOfWeek(startOfMonth(anchor));
  const last = startOfWeek(endOfMonth(anchor));
  const start = addDays(first, -7 * before);
  return { start, weeks: before + daysBetween(first, last) / 7 + 1 + after };
}

/** Which week (counted from `start`) a date falls in. */
export function weekIndex(start: string, date: string): number {
  return Math.floor(daysBetween(start, date) / 7);
}

/**
 * The week to put at the top to show a date: its month's first week, unless the date would
 * then be below the visible rows, in which case the date's week sits on the last visible row.
 */
export function topWeekFor(start: string, date: string, visibleRows: number, skipWeekendFirst = false): number {
  const monthTop = weekIndex(start, firstShownWeek(date, skipWeekendFirst));
  const own = weekIndex(start, date);
  // A weekend 1st asked for itself stays in view, on the top row.
  if (own < monthTop) return own;
  return own - monthTop >= visibleRows ? own - (visibleRows - 1) : monthTop;
}

/**
 * The Monday of the first week a month shows (0.8.2): the week holding the 1st, or, on phones,
 * the week after when the 1st is a Saturday or Sunday, so five weeks show the month without a
 * row of last month. Five weeks from there always reach the month's last day.
 */
export function firstShownWeek(date: string, skipWeekendFirst = false): string {
  const first = startOfMonth(date);
  const monday = startOfWeek(first);
  return skipWeekendFirst && daysBetween(monday, first) >= 5 ? addDays(monday, 7) : monday;
}

/** The day picked when paging to a month on a phone (0.8.2): the 1st, or the Monday after a weekend 1st. */
export function firstShownDay(date: string): string {
  const first = startOfMonth(date);
  const week = firstShownWeek(date, true);
  return week > first ? week : first;
}

/** The month ("YYYY-MM") with the most days in the given weeks: the one the title shows. */
export function monthInView(start: string, fromWeek: number, toWeek: number): string {
  const counts = new Map<string, number>();
  for (let w = Math.max(0, fromWeek); w <= toWeek; w++) {
    for (let d = 0; d < 7; d++) {
      const m = addDays(start, w * 7 + d).slice(0, 7);
      counts.set(m, (counts.get(m) ?? 0) + 1);
    }
  }
  let best = addDays(start, Math.max(0, fromWeek) * 7).slice(0, 7);
  let most = -1;
  for (const [m, n] of counts) if (n > most) [best, most] = [m, n];
  return best;
}

/* ---------- Phone month bars (0.7.12) ---------- */

export interface PhoneBar<T extends CalItem = CalEvent> {
  event: T;
  /** Week row (0 = the first week shown) and day column (0 = Monday). */
  row: number;
  col: number;
  span: number;
  lane: number;
  /** The task starts or ends inside this week (else the bar runs on into the next or previous). */
  startsHere: boolean;
  endsHere: boolean;
}

/** Whether an event covers more than one day, and so is drawn as a bar in the phone month. */
export const isMultiDay = (e: CalItem): boolean => e.kind !== "deadline" && e.endDate > e.date;

/**
 * The phone month with titles (0.8.1), like Google Calendar's: every task is a chip with its title,
 * placed in lanes under the day number. Tasks covering several days span their days (split at the
 * week's end, longer ones first); single days follow, all-day before timed, then by time and title.
 * A deadline is left out on a day where the same task already has a chip. Chips that don't fit in
 * `lanes` are counted per day in `hidden` (shown as "+N").
 */
export function phoneMonthChips<T extends AnyItem>(days: string[], events: T[], lanes = 4): { chips: PhoneBar<T>[]; hidden: Map<string, number> } {
  const chips: PhoneBar<T>[] = [];
  const taskOf = (e: T) => (isFeedEvent(e) ? null : e.task);
  const hidden = new Map<string, number>();
  const shown = events.filter(
    (e) => e.kind !== "deadline" || !events.some((x) => x !== e && taskOf(x) === taskOf(e) && x.kind !== "deadline" && x.date <= e.date && x.endDate >= e.date),
  );
  for (let row = 0; row * 7 < days.length; row++) {
    const week = days.slice(row * 7, row * 7 + 7);
    const first = week[0];
    const last = week[week.length - 1];
    const pieces = shown
      .filter((e) => e.date <= last && e.endDate >= first)
      .map((e) => {
        const from = e.date < first ? first : e.date;
        const to = e.endDate > last ? last : e.endDate;
        const col = week.indexOf(from);
        return { e, col, span: week.indexOf(to) - col + 1, startsHere: e.date >= first, endsHere: e.endDate <= last };
      })
      .sort(
        (a, b) =>
          Number(b.span > 1) - Number(a.span > 1) ||
          a.col - b.col ||
          b.span - a.span ||
          (a.e.start ?? -1) - (b.e.start ?? -1) ||
          a.e.date.localeCompare(b.e.date) ||
          itemTitle(a.e).localeCompare(itemTitle(b.e)),
      );
    const taken: boolean[][] = [];
    for (const p of pieces) {
      let lane = 0;
      while (taken[lane]?.slice(p.col, p.col + p.span).some(Boolean)) lane++;
      if (lane >= lanes) {
        for (let i = 0; i < p.span; i++) hidden.set(week[p.col + i], (hidden.get(week[p.col + i]) ?? 0) + 1);
        continue;
      }
      taken[lane] ??= Array(7).fill(false);
      for (let i = 0; i < p.span; i++) taken[lane][p.col + i] = true;
      chips.push({ event: p.e, row, col: p.col, span: p.span, lane, startsHere: p.startsHere, endsHere: p.endsHere });
    }
  }
  return { chips, hidden };
}

/**
 * How far to scroll a list per frame while dragging near its top or bottom edge (0.8.12, the
 * endless month): 0 away from the edges, from a crawl as the pointer enters the edge zone to
 * about a screen a second at the edge, negative upwards. Nothing at the end of what's drawn.
 */
export function edgeScrollStep(y: number, top: number, bottom: number, scrollTop: number, maxScroll: number, edge = 56): number {
  const speed = (depth: number) => Math.round(2 + 14 * Math.min(1.3, depth / edge) ** 2);
  let dy = 0;
  if (y < top + edge) dy = -speed(top + edge - y);
  else if (y > bottom - edge) dy = speed(y - (bottom - edge));
  if ((dy < 0 && scrollTop <= 0) || (dy > 0 && scrollTop >= maxScroll)) return 0;
  return dy;
}
