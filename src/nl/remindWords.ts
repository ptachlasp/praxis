/**
 * Reminders typed in plain words (0.8.4): "remind me 15 minutes before", "remind 8:30",
 * "remind tomorrow 8am", "remind the day before at 9 and 15 mins before". Each becomes the
 * stored form (`remind 15m before`), as the hint, Quick add, the edit window and the strip write it.
 * Pure.
 */
import { humanDate, showTime } from "../task/datetime";
import { EVENING } from "../task/snoozeChoices";
import { momentOf, parseLength, parseReminder, Reminder, reminderMoment, reminderProblem, RemindableTask } from "../task/remind";

/** The clock for reminders counted from now ("in 3 hours"), 0.8.5. Tests set it. */
let clock: () => Date = () => new Date();
export function setRemindClock(fn?: () => Date): void {
  clock = fn ?? (() => new Date());
}

/** The time for a reminder typed with a day but no time ("remind me next Monday"), 0.8.12. Set from settings. */
let defaultTime = "09:00";
export function setRemindDefaultTime(time?: string): void {
  defaultTime = time && /^\d{2}:\d{2}$/.test(time) ? time : "09:00";
}
/** The time set above (0.8.14: the pickers start from it). */
export function remindDefaultTime(): string {
  return defaultTime;
}

/** "in 3 hours", "3 hours from now" → the moment that far from now, or undefined. */
export function fromNow(s: string): Reminder | undefined {
  const m = /^(?:in (.+)|(.+) from now)$/.exec(s.trim().toLowerCase().replace(/\s+/g, " "));
  if (!m) return undefined;
  const minutes = parseLengthWords(m[1] ?? m[2]);
  if (!minutes) return undefined;
  const when = momentOf(new Date(clock().getTime() + minutes * 60_000));
  return { kind: "fixed", date: when.slice(0, 10), time: when.slice(11) };
}
import { parseWhen } from "./when";

const NUMBER: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, "forty-five": 45, sixty: 60,
};
const UNIT = /^(minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|wks?|w)$/;

function unitMinutes(unit: string): number {
  if (/^(?:minutes?|mins?|m)$/.test(unit)) return 1;
  if (/^(?:hours?|hrs?|h)$/.test(unit)) return 60;
  if (/^(?:days?|d)$/.test(unit)) return 1440;
  return 10080;
}

/** "15 minutes", "an hour and a half", "1 hour 30 mins", "2d", "1h30m", "half an hour" → minutes. */
export function parseLengthWords(s: string): number | undefined {
  const t = s.trim().toLowerCase().replace(/\s+/g, " ");
  if (!t) return undefined;
  const compact = parseLength(t.replace(/\s+/g, ""));
  if (compact !== undefined && /^[\dwdhm ]+$/.test(t)) return compact || undefined;
  if (/^half an? hour$/.test(t)) return 30;
  const rest = t.replace(/ and a half$/, "");
  const half = rest !== t;
  let total = 0;
  let lastUnit = 0;
  const words = rest.replace(/\band\b|,/g, " ").split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i += 2) {
    const n = /^\d+$/.test(words[i]) ? Number(words[i]) : NUMBER[words[i]];
    const u = words[i + 1];
    if (n === undefined || !u || !UNIT.test(u)) return undefined;
    lastUnit = unitMinutes(u);
    total += n * lastUnit;
  }
  if (half) total += lastUnit / 2;
  return total > 0 && Number.isInteger(total) ? total : undefined;
}

/** A time of day typed loosely ("9", "2pm", "8:30", "14:00") → "HH:MM". */
export function parseTimeWords(s: string, today: string): string | undefined {
  const t = s.trim().toLowerCase().replace(/^at\s+/, "");
  if (!/^\d{1,2}(?::\d{2})?\s*(?:am|pm)?$/.test(t)) return undefined;
  const w = parseWhen(`today at ${t}`, today, true);
  return w?.start && !w.end ? w.start : undefined;
}

