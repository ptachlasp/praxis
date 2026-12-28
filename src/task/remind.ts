/**
 * Reminders (0.8.4): the `remind …` clause on a task line, and when each reminder is due.
 *
 * Stored forms (always YYYY-MM-DD and 24-hour times):
 *   remind 15m before              15 minutes before the task's start (else its deadline)
 *   remind 1d before at 09:00      the day before, at 9:00
 *   remind 2d before deadline      counted from the {deadline}
 *   remind at 08:30                at 8:30 on the task's day
 *   remind at start                when the task starts (the reminder time for date-only tasks)
 *   remind 2026-11-20 09:00        a fixed moment
 * Several are joined with commas: `remind 1d before at 09:00, 15m before`.
 *
 * Pure: no Obsidian imports.
 */
import { addDays, daysBetween, isValidDate, isValidTime, minutesToTime, normaliseTime, timeToMinutes } from "./datetime";
import { occurrencesAfter, primaryDate } from "./recurrence";
import { isClosed, ParsedTask } from "./types";

export type Reminder =
  | { kind: "before"; minutes: number; from: "start" | "deadline"; at?: string }
  | { kind: "at"; time: string }
  | { kind: "start" }
  | { kind: "fixed"; date: string; time: string };

const DAY = 1440;
const WEEK = 7 * DAY;

const DATE = String.raw`\d{4}-\d{2}-\d{2}`;
const TIME = String.raw`(?:[01]?\d|2[0-3]):[0-5]\d`;
const LENGTH = String.raw`(?=\d)(?:\d+w)?(?:\d+d)?(?:\d+h)?(?:\d+m)?`;
const ITEM = String.raw`(?:${LENGTH}\s+before(?:\s+deadline)?(?:\s+at\s+${TIME})?|at\s+${TIME}|at\s+start|${DATE}\s+${TIME})`;

/** The whole clause at the end of the text, for the line parser. Needs title text before it. */
export const REMIND_CLAUSE_RX = new RegExp(String.raw`\sremind\s+(${ITEM}(?:\s*,\s*${ITEM})*)\s*$`, "i");

const ITEM_RX = new RegExp(String.raw`^(?:(${LENGTH})\s+before(\s+deadline)?(?:\s+at\s+(${TIME}))?|at\s+(${TIME})|at\s+(start)|(${DATE})\s+(${TIME}))$`, "i");

