import { addDays, addMonths, endOfMonth, getLocale, isValidDate, minutesToTime, startOfWeek, timeToMinutes, weekday } from "../task/datetime";
import { nextOccurrence } from "../task/recurrence";
import { isValidRepeat } from "../task/parse";
import { Schedule } from "../task/types";

/**
 * Natural-language dates and times as typed into tasks: "tue 2pm +2h", "tomorrow",
 * "3 Nov..7 Nov", "2-4pm", "next fri at 10:30". Everything resolves to absolute dates.
 */

const WEEKDAYS: Record<string, number> = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, weds: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6,
};
/** Short forms that are also ordinary words; only accepted alongside a time or "next"/"this". */
/**
 * Day names that are also everyday words ("sit in the sun"). On their own at the end of a task
 * they're only read as days where nothing changes without you choosing it (the typing hint, date
 * fields, braces); otherwise they need a time or "this"/"next". ("wed" is always a day.)
 */
const AMBIGUOUS = new Set(["sat", "sun"]);

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
  nov: 11, november: 11, dec: 12, december: 12,
};
const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};

const iso = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

function count(word: string): number | undefined {
  if (/^\d+$/.test(word)) return Number(word);
  return NUMBER_WORDS[word];
}

/** A calendar date with an optional year: the next one on or after today when the year is left out. */
function dayMonth(d: number, m: number, y: number | undefined, today: string): string | undefined {
  if (y !== undefined) {
    const s = iso(y, m, d);
    return isValidDate(s) ? s : undefined;
  }
  const thisYear = Number(today.slice(0, 4));
  for (const year of [thisYear, thisYear + 1]) {
    const s = iso(year, m, d);
    if (isValidDate(s) && s >= today) return s;
  }
  return undefined;
}

/** One date phrase, e.g. "tue", "next friday", "3 nov", "nov 3rd", "3/11", "in 2 weeks". */
export function parseDateWords(s: string, today: string, allowAmbiguous = false): string | undefined {
  const t = s.trim().toLowerCase().replace(/\s+/g, " ").replace(/,/g, "");
  if (!t) return undefined;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t))) return isValidDate(t) ? t : undefined;
  if (/^(today|tod|tonight)$/.test(t)) return today;
  if (/^(tomorrow|tmrw|tmr)$/.test(t)) return addDays(today, 1);
  if (t === "day after tomorrow") return addDays(today, 2);
  if (t === "next week") return addDays(startOfWeek(today), 7);
  if (t === "next month") return addMonths(`${today.slice(0, 7)}-01`, 1);

  if ((m = /^(?:(this|next) )?([a-z]+)$/.exec(t)) && m[2] in WEEKDAYS) {
    const target = WEEKDAYS[m[2]];
    if (!m[1]) {
      if (AMBIGUOUS.has(m[2]) && !allowAmbiguous) return undefined;
      return addDays(today, (target - weekday(today) + 7) % 7);
    }
    const weekStart = addDays(startOfWeek(today), m[1] === "next" ? 7 : 0);
    return addDays(weekStart, (target - getLocale().weekStart + 7) % 7);
  }
  if ((m = /^in ([a-z0-9]+) (days?|weeks?|months?)$/.exec(t))) {
    const n = count(m[1]);
    if (n === undefined) return undefined;
    if (m[2].startsWith("day")) return addDays(today, n);
    if (m[2].startsWith("week")) return addDays(today, 7 * n);
    return addMonths(today, n);
  }
  // 3 nov, 3rd november, 3 nov 2027
  if ((m = /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)(?: (\d{4}))?$/.exec(t)) && m[2] in MONTHS) {
    return dayMonth(Number(m[1]), MONTHS[m[2]], m[3] ? Number(m[3]) : undefined, today);
  }
  // nov 3, november 3rd, nov 3 2027
  if ((m = /^([a-z]+) (\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$/.exec(t)) && m[1] in MONTHS) {
    return dayMonth(Number(m[2]), MONTHS[m[1]], m[3] ? Number(m[3]) : undefined, today);
  }
  // "the 15th", "on the 1st": the next day with that number (today counts).
  if ((m = /^(?:the )?(\d{1,2})(st|nd|rd|th)$/.exec(t))) {
    const d = Number(m[1]);
    for (let i = 0; i < 12; i++) {
      const month = addMonths(`${today.slice(0, 7)}-01`, i);
      const date = `${month.slice(0, 8)}${String(d).padStart(2, "0")}`;
      if (isValidDate(date) && date >= today) return date;
    }
    return undefined;
  }
  // 3/11, 3/11/2026: day first as in the UK, or month first when the setting says so (0.8.3)
  if ((m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(t))) {
    const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : undefined;
    const [d, mo] = getLocale().monthFirst ? [Number(m[2]), Number(m[1])] : [Number(m[1]), Number(m[2])];
    return dayMonth(d, mo, y, today);
  }
  return undefined;
}

