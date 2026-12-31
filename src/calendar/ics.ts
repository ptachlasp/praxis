import ICAL from "ical.js";
import { addDays, daysBetween } from "../task/datetime";
import type { FeedEvent } from "./items";

/** Repeats looked at in one reading, so a broken or hostile calendar can't hold Obsidian up. */
const MAX_PER_EVENT = 20_000;
const MAX_IN_ALL = 200_000;
const DAY_MS = 86_400_000;

/** A start or end: a day, or a moment in time. */
type When = { day: string } | { ms: number };

interface Source {
  uid: string;
  title: string;
  location: string;
  notes: string;
  link: string;
  start: When;
  /** Length in days (all-day events) or milliseconds. */
  length: number;
  repeats?: Repeats;
}

interface Repeats {
  event: ICAL.Event;
  zone?: string;
  /** The ones changed or called off, by their old time. */
  except?: Set<string>;
  /** Starts worked out so far, and where to carry on from. */
  starts: When[];
  next?: ReturnType<ICAL.Event["iterator"]>;
  count: number;
  done: boolean;
}

/** Whether a text is a calendar at all: a wrong address usually gives a web page. */
export const looksLikeCalendar = (text: string): boolean => /^\ufeff?\s*BEGIN:VCALENDAR/i.test(text);

const isoDay = (t: ICAL.Time): string => `${String(t.year).padStart(4, "0")}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;

const localDay = (d: Date): string => `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** How far a named zone (Europe/London) is ahead of UTC at a moment; null if this device doesn't know the name. */
function zoneOffset(zone: string, ms: number): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(new Date(ms));
    const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - Math.floor(ms / 1000) * 1000;
  } catch {
    return null;
  }
}

/**
 * When a date or time in the file is. A time comes with its zone's rules in the file; where those are
 * missing the zone's name is looked up; a time with no zone is the device's own.
 */
function whenOf(t: ICAL.Time, zone?: string): When {
  if (t.isDate) return { day: isoDay(t) };
  const floating = !t.zone || t.zone.tzid === "floating";
  if (!floating) return { ms: t.toUnixTime() * 1000 };
  if (zone) {
    const wall = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
    const first = zoneOffset(zone, wall);
    if (first !== null) return { ms: wall - (zoneOffset(zone, wall - first) ?? first) };
  }
  return { ms: new Date(t.year, t.month - 1, t.day, t.hour, t.minute, t.second).getTime() };
}

const tag = (w: When): string => ("day" in w ? w.day : String(w.ms));

const text = (c: ICAL.Component, name: string): string => {
  const v: unknown = c.getFirstPropertyValue(name);
  return typeof v === "string" ? v.trim() : "";
};

const zoneParam = (c: ICAL.Component, name: string): string | undefined => {
  const v = c.getFirstProperty(name)?.getParameter("tzid");
  return typeof v === "string" ? v : undefined;
};

/** The whole file; if part of it is badly written, everything else in it. */
function readFile(source: string): ICAL.Component {
  const clean = source.replace(/^\ufeff?\s*/, "");
  try {
    const all: unknown = ICAL.parse(clean);
    return new ICAL.Component(all as unknown[]);
  } catch {
    const good = (block: string) => {
      try {
        ICAL.parse(block);
        return true;
      } catch {
        return false;
      }
    };
    const blocks = [...clean.matchAll(/^BEGIN:(VTIMEZONE|VEVENT)\r?\n[^]*?^END:\1/gim)].map((m) => m[0]).filter(good);
    if (!blocks.length) throw new Error("unreadable");
    return new ICAL.Component(ICAL.parse(["BEGIN:VCALENDAR", ...blocks, "END:VCALENDAR"].join("\r\n")) as unknown[]);
  }
}