/** One reminder typed in words. */
function parseItem(s: string, today: string): Reminder | undefined {
  const t = s.trim().toLowerCase().replace(/\s+/g, " ");
  if (!t) return undefined;
  const stored = parseReminder(t);
  if (stored) return stored;
  if (/^(?:at (?:the )?start|when it starts|on time|at the time)$/.test(t)) return { kind: "start" };
  // "in 3 hours", "3 hours from now": counted from now (0.8.5).
  const later = fromNow(t);
  if (later) return later;

  // "… before [the deadline] [at 9]", "the day before at 9"
  let m = /^(.+?) before(?: (?:the )?(deadline|due date|it'?s due))?(?: at (.+))?$/.exec(t);
  if (m) {
    const minutes = m[1] === "the day" ? 1440 : m[1] === "the week" ? 10080 : parseLengthWords(m[1]);
    if (!minutes) return undefined;
    const r: Reminder = { kind: "before", minutes, from: m[2] ? "deadline" : "start" };
    if (m[3]) {
      if (minutes % 1440 !== 0) return undefined;
      const at = parseTimeWords(m[3], today);
      if (!at) return undefined;
      r.at = at;
    }
    return r;
  }

  // "at 9", "8:30", "2pm": a time on the task's day. A bare number needs "at".
  m = /^(at )?(.+)$/.exec(t)!;
  if (m[1] || /[:apm]/.test(m[2])) {
    const at = parseTimeWords(m[2], today);
    if (at) return { kind: "at", time: at };
  }

  // "tonight" (0.8.20): the evening, as in the Snooze menu; once that's here, an hour from now.
  if (t === "tonight" || t === "this evening") {
    const now = momentOf(clock());
    return now < `${today} ${EVENING}` ? { kind: "fixed", date: today, time: EVENING } : fromNow("in 1 hour");
  }

  // "tomorrow 8am", "fri at 9", "20 nov 09:00": a fixed moment.
  const w = parseWhen(t.replace(/^on\s+/, ""), today, true);
  if (w && w.start && !w.end && !w.endDate && !w.durationMinutes && /\d/.test(t)) return { kind: "fixed", date: w.date, time: w.start };
  // "next monday", "on 7 dec", "tomorrow": a day with no time goes off at the default time (0.8.12).
  // Not a span, not a time-only phrase, and not a day already gone.
  if (w && !w.start && !w.end && !w.endDate && !w.durationMinutes && !w.dateImplied && w.date >= today) return { kind: "fixed", date: w.date, time: defaultTime };
  return undefined;
}

/** Reads a list joined by commas or "and", trying the longest pieces first ("1 hour and 30 mins before"). */
function parseList(pieces: string[], today: string): Reminder[] | undefined {
  if (!pieces.length) return [];
  for (let k = pieces.length; k >= 1; k--) {
    const head = parseItem(pieces.slice(0, k).join(" and "), today);
    if (!head) continue;
    const tail = parseList(pieces.slice(k), today);
    if (tail) return [head, ...tail];
  }
  return undefined;
}

/**
 * A whole phrase starting with "remind" ("remind me 15 minutes before"), or undefined.
 * "remind me" alone, or words it can't read, give nothing, so titles such as "Remind Ana" stay titles.
 */
export function parseRemindWords(phrase: string, today: string): Reminder[] | undefined {
  const m = /^remind(?:er)?(?:\s+me)?\s+(.+)$/i.exec(phrase.trim());
  if (!m) return undefined;
  const pieces = m[1].trim().split(/\s*,\s*|\s+and\s+/i).filter(Boolean);
  const list = parseList(pieces, today);
  return list && list.length ? list : undefined;
}

/** How one reminder reads for a person: "15 minutes before", "the day before at 9:00". */
export function describeReminder(r: Reminder, today: string): string {
  const len = (n: number) => {
    if (n % 10080 === 0) return n === 10080 ? "a week" : `${n / 10080} weeks`;
    if (n % 1440 === 0) return n === 1440 ? "the day" : `${n / 1440} days`;
    const h = Math.floor(n / 60);
    const mins = n % 60;
    const hours = h ? `${h} hour${h === 1 ? "" : "s"}` : "";
    return [hours, mins ? `${mins} min${mins === 1 ? "" : "s"}` : ""].filter(Boolean).join(" ");
  };
  switch (r.kind) {
    case "before":
      return `${len(r.minutes)} before${r.from === "deadline" ? " the deadline" : ""}${r.at ? ` at ${showTime(r.at)}` : ""}`;
    case "at":
      return `at ${showTime(r.time)}`;
    case "start":
      return "when it starts";
    case "fixed":
      return `${humanDate(r.date, Number(today.slice(0, 4)))} ${showTime(r.time)}`;
  }
}

/** "Thu 19 Nov 09:00", or "Today 09:00". */
export function describeMoment(when: string, today: string): string {
  const date = when.slice(0, 10);
  const day = date === today ? "Today" : humanDate(date, Number(today.slice(0, 4)));
  return `${day} ${showTime(when.slice(11))}`;
}

/**
 * The hint's label for reminders on a task: when the first one goes off if that can be worked
 * out ("Reminder · Thu 19 Nov 09:00"), else what was typed ("Reminder · 15 mins before").
 * With a problem (e.g. minutes on a date-only task), the problem.
 */
export function remindLabel(list: Reminder[], task: RemindableTask, today: string, defaultTime = "09:00"): { label: string; problem?: string } {
  for (const r of list) {
    const problem = reminderProblem(task, r);
    if (problem) return { label: problem, problem };
  }
  const first = list[0];
  const when = reminderMoment(task, first, { defaultTime });
  const more = list.length > 1 ? ` (+${list.length - 1})` : "";
  return { label: `Reminder · ${when ? describeMoment(when, today) : describeReminder(first, today)}${more}` };
}