interface ClockTime {
  minutes: number;
  /** Whether am/pm was given (needed to resolve "2-4pm"). */
  meridiem?: "am" | "pm";
  /** Written as a 12-hour clock without am/pm, e.g. "2" or "2:30" (not "02:30" or "14:00"). */
  open?: boolean;
}

function parseClock(s: string): ClockTime | undefined {
  const t = s.trim().toLowerCase().replace(/^at /, "").replace(/\./g, ":");
  if (t === "noon" || t === "midday") return { minutes: 12 * 60, meridiem: "pm" };
  if (t === "midnight") return { minutes: 0, meridiem: "am" };
  let m: RegExpExecArray | null;
  if ((m = /^(\d{1,2})(?::(\d{2}))? ?(am|pm)$/.exec(t))) {
    let h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    if (h < 1 || h > 12 || min > 59) return undefined;
    if (m[3] === "pm" && h !== 12) h += 12;
    if (m[3] === "am" && h === 12) h = 0;
    return { minutes: h * 60 + min, meridiem: m[3] as "am" | "pm" };
  }
  if ((m = /^(\d{1,2}):(\d{2})$/.exec(t))) {
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return undefined;
    return { minutes: h * 60 + min, open: !m[1].startsWith("0") && h >= 1 && h <= 12 };
  }
  // A bare hour: "at 2", or part of a range like "2-4pm" or "2-3".
  if ((m = /^(\d{1,2})$/.exec(t))) {
    const h = Number(m[1]);
    if (h < 0 || h > 23) return undefined;
    return { minutes: h * 60, open: !m[1].startsWith("0") && h >= 1 && h <= 12 };
  }
  return undefined;
}

/**
 * A time written without am/pm, read the way the working day runs: 8 to 11 are the morning,
 * 12 is noon, and 1 to 7 are the afternoon and evening. "02:30" and "14:00" stay as written.
 */
function daytime(c: ClockTime): number {
  if (!c.open) return c.minutes;
  const h = Math.floor(c.minutes / 60);
  return h >= 1 && h <= 7 ? c.minutes + 12 * 60 : c.minutes;
}

function isBareHour(s: string): boolean {
  return /^(?:at )?\d{1,2}$/.test(s.trim());
}

/**
 * A time or a time range: "2pm", "14:30", "2-4pm", "2pm to 4:30pm", "from 9 to 11am", "at 2-3".
 * Bare hours ("2", "2-3") count only after "at", or when `bare` says the phrase has a date
 * ("fri 2-3"), so numbers in a title aren't read as times.
 */
function parseTimes(s: string, bare = false): { start: string; end?: string } | undefined {
  const raw = s.trim().toLowerCase().replace(/^from /, "");
  const at = /^at /.test(raw);
  const t = raw.replace(/^at /, "");
  const range = /^(.+?)\s*(?:-|–|to|until|till)\s*(.+)$/.exec(t);
  if (range) {
    const b = parseClock(range[2]);
    if (!b) return undefined;
    let a = parseClock(range[1]);
    if (!a) return undefined;
    if (b.meridiem) {
      // "2-4pm": the first time borrows the second's am/pm when that keeps it earlier.
      if (!a.meridiem && !/:/.test(range[1]) && Number(range[1]) <= 12) {
        const h = Number(range[1]);
        const pm = (h % 12 + 12) * 60;
        const am = (h % 12) * 60;
        a = { minutes: b.meridiem === "pm" && pm <= b.minutes ? pm : am };
      } else if (!a.meridiem && a.open) {
        a = { minutes: daytime(a) };
      }
      return { start: minutesToTime(a.minutes), end: minutesToTime(b.minutes) };
    }
    if ((isBareHour(range[1]) || isBareHour(range[2])) && !(at || bare)) return undefined;
    const start = a.meridiem ? a.minutes : daytime(a);
    let end = daytime(b);
    // "7-9" is 19:00–21:00, "11-1" is 11:00–13:00: the end comes after the start.
    if (end <= start && b.open && end + 12 * 60 <= 24 * 60) end += 12 * 60;
    if (end <= start) return undefined;
    return { start: minutesToTime(start), end: minutesToTime(end) };
  }
  if (isBareHour(t) && !at) return undefined;
  const c = parseClock(t);
  return c ? { start: minutesToTime(c.meridiem ? c.minutes : daytime(c)) } : undefined;
}