/** Google writes notes with a little HTML in them: line breaks are kept, and the rest is taken out. */
export function plainNotes(notes: string): string {
  if (!/<\/?[a-z][^>]*>/i.test(notes)) return notes.trim();
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
  return notes
    .replace(/<br\s*\/?>|<\/(?:p|div|li|h\d)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (_, k: string) => named[k])
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** One calendar file (.ics), and what's on between any two days. Nothing here goes online. */
export class CalendarFile {
  /** The calendar's own name, if the file gives one. */
  readonly name: string;
  private readonly sources: Source[] = [];
  /** Repeats still allowed to be worked out, so a hostile file can't hold Obsidian up. */
  private left = MAX_IN_ALL;

  constructor(source: string) {
    const root = readFile(source);
    this.name = text(root, "x-wr-calname");
    const parts = root.getAllSubcomponents("vevent");
    // A changed repeat is an event of its own that names the time it replaces.
    const except = new Map<string, Set<string>>();
    const uidOf = (c: ICAL.Component) => text(c, "uid");
    for (const c of parts) {
      const at: unknown = c.getFirstPropertyValue("recurrence-id");
      if (!(at instanceof ICAL.Time)) continue;
      const set = except.get(uidOf(c)) ?? new Set<string>();
      set.add(tag(whenOf(at, zoneParam(c, "recurrence-id"))));
      except.set(uidOf(c), set);
    }
    for (const c of parts) {
      try {
        this.add(c, except.get(uidOf(c)));
      } catch {
        // One event that can't be read doesn't hide the others.
      }
    }
  }

  private add(c: ICAL.Component, except?: Set<string>): void {
    if (text(c, "status").toUpperCase() === "CANCELLED") return;
    const from: unknown = c.getFirstPropertyValue("dtstart");
    if (!(from instanceof ICAL.Time)) return;
    const zone = zoneParam(c, "dtstart");
    const start = whenOf(from, zone);
    const to: unknown = c.getFirstPropertyValue("dtend");
    const duration: unknown = c.getFirstPropertyValue("duration");
    let length = 0;
    if (to instanceof ICAL.Time) {
      const end = whenOf(to, zoneParam(c, "dtend"));
      if ("day" in start) length = daysBetween(start.day, "day" in end ? end.day : localDay(new Date(end.ms)));
      else length = "ms" in end ? end.ms - start.ms : 0;
    } else if (duration instanceof ICAL.Duration) length = duration.toSeconds() * ("day" in start ? 1 / 86_400 : 1000);
    length = "day" in start ? Math.max(1, Math.round(length)) : Math.max(0, length);
    const repeats = !c.hasProperty("recurrence-id") && (c.hasProperty("rrule") || c.hasProperty("rdate"));
    this.sources.push({
      uid: text(c, "uid"),
      title: text(c, "summary") || "(No title)",
      location: text(c, "location"),
      notes: plainNotes(text(c, "description")),
      link: text(c, "url"),
      start,
      length,
      ...(repeats ? { repeats: { event: new ICAL.Event(c), zone, except, starts: [], count: 0, done: false } } : {}),
    });
  }

  /** Everything on from one day to another, both included, in the device's own time. */
  between(feed: string, first: string, last: string): FeedEvent[] {
    const out: FeedEvent[] = [];
    // A day either side, so nothing is lost to a time zone; exact days are checked when they're drawn.
    const from = new Date(`${addDays(first, -1)}T00:00:00`).getTime();
    const to = new Date(`${addDays(last, 2)}T00:00:00`).getTime();
    const startOf = (w: When) => ("day" in w ? new Date(`${w.day}T00:00:00`).getTime() : w.ms);
    const put = (s: Source, start: When) => {
      const begins = startOf(start);
      const lasts = "day" in start ? s.length * DAY_MS : s.length;
      if (begins >= to || begins + lasts < from) return;
      for (const e of draw(feed, s, start)) if (e.date <= last && e.endDate >= first) out.push(e);
    };
    for (const s of this.sources) {
      if (!s.repeats) put(s, s.start);
      else for (const at of this.follow(s.repeats, s.start, startOf, to)) put(s, at);
    }
    return out;
  }

  /** A repeating event's starts up to a moment. They're kept, so looking further ahead carries on from there. */
  private follow(r: Repeats, first: When, startOf: (w: When) => number, to: number): When[] {
    try {
      r.next ??= r.event.iterator();
      while (!r.done && (!r.starts.length || startOf(r.starts[r.starts.length - 1]) < to)) {
        const t = r.next.next() as ICAL.Time | undefined;
        if (!t || ++r.count > MAX_PER_EVENT || --this.left < 0) {
          r.done = true;
          break;
        }
        const at = whenOf(t, r.zone);
        if (!r.except?.has(tag(at)) && !r.except?.has(isoDay(t))) r.starts.push(at);
        else if (startOf(at) >= to) break;
      }
    } catch {
      // A repeat rule that can't be followed: the first one still shows.
      r.done = true;
      if (!r.starts.length) r.starts.push(first);
    }
    return r.starts;
  }
}

/**
 * An event as the calendar draws it. All-day events, and timed ones of 24 hours or more, are bars; one
 * that runs past midnight is drawn on both days.
 */
function draw(feed: string, s: Source, start: When): FeedEvent[] {
  const base = { feed, title: s.title, location: s.location, notes: s.notes, link: s.link };
  const key = `calendar:${feed}:${s.uid}:${tag(start)}`;
  if ("day" in start) {
    const end = addDays(start.day, s.length - 1);
    return [{ ...base, key, kind: "allday", date: start.day, endDate: end, whole: { start: start.day, end }, continued: false }];
  }
  const a = new Date(start.ms);
  const b = new Date(start.ms + s.length);
  const minutes = (d: Date) => d.getHours() * 60 + d.getMinutes();
  const date = localDay(a);
  const whole = { start: date, end: localDay(b), startMinutes: minutes(a), endMinutes: minutes(b) };
  // Ending on the stroke of midnight belongs to the day before.
  const last = whole.endMinutes === 0 && whole.end > date ? addDays(whole.end, -1) : whole.end;
  if (s.length >= DAY_MS) return [{ ...base, key, kind: "allday", date, endDate: last, whole, continued: false }];
  const timed = (day: string, from: number, to: number, continued: boolean): FeedEvent => ({
    ...base,
    key: continued ? `${key}:2` : key,
    kind: "timed",
    date: day,
    endDate: day,
    start: from,
    end: to,
    whole,
    continued,
  });
  // One with no length takes the room of a quarter of an hour.
  if (last === date) return [timed(date, whole.startMinutes, Math.min(1440, Math.max(whole.startMinutes + 15, whole.end > date ? 1440 : whole.endMinutes)), false)];
  return [timed(date, whole.startMinutes, 1440, false), timed(last, 0, whole.endMinutes, true)];
}
