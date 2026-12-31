import type { CalEvent, EventKind } from "./events";
import { humanDate, showTime } from "../task/datetime";

/** What every item on the calendar has, whether it's a task or an event from an outside calendar (0.9.5). */
export interface CalItem {
  /** Unique per drawn item. */
  key: string;
  kind: EventKind;
  /** First and last day. */
  date: string;
  endDate: string;
  /** Minutes after midnight, for timed items. */
  start?: number;
  end?: number;
}

/** An event read from someone's Google, Apple or other calendar (0.9.5). Read-only, and never a task. */
export interface FeedEvent extends CalItem {
  /** The calendar it's from: its id in the settings. */
  feed: string;
  title: string;
  location: string;
  notes: string;
  link: string;
  /** When the whole event starts and ends: the part drawn may be only one day of it. */
  whole: { start: string; end: string; startMinutes?: number; endMinutes?: number };
  /** The second day of an event that runs past midnight. */
  continued: boolean;
}

export type AnyItem = CalEvent | FeedEvent;

export const isFeedEvent = (e: CalItem): e is FeedEvent => "feed" in e;

/** An item's title, for putting items in order. */
export const itemTitle = (e: CalItem): string => (isFeedEvent(e) ? e.title : ((e as CalEvent).task?.title ?? ""));

/** When an event is on, on the day it's drawn: "09:30–11:00", "All day", or the days it covers. */
export function feedTime(e: FeedEvent): string {
  if (e.kind === "allday") return e.endDate > e.date ? feedWhen(e) : "All day";
  const { startMinutes: a = 0, endMinutes: b = 0, start, end } = e.whole;
  return a === b && start === end ? showTime(a) : `${showTime(a)}–${showTime(b)}`;
}

/** The whole of when an event is on: "Tue 8 Dec, 09:30–11:00" or "Fri 15 Jan, 17:00 – Sun 17 Jan, 15:00". */
export function feedWhen(e: FeedEvent, year?: number): string {
  const { start, end, startMinutes: a, endMinutes: b } = e.whole;
  if (a === undefined || b === undefined) return end > start ? `${humanDate(start, year)} – ${humanDate(end, year)}` : `${humanDate(start, year)}, all day`;
  if (start === end) return `${humanDate(start, year)}, ${a === b ? showTime(a) : `${showTime(a)}–${showTime(b)}`}`;
  return `${humanDate(start, year)}, ${showTime(a)} – ${humanDate(end, year)}, ${showTime(b)}`;
}

/** A day's outside events for the agenda, all-day ones first and then by time. One that began earlier is listed on the first day shown. */
export function feedEventsOn(events: FeedEvent[], days: string[], date: string): FeedEvent[] {
  return events
    .filter((e) => (e.kind === "allday" ? (e.date >= days[0] ? e.date === date : date === days[0]) : e.date === date && (!e.continued || date === days[0])))
    .sort((a, b) => (a.start ?? -1) - (b.start ?? -1) || a.title.localeCompare(b.title));
}