/** "+2h", "+90m", "+1h30m", "+1.5h", "for 2 hours", "for 45 min", "for an hour". */
export function parseDurationWords(s: string): number | undefined {
  const t = s.trim().toLowerCase();
  let m: RegExpExecArray | null;
  if ((m = /^(?:\+|for )\s*(\d+)h\s*(\d+)m?$/.exec(t))) return Number(m[1]) * 60 + Number(m[2]);
  if ((m = /^(?:\+|for )\s*(\d+(?:\.\d+)?|an?|half an?)\s*(h|hr|hrs|hours?|m|mins?|minutes?)$/.exec(t))) {
    const n = m[1] === "a" || m[1] === "an" ? 1 : m[1].startsWith("half") ? 0.5 : Number(m[1]);
    const minutes = m[2].startsWith("h") ? n * 60 : n;
    return minutes > 0 && Number.isInteger(Math.round(minutes)) ? Math.round(minutes) : undefined;
  }
  if (/^for half an hour$/.test(t)) return 30;
  return undefined;
}

/**
 * What a phrase says about when. Besides the schedule: a length with no time to hang it on
 * ("tomorrow for an hour" → durationMinutes 60), and whether the date was only assumed to be
 * today because none was typed ("9am for 3h").
 */
export interface When extends Schedule {
  durationMinutes?: number;
  dateImplied?: boolean;
}

/** Only the schedule, without the extra fields. */
export function scheduleOf(w: When): Schedule {
  const { durationMinutes: _d, dateImplied: _i, ...rest } = w;
  return rest;
}

/** Date, time and duration, in either order: "tue 2pm +2h", "2pm tue", "tomorrow at 9-10:30am". */
function parseSingle(words: string[], today: string, loose = false): When | undefined {
  const n = words.length;
  let dated = false;
  const timeAndDuration = (part: string[]): { start?: string; end?: string; duration?: number } | undefined | null => {
    if (!part.length) return null;
    // Only a length, e.g. "tomorrow for an hour": kept as a duration.
    const only = parseDurationWords(part.join(" "));
    if (only !== undefined) return { duration: only };
    // A duration may close the phrase: up to three words ("+2h", "for 2 hours", "for 90 min").
    for (const k of [3, 2, 1]) {
      if (part.length <= k) continue;
      const dur = parseDurationWords(part.slice(-k).join(" "));
      if (dur === undefined) continue;
      const times = parseTimes(part.slice(0, -k).join(" "), dated);
      if (!times || times.end) return undefined;
      return { start: times.start, end: minutesToTime(timeToMinutes(times.start) + dur) };
    }
    return parseTimes(part.join(" "), dated);
  };
  for (let i = 0; i <= n; i++) {
    for (const dateFirst of [true, false]) {
      const datePart = dateFirst ? words.slice(0, i) : words.slice(n - i);
      const timePart = dateFirst ? words.slice(i) : words.slice(0, n - i);
      if (!datePart.length && !timePart.length) continue;
      dated = datePart.length > 0;
      const times = timeAndDuration(timePart);
      if (times === undefined) continue;
      let date: string | undefined;
      if (datePart.length) {
        const text = datePart.join(" ").replace(/^on /, "");
        date = parseDateWords(text, today, loose || times !== null);
        if (!date) continue;
      }
      if (!date && times === null) continue;
      // A length on its own needs a date to go with it.
      if (!date && times && !times.start) continue;
      const schedule: When = { date: date ?? today };
      if (!date) schedule.dateImplied = true;
      if (times) {
        if (times.start) schedule.start = times.start;
        if (times.end) schedule.end = times.end;
        if (times.duration) schedule.durationMinutes = times.duration;
      }
      return schedule;
    }
  }
  return undefined;
}

/** Longer than any date or repeat in words; a page pasted into a date box isn't read at all (0.9). */
const LONGEST_PHRASE = 200;

/**
 * Reads a whole phrase as a schedule. Returns undefined unless every word is understood.
 * Spans: "3 nov..7 nov", "mon to fri", "3-7 nov", "tomorrow until friday".
 */