/** "1h30m", "2d", "1w" → minutes. */
export function parseLength(s: string): number | undefined {
  const m = /^(?:(\d+)w)?(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?$/i.exec(s.trim());
  if (!m || !(m[1] || m[2] || m[3] || m[4])) return undefined;
  const total = Number(m[1] ?? 0) * WEEK + Number(m[2] ?? 0) * DAY + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
  return total >= 0 ? total : undefined;
}

/** Minutes → "15m", "1h30m", "2d", "1w", "1d2h". */
export function formatLength(minutes: number): string {
  if (minutes <= 0) return "0m";
  if (minutes % WEEK === 0) return `${minutes / WEEK}w`;
  const d = Math.floor(minutes / DAY);
  const h = Math.floor((minutes % DAY) / 60);
  const m = minutes % 60;
  return `${d ? `${d}d` : ""}${h ? `${h}h` : ""}${m ? `${m}m` : ""}`;
}

/** Reads one item ("15m before", "at 08:30", …). */
export function parseReminder(text: string): Reminder | undefined {
  const m = ITEM_RX.exec(text.trim().replace(/\s+/g, " "));
  if (!m) return undefined;
  if (m[1] !== undefined) {
    const minutes = parseLength(m[1]);
    if (minutes === undefined) return undefined;
    const r: Reminder = { kind: "before", minutes, from: m[2] ? "deadline" : "start" };
    if (m[3]) {
      // A time of day only makes sense with a whole number of days.
      if (minutes % DAY !== 0 || !isValidTime(m[3])) return undefined;
      r.at = normaliseTime(m[3]);
    }
    return r;
  }
  if (m[4]) return { kind: "at", time: normaliseTime(m[4]) };
  if (m[5]) return { kind: "start" };
  if (m[6] && isValidDate(m[6]) && isValidTime(m[7])) return { kind: "fixed", date: m[6], time: normaliseTime(m[7]) };
  return undefined;
}

/** Reads the comma-separated list after `remind`. */
export function parseReminderList(text: string): Reminder[] | undefined {
  const items = text.split(",").map((s) => s.trim()).filter(Boolean);
  if (!items.length) return undefined;
  const out: Reminder[] = [];
  for (const item of items) {
    const r = parseReminder(item);
    if (!r) return undefined;
    out.push(r);
  }
  return dedupe(out);
}

export function formatReminder(r: Reminder): string {
  switch (r.kind) {
    case "before":
      return `${formatLength(r.minutes)} before${r.from === "deadline" ? " deadline" : ""}${r.at ? ` at ${r.at}` : ""}`;
    case "at":
      return `at ${r.time}`;
    case "start":
      return "at start";
    case "fixed":
      return `${r.date} ${r.time}`;
  }
}

/** `remind a, b`, or "" for none. */
export function formatReminders(list: Reminder[]): string {
  const items = dedupe(list);
  return items.length ? `remind ${items.map(formatReminder).join(", ")}` : "";
}

function dedupe(list: Reminder[]): Reminder[] {
  const seen = new Set<string>();
  return list.filter((r) => {
    const k = formatReminder(r);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/* ---------- When reminders are due ---------- */

/** The task parts reminders are counted from. */
export interface RemindableTask {
  scheduled?: ParsedTask["scheduled"];
  deadline?: ParsedTask["deadline"];
  repeat?: string;
  until?: string;
  skip?: string[];
  reminders?: Reminder[];
}

export interface RemindOptions {
  /** Time for date-only tasks and "1d before" without "at" (HH:MM). */
  defaultTime: string;
}

/** "YYYY-MM-DD HH:MM" minus some minutes. */
export function shiftMoment(date: string, time: string, minutes: number): string {
  const total = timeToMinutes(time) - minutes;
  const days = Math.floor(total / DAY);
  return `${addDays(date, days)} ${minutesToTime(total - days * DAY)}`;
}

/**
 * When one reminder is due for one occurrence ("YYYY-MM-DD HH:MM"), or undefined
 * when it can't be worked out (e.g. "15m before" on a task with no time).
 * `occurrence` is the occurrence's primary date; omit for the line's own.
 */
export function reminderMoment(task: RemindableTask, r: Reminder, opts: RemindOptions, occurrence?: string): string | undefined {
  const primary = task.scheduled?.date ?? task.deadline?.date;
  const shift = primary && occurrence ? daysBetween(primary, occurrence) : 0;
  const sDate = task.scheduled ? addDays(task.scheduled.date, shift) : undefined;
  const dDate = task.deadline ? addDays(task.deadline.date, shift) : undefined;
  const start = sDate ? { date: sDate, time: task.scheduled?.start } : dDate ? { date: dDate, time: task.deadline?.time } : undefined;
  const dl = dDate ? { date: dDate, time: task.deadline?.time } : undefined;

  switch (r.kind) {
    case "fixed":
      return `${r.date} ${r.time}`;
    case "at": {
      const day = sDate ?? dDate;
      return day ? `${day} ${r.time}` : undefined;
    }
    case "start":
      return start ? `${start.date} ${start.time ?? opts.defaultTime}` : undefined;
    case "before": {
      const base = r.from === "deadline" ? dl : start;
      if (!base) return undefined;
      if (r.at) return `${addDays(base.date, -r.minutes / DAY)} ${r.at}`;
      if (base.time) return shiftMoment(base.date, base.time, r.minutes);
      if (r.minutes % DAY === 0) return `${addDays(base.date, -r.minutes / DAY)} ${opts.defaultTime}`;
      return undefined;
    }
  }
}

/** Why a reminder can't be used on this task, in plain words, or undefined when it's fine. */
export function reminderProblem(task: RemindableTask, r: Reminder): string | undefined {
  if (r.kind === "fixed") return task.repeat ? "A repeating task needs a reminder that moves with it, such as \"1d before\"." : undefined;
  if (r.kind === "before" && r.from === "deadline" && !task.deadline) return "This task has no deadline to count from.";
  if (!task.scheduled && !task.deadline) return "Give the task a date first, or remind on a date and time.";
  if (r.kind === "before" && !r.at && r.minutes % DAY !== 0) {
    const time = r.from === "deadline" ? task.deadline?.time : task.scheduled ? task.scheduled.start : task.deadline?.time;
    if (!time) return "Reminders in minutes or hours need a time on the task. Try \"1d before\" or \"at 9:00\".";
  }
  return undefined;
}

export interface DueReminder {
  /** "YYYY-MM-DD HH:MM", local time. */
  when: string;
  /** The occurrence's date, for repeating tasks. */
  occurrence?: string;
  reminder: Reminder;
  /** Whether it came from the automatic reminder setting rather than the line. */
  automatic?: boolean;
}

export interface CollectOptions extends RemindOptions {
  /** Automatic reminder this many minutes before every timed task with no `remind`; null for none. */
  autoMinutes?: number | null;
}

/**
 * Every reminder of a task falling in [from, to] (both "YYYY-MM-DD HH:MM"), across its
 * occurrences. Done and cancelled tasks have none.
 */
export function remindersBetween(task: RemindableTask & { status?: ParsedTask["status"] }, from: string, to: string, opts: CollectOptions): DueReminder[] {
  if (task.status && isClosed(task.status)) return [];
  let list = task.reminders ?? [];
  let automatic = false;
  if (!list.length && opts.autoMinutes != null && (task.scheduled?.start || (!task.scheduled && task.deadline?.time))) {
    list = [opts.autoMinutes === 0 ? { kind: "start" } : { kind: "before", minutes: opts.autoMinutes, from: "start" }];
    automatic = true;
  }
  if (!list.length) return [];

  const primary = primaryDate(task as ParsedTask);
  const occurrences: (string | undefined)[] = [undefined];
  if (task.repeat && primary) {
    // Look a little past the window: a reminder weeks before an occurrence may fall inside it.
    const longest = Math.max(0, ...list.map((r) => (r.kind === "before" ? Math.ceil(r.minutes / DAY) + 1 : 1)));
    const end = addDays(to.slice(0, 10), longest);
    occurrences.push(...occurrencesAfter(task.repeat, primary, end, { until: task.until, skip: task.skip }));
  }

  const out: DueReminder[] = [];
  const seen = new Set<string>();
  for (const occ of occurrences) {
    for (const r of list) {
      if (occ && r.kind === "fixed") continue; // a fixed moment belongs to the line's own date only
      const when = reminderMoment(task, r, opts, occ);
      if (!when || when < from || when > to || seen.has(when)) continue;
      seen.add(when);
      const due: DueReminder = { when, reminder: r };
      if (occ) due.occurrence = occ;
      if (automatic) due.automatic = true;
      out.push(due);
    }
  }
  return out.sort((a, b) => (a.when < b.when ? -1 : a.when > b.when ? 1 : 0));
}

/** "YYYY-MM-DD HH:MM" for a Date, in local time. */
export function momentOf(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** A local Date for "YYYY-MM-DD HH:MM". */
export function dateOfMoment(s: string): Date {
  const [y, mo, d, h, mi] = s.split(/[- :]/).map(Number);
  return new Date(y, mo - 1, d, h, mi);
}

/** Minutes from a to b (both "YYYY-MM-DD HH:MM"). */
export function minutesBetween(a: string, b: string): number {
  return Math.round((dateOfMoment(b).getTime() - dateOfMoment(a).getTime()) / 60000);
}