export function parseWhen(input: string, today: string, loose = false): When | undefined {
  const w = parseWhenFull(input, today, loose);
  if (w) delete w.dateImplied;
  return w;
}

/**
 * The last day of a length that starts on `start`: "for 3 days" counts the days themselves
 * (Monday for 3 days ends Wednesday); weeks, fortnights and months end that long after the
 * start (Monday for a week ends the next Monday). Undefined if it isn't a length in days or more.
 */
export function lengthEnd(start: string, phrase: string): string | undefined {
  const m = /^for (a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) (days?|weeks?|fortnights?|months?)$/.exec(phrase.trim().toLowerCase().replace(/\s+/g, " "));
  if (!m) return undefined;
  const n = count(m[1]);
  if (!n || n > 366) return undefined;
  const unit = m[2];
  if (unit.startsWith("day")) return addDays(start, n - 1);
  if (unit.startsWith("week")) return addDays(start, 7 * n);
  if (unit.startsWith("fortnight")) return addDays(start, 14 * n);
  return addMonths(start, n);
}

/** As parseWhen, but also says when the date was only assumed (dateImplied). */
export function parseWhenFull(input: string, today: string, loose = false): When | undefined {
  if (input.length > LONGEST_PHRASE) return undefined;
  const w = readWhen(input, today, loose);
  // "tonight at 8", "tonight 8-10" (0.8.20): the evening, though 8 to 11 are otherwise the morning.
  if (w?.start && w.start < "12:00" && /\btonight\b/i.test(input) && !/\d\s*am\b|\b0\d|midnight/i.test(input)) {
    const later = (t: string) => minutesToTime(timeToMinutes(t) + 12 * 60);
    w.start = later(w.start);
    if (w.end) w.end = later(w.end);
  }
  return w;
}

function readWhen(input: string, today: string, loose: boolean): When | undefined {
  const t = input.trim().toLowerCase().replace(/\s+/g, " ");
  if (!t) return undefined;

  // "next wed for a week", "3 nov for 2 months", "mon for 3 days".
  const span = /^(.+?) (for (?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) (?:days?|weeks?|fortnights?|months?))$/.exec(t);
  if (span) {
    const start = parseDateWords(span[1].replace(/^(?:from|on) /, ""), today, true);
    const end = start ? lengthEnd(start, span[2]) : undefined;
    if (start && end) return end === start ? { date: start } : { date: start, endDate: end };
  }

  // A length on its own, "for a week", "for 3 days": from today.
  if (/^for /.test(t)) {
    const end = lengthEnd(today, t);
    if (end) return end === today ? { date: today } : { date: today, endDate: end };
  }
  // Named stretches of time.
  const named = namedSpan(t, today);
  if (named) return named;
  // "from 7 nov to 9 nov", "starting mon until fri", "between 7 and 9 nov": the same as without.
  const lead = /^(?:from|starting(?: from| on)?|beginning(?: on)?|between) (.+)$/.exec(t);
  if (lead && / (?:to|until|till|through|thru|and) |[-–]|\.\./.test(lead[1])) {
    const inner = parseWhenFull(/^between /.test(t) ? lead[1].replace(/ and /, " to ") : lead[1], today, loose);
    if (inner?.endDate) return inner;
  }
  // "until fri", "till 20 nov", "through friday": from today.
  const upto = /^(?:until|till|til|through|thru) (.+)$/.exec(t);
  if (upto) {
    const end = parseDateWords(upto[1], today, true);
    if (end && end >= today) return end === today ? { date: today } : { date: today, endDate: end };
  }

  // "3-7 nov", "3–7 november 2027", "7th to 9th nov", "nov 7-9", "november 7 to 9"
  const SPAN_SEP = String.raw`\s*(?:[-–]|to|until|till|through|thru|and)\s*`;
  let m = new RegExp(String.raw`^(\d{1,2})(?:st|nd|rd|th)?${SPAN_SEP}(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)(?: (\d{4}))?$`).exec(t);
  let dm = m ? { a: m[1], b: m[2], month: m[3], year: m[4] } : undefined;
  if (!dm && (m = new RegExp(String.raw`^([a-z]+) (\d{1,2})(?:st|nd|rd|th)?${SPAN_SEP}(\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$`).exec(t))) {
    dm = { a: m[2], b: m[3], month: m[1], year: m[4] };
  }
  if (dm && dm.month in MONTHS) {
    const end = dayMonth(Number(dm.b), MONTHS[dm.month], dm.year ? Number(dm.year) : undefined, today);
    if (!end) return undefined;
    const start = iso(Number(end.slice(0, 4)), MONTHS[dm.month], Number(dm.a));
    if (!isValidDate(start) || start > end) return undefined;
    return { date: start, endDate: end };
  }

  // Two dates joined by "..", "to", "until", "till" or a dash. Every separator is tried,
  // since ISO dates contain dashes themselves.
  const sep = /\.\.|\s(?:to|until|till|through|thru)\s|\s?[–-]\s?/g;
  let sm: RegExpExecArray | null;
  while ((sm = sep.exec(t))) {
    const left = t.slice(0, sm.index).trim();
    const right = t.slice(sm.index + sm[0].length).trim();
    if (!left || !right) continue;
    const a = parseDateWords(left, today, true);
    if (!a) continue;
    let b = parseDateWords(right, a, true);
    if (!b) continue;
    if (b < a) {
      // A weekday end ("mon to fri" said on a Saturday) rolls into the following week.
      if (right in WEEKDAYS) b = addDays(b, 7);
      else continue;
    }
    return b === a ? { date: a } : { date: a, endDate: b };
  }

  return parseSingle(t.split(" "), today, loose);
}

/**
 * "this week" (today to Sunday), "the weekend", "next weekend", "this month" (today to its
 * last day), "all next week" (Monday to Sunday), "all next month", "the next 3 days".
 * ("next week" and "next month" on their own stay single dates: the Monday, the 1st.)
 */
function namedSpan(t: string, today: string): When | undefined {
  const span = (a: string, b: string): When => (a === b ? { date: a } : { date: a, endDate: b });
  const weekEnd = addDays(startOfWeek(today), 6);
  if (/^(?:this week|all week|over the week|(?:the )?rest of (?:the|this) week)$/.test(t)) return span(today, weekEnd);
  // This weekend's Saturday (yesterday, on a Sunday), whichever day the week starts on.
  const sat = addDays(today, weekday(today) === 0 ? -1 : 6 - weekday(today));
  if (/^(?:this weekend|the weekend|over the weekend|weekend|at the weekend)$/.test(t)) return span(sat < today ? today : sat, addDays(sat, 1));
  if (t === "next weekend") return span(addDays(sat, 7), addDays(sat, 8));
  if (/^(?:all|the whole of|all of) next week$/.test(t)) return span(addDays(startOfWeek(today), 7), addDays(startOfWeek(today), 13));
  if (/^(?:this month|all month|(?:the )?rest of (?:the|this) month)$/.test(t)) return span(today, endOfMonth(today));
  if (/^(?:all|the whole of|all of) next month$/.test(t)) {
    const first = addMonths(`${today.slice(0, 7)}-01`, 1);
    return span(first, endOfMonth(first));
  }
  // "w/c 9 nov", "week commencing 9 nov", "the week of 9 nov": that Monday to Sunday.
  const wc = /^(?:the )?(?:week (?:of|commencing|beginning|starting)|w\/c|w\/b|wc) (.+)$/.exec(t);
  if (wc) {
    const d = parseDateWords(wc[1], today, true);
    if (d) return span(startOfWeek(d), addDays(startOfWeek(d), 6));
  }
  const m = /^(?:over )?(?:the )?next ([a-z0-9]+) (days|weeks)$/.exec(t);
  if (m) {
    const n = count(m[1]);
    if (n && n <= 366) return span(today, addDays(today, m[2] === "days" ? n - 1 : 7 * n));
  }
  return undefined;
}

const REPEAT_ALIASES: Record<string, string> = {
  daily: "every day",
  weekly: "every week",
  fortnightly: "every 2 weeks",
  biweekly: "every 2 weeks",
  monthly: "every month",
  quarterly: "every 3 months",
  yearly: "every year",
  annually: "every year",
  "every fortnight": "every 2 weeks",
  "every quarter": "every 3 months",
  "every weekday": "every monday every tuesday every wednesday every thursday every friday",
  "every workday": "every monday every tuesday every wednesday every thursday every friday",
  "every working day": "every monday every tuesday every wednesday every thursday every friday",
  weekdays: "every monday every tuesday every wednesday every thursday every friday",
  "on weekdays": "every monday every tuesday every wednesday every thursday every friday",
  "every weekend": "every saturday every sunday",
  weekends: "every saturday every sunday",
  "on weekends": "every saturday every sunday",
};


const DAY_SHORT: Record<string, string> = {
  mon: "monday", tue: "tuesday", tues: "tuesday", wed: "wednesday", weds: "wednesday",
  thu: "thursday", thur: "thursday", thurs: "thursday", fri: "friday", sat: "saturday", sun: "sunday",
};

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
  return `${n}${s}`;
}

/** "every sat and sun" → "every saturday and sunday": short day names spelt out (also with a full stop, "sat."). */
function expandDays(t: string): string {
  return t.replace(/\b(mon|tues?|wed|weds|thu|thurs?|fri|sat|sun)\b\.?/g, (w) => DAY_SHORT[w.replace(".", "")] ?? w);
}

/** "weekly", "every week", "every 2 weeks", "every monday and thursday", "every sat". Returns ITM's form. */
export function parseRepeatWords(input: string): string | undefined {
  let t = input.trim().toLowerCase().replace(/\s+/g, " ").replace(/ & /g, " and ");
  // Short units: "every 2 wks", "every 3 mths", "every yr".
  t = t.replace(/\b(\d+|other) (?:wks?)\b/g, "$1 weeks").replace(/\bevery wk\b/, "every week")
    .replace(/\b(\d+|other) (?:mths?|mos?)\b/g, "$1 months").replace(/\bevery (?:mth|mo)\b/, "every month")
    .replace(/\b(\d+|other) (?:yrs?)\b/g, "$1 years").replace(/\bevery yr\b/, "every year")
    .replace(/\bother (week|month|year)s\b/, "other $1");
  if (/^every day (?:except|but not|apart from) (?:the )?weekends?$/.test(t)) t = "every weekday";
  // "each week", "once a week", "once a fortnight": the same as "every …".
  t = t.replace(/^(?:each|once an?) /, "every ");
  // "every two weeks" → "every 2 weeks".
  t = t.replace(/^every (two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) /, (_, w: string) => `every ${count(w)} `);
  // "on mondays", "mondays and thursdays" (plural day names say it repeats).
  const plural = /^(?:on )?((?:mon|tues|wednes|thurs|fri|satur|sun)days?(?:(?:, | and | )(?:mon|tues|wednes|thurs|fri|satur|sun)days?)*)$/.exec(t);
  if (plural && /days\b/.test(plural[1])) t = `every ${plural[1].replace(/days\b/g, "day")}`;
  // "weekly on monday", "every week on mon and thu", "every 2 weeks on tuesday".
  const on = /^(?:weekly|every week|every (\d+|other) weeks?|fortnightly|biweekly) on (.+)$/.exec(t);
  if (on) {
    const n = /^(fortnightly|biweekly)/.test(t) ? "2" : on[1] === "other" ? "2" : on[1];
    const days = expandDays(on[2]).replace(/s\b/g, "").split(/\s*(?:,|\band\b)\s*/).filter(Boolean);
    const step = !n || n === "1" ? "" : n === "2" ? "other " : `${ordinal(Number(n))} `;
    const r = days.map((d) => `every ${step}${d}`).join(" ");
    return isValidRepeat(r) ? r : undefined;
  }
  if (REPEAT_ALIASES[t]) return REPEAT_ALIASES[t];
  if (!t.startsWith("every ")) return undefined;
  // "every monday and thursday" / "every monday, thursday" → ITM's "every monday every thursday"
  const expanded = expandDays(t)
    .replace(/^every /, "")
    .split(/\s*(?:,|\band\b)\s*/)
    .map((p) => `every ${p.trim()}`)
    .join(" ");
  const full = expandDays(t);
  const candidate = isValidRepeat(full) ? full : expanded;
  return isValidRepeat(candidate) ? candidate : undefined;
}

/** A date (or time, or span) and a repeat in one phrase. */
export interface WhenRepeat {
  when?: When;
  repeat?: string;
  /** Last day of the repeat, from a length ("every day for 2 weeks"). */
  until?: string;
}

/**
 * The day a repeat on named days starts when it's typed without one ("every monday"): the nearest
 * such day, `from` included. Nothing for plain intervals ("every week"), which name no day (0.8.21).
 * "every other monday" starts on the nearest Monday too; the gap comes after it.
 */
export function repeatStart(repeat: string, from: string): string | undefined {
  const days = repeat.match(/(?:mon|tues|wednes|thurs|fri|satur|sun)day/g);
  return days ? nextOccurrence(days.map((d) => `every ${d}`).join(" "), addDays(from, -1)) : undefined;
}

/** The first day a repeat lands on from today: today for plain intervals ("every week"), else the next named day. */
const firstDay = (repeat: string, today: string): string => repeatStart(repeat, today) ?? today;

/**
 * The last day of a repeat that runs for a length from `start`, counted exactly: "for 3 days" is
 * three days, "for 2 weeks" fourteen, "for a month" up to the day before the same date next month.
 * (Unlike a span's lengthEnd, where a week from Monday ends the next Monday.)
 */
export function repeatUntil(start: string, phrase: string): string | undefined {
  const end = lengthEnd(start, phrase);
  if (!end) return undefined;
  return /days?$/.test(phrase.trim()) ? end : addDays(end, -1);
}

/**
 * Reads a date and a repeat said together, in either order: "tomorrow every week",
 * "2026-11-06 every 2 weeks", "every 2 weeks from mon", "every other week starting fri",
 * "every monday at 9am", "every fri 3-4pm", "every month on the 15th", "mon 2pm weekly".
 * A time with no date goes on the first day the repeat lands on (today counts).
 */
export function parseWhenRepeat(input: string, today: string, loose = true): WhenRepeat | undefined {
  if (input.length > LONGEST_PHRASE) return undefined;
  const t = input.trim().toLowerCase().replace(/\s+/g, " ");
  if (!t) return undefined;
  const repeat = parseRepeatWords(t);
  if (repeat) return { repeat };
  const when = parseWhenFull(t, today, loose);
  if (when) return { when };
  // "the 1st of every month", "on the 15th of each month", "every 1st of the month".
  const dom = /^(?:on )?(?:the )?(?:every )?(\d{1,2})(?:st|nd|rd|th) of (?:every|each|the) month$/.exec(t);
  if (dom) {
    const date = parseDateWords(`${dom[1]}th`, today);
    if (date) return { repeat: "every month", when: { date } };
  }
  // A repeat, a time, and dates (a start, an end, a range or a length), in any order.
  const parts = parseParts(t, today);
  if (parts !== undefined) return parts ?? undefined;
  const words = t.split(" ");
  const anchor = (w: When, r: string): When => {
    const out = { ...w };
    if (out.dateImplied) out.date = firstDay(r, today);
    delete out.dateImplied;
    return out;
  };
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" ");
    const b = words.slice(i).join(" ");
    const r1 = parseRepeatWords(a);
    if (r1) {
      const rest = b.replace(/^(?:from|starting(?: from| on)?|beginning(?: on)?|on)\s+/, "");
      const w = parseWhenFull(rest, today, true) ?? parseWhenFull(b, today, true);
      if (w && !w.endDate) return { repeat: r1, when: anchor(w, r1) };
    }
    const r2 = parseRepeatWords(b);
    if (r2) {
      const w = parseWhenFull(a.replace(/^(?:from|starting(?: from| on)?)\s+/, ""), today, true);
      if (w && !w.endDate) return { repeat: r2, when: anchor(w, r2) };
    }
  }
  return undefined;
}

/** One piece of a phrase that has a repeat in it. A chunk may fill more than one slot ("mon 2pm"). */
interface Part {
  repeat?: string;
  /** A start date ("from mon", "on the 15th", "tomorrow"). */
  start?: string;
  /** An end: a date phrase still to be read from the start ("until fri"), or a length ("for 2 weeks"). */
  endText?: string;
  length?: string;
  /** A range ("7 to 9 nov", "from mon to fri"): start and end together. */
  rangeEnd?: string;
  time?: { start?: string; end?: string; duration?: number };
  /** A time written as bare hours ("2-3"): only counts when the phrase has a date. */
  bare?: boolean;
}

const LENGTH = /^for (?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) (?:days?|weeks?|fortnights?|months?)$/;
const START_WORD = /^(?:from|starting(?: from| on)?|beginning(?: on)?|on) (.+)$/;
const END_WORD = /^(?:until|till|til|through|thru|to|ending(?: on)?) (.+)$/;

/** What a chunk of words can be, if anything. */
function classify(c: string, today: string): Part | undefined {
  const repeat = parseRepeatWords(c);
  if (repeat) return { repeat };
  if (LENGTH.test(c)) return { length: c };
  // "9 nov for 2 weeks" with a repeat is a start and a length, not a span.
  if (/ for (?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) (?:days?|weeks?|fortnights?|months?)$/.test(c)) return undefined;
  let m = END_WORD.exec(c);
  if (m && parseDateWords(m[1], today, true)) return { endText: m[1] };
  m = START_WORD.exec(c);
  if (m) {
    const w = parseWhenFull(m[1], today, true);
    if (w && !w.dateImplied && !w.start && !w.durationMinutes) return w.endDate ? { start: w.date, rangeEnd: w.endDate } : { start: w.date };
    if (/^(?:from|between) /.test(c)) {
      const r = parseWhenFull(c, today, true);
      if (r?.endDate) return { start: r.date, rangeEnd: r.endDate };
    }
    return undefined;
  }
  const w = parseWhenFull(c, today, true);
  if (w && !/^for /.test(c)) {
    if (w.endDate) return { start: w.date, rangeEnd: w.endDate };
    const time = w.start || w.durationMinutes ? { start: w.start, end: w.end, duration: w.durationMinutes } : undefined;
    return w.dateImplied ? (time ? { time } : undefined) : { start: w.date, time };
  }
  const minutes = parseDurationWords(c);
  if (minutes !== undefined) return { time: { duration: minutes } };
  // Bare hours ("2-3", "3"): allowed only alongside a date, checked when the parts are put together.
  if (!/^at /.test(c)) {
    const times = parseTimes(c, true);
    if (times) return { time: times, bare: true };
  }
  return undefined;
}

/**
 * Reads a phrase made of a repeat plus any of a time, a start, an end, a range or a length, in any
 * order: "every day at 3 from mon to fri", "from mon to fri every day at 3", "every day until
 * 2026-11-10 14:00-15:00". Every word must belong to one part, and each kind may come once.
 * The repeat starts on the start date (or the first day it lands on) and ends on until.
 */
function parseParts(t: string, today: string): WhenRepeat | null | undefined {
  const words = t.split(" ");
  const n = words.length;
  if (n < 2 || n > 14) return undefined;
  const cache = new Map<string, Part | undefined>();
  const part = (i: number, j: number): Part | undefined => {
    const key = `${i}:${j}`;
    if (!cache.has(key)) cache.set(key, classify(words.slice(i, j).join(" "), today));
    return cache.get(key);
  };
  const slots = (p: Part): string[] => {
    const out: string[] = [];
    if (p.repeat) out.push("repeat");
    if (p.start) out.push("start");
    if (p.rangeEnd || p.endText || p.length) out.push("end");
    if (p.time) out.push("time");
    return out;
  };
  const isDate = (p?: Part) => !!(p && (p.start || p.endText || p.rangeEnd));
  // A bare hour ("2-3") has to sit next to a date ("from mon to fri 2-3"), as in "fri 2-3".
  const valid = (acc: Part[]) => acc.every((p, k) => !p.bare || isDate(acc[k - 1]) || isDate(acc[k + 1]));
  const search = (i: number, used: Set<string>, acc: Part[]): Part[] | undefined => {
    if (i === n) return used.has("repeat") && valid(acc) ? acc : undefined;
    for (let j = n; j > i; j--) {
      const p = part(i, j);
      if (!p) continue;
      const s = slots(p);
      if (s.some((x) => used.has(x))) continue;
      const found = search(j, new Set([...used, ...s]), [...acc, p]);
      if (found) return found;
    }
    return undefined;
  };
  const found = search(0, new Set(), []);
  if (!found) return undefined;
  const all: Part = found.reduce<Part>((sum, part) => ({ ...sum, ...part }), {});
  const repeat = all.repeat!;
  const when: When = { date: all.start ?? firstDay(repeat, today) };
  if (all.time?.start) when.start = all.time.start;
  if (all.time?.end) when.end = all.time.end;
  else if (all.time?.start && all.time.duration) when.end = minutesToTime(Math.min(timeToMinutes(all.time.start) + all.time.duration, 24 * 60 - 1));
  else if (!all.time?.start && all.time?.duration) when.durationMinutes = all.time.duration;
  let until: string | undefined;
  if (all.rangeEnd) until = all.rangeEnd;
  else if (all.length) until = repeatUntil(when.date, all.length);
  else if (all.endText) {
    until = parseDateWords(all.endText, when.date, true);
    // "every day until fri" said on a Friday means next Friday.
    if (until === when.date && all.endText in WEEKDAYS) until = addDays(until, 7);
  }
  // Understood, but the end comes before the start: nothing to offer.
  if (until !== undefined && until < when.date) return null;
  return until ? { repeat, when, until } : { repeat, when };
}
