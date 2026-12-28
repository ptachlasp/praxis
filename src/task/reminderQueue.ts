/**
 * Which reminders to show now (0.8.4). Pure: the plugin passes the tasks, the clock and the
 * state kept on this device (what has fired, what is snoozed, when it last looked).
 */
import { addDays } from "./datetime";
import { CollectOptions, minutesBetween, Reminder, RemindableTask, remindersBetween, shiftMoment } from "./remind";
import { ParsedTask } from "./types";

export interface QueueItem {
  /** Same task, same moment → same key. */
  key: string;
  /** "YYYY-MM-DD HH:MM", local time. */
  when: string;
  path: string;
  /** Zero-based line, as when it was collected (it may have moved since). */
  line: number;
  title: string;
  occurrence?: string;
  /** The project's name, if any. */
  project?: string;
  reminder: Reminder;
  /** The task's own date and time, for the text: "Starts 14:00", "Due Fri". */
  start?: { date: string; time?: string };
  automatic?: boolean;
}

export interface Snoozed extends QueueItem {
  until: string;
}

/** Kept on this device only, so one computer doesn't silence another. */
export interface QueueState {
  lastCheck?: string;
  /** key → when, for reminders already shown (kept a few days). */
  fired: Record<string, string>;
  snoozed: Snoozed[];
}

export const emptyQueueState = (): QueueState => ({ fired: {}, snoozed: [] });

/** Reminders missed while Obsidian was closed are listed if no older than this. */
export const CATCH_UP_HOURS = 12;
/** A reminder more than this late, after a gap in checking, counts as missed rather than due now. */
const LATE_MINUTES = 5;

export type QueueTask = RemindableTask & Pick<ParsedTask, "status" | "title"> & { path: string; lineNo: number; project?: string };

export function reminderKey(path: string, title: string, when: string): string {
  return `${path}|${title.trim()}|${when}`;
}

/** Every reminder of these tasks in [from, to]. */
export function collectReminders(tasks: Iterable<QueueTask>, from: string, to: string, opts: CollectOptions): QueueItem[] {
  const out: QueueItem[] = [];
  for (const t of tasks) {
    for (const due of remindersBetween(t, from, to, opts)) {
      const startDate = due.occurrence ?? t.scheduled?.date ?? t.deadline?.date;
      const item: QueueItem = {
        key: reminderKey(t.path, t.title, due.when),
        when: due.when,
        path: t.path,
        line: t.lineNo,
        title: t.title.trim(),
        reminder: due.reminder,
      };
      if (due.occurrence) item.occurrence = due.occurrence;
      if (t.project) item.project = t.project;
      if (startDate) item.start = { date: startDate, time: t.scheduled ? t.scheduled.start : t.deadline?.time };
      if (due.automatic) item.automatic = true;
      out.push(item);
    }
  }
  return out.sort((a, b) => (a.when < b.when ? -1 : a.when > b.when ? 1 : a.key < b.key ? -1 : 1));
}

export interface CheckResult {
  /** Show now. */
  fire: QueueItem[];
  /** Went off while Obsidian was closed (or the computer slept): list them. */
  missed: QueueItem[];
  state: QueueState;
}

/**
 * One look at the clock. `collect(from, to)` gives the reminders in a window. The first look on a
 * device starts from now, so nothing from the past fires.
 */
export function checkQueue(state: QueueState, collect: (from: string, to: string) => QueueItem[], now: string, live?: (item: QueueItem) => boolean): CheckResult {
  const last = state.lastCheck ?? shiftMoment(now.slice(0, 10), now.slice(11), 1);
  const floor = shiftMoment(now.slice(0, 10), now.slice(11), CATCH_UP_HOURS * 60);
  const from = last > floor ? last : floor;
  const gap = minutesBetween(last, now);
  const fired = { ...state.fired };
  const fire: QueueItem[] = [];
  const missed: QueueItem[] = [];
  if (from <= now) {
    for (const item of collect(from, now)) {
      if (fired[item.key]) continue;
      fired[item.key] = item.when;
      if (gap > LATE_MINUTES && minutesBetween(item.when, now) > LATE_MINUTES) missed.push(item);
      else fire.push(item);
    }
  }
  const snoozed: Snoozed[] = [];
  for (const s of state.snoozed) {
    // A snoozed reminder whose task has since been done, deleted or changed is dropped (0.8.5).
    if (live && !live(s)) continue;
    if (s.until <= now) fire.push(s);
    else snoozed.push(s);
  }
  // Forget what fired more than three days ago.
  const keep = `${addDays(now.slice(0, 10), -3)} 00:00`;
  for (const [k, w] of Object.entries(fired)) if (w < keep) delete fired[k];
  return { fire, missed, state: { lastCheck: now, fired, snoozed } };
}

/**
 * Whether a reminder still stands (0.8.5): its task is still open in the same note, and still has
 * a reminder at that moment. Done, cancelled, deleted or rescheduled tasks, and later occurrences
 * ticked off or skipped, give false.
 */
export function stillDue(item: QueueItem, tasks: Iterable<QueueTask>, opts: CollectOptions): boolean {
  if (!item.path) return true; // a test reminder
  for (const t of tasks) {
    if (t.path !== item.path || t.title.trim() !== item.title) continue;
    if (remindersBetween(t, item.when, item.when, opts).length) return true;
  }
  return false;
}

/** The state after snoozing an item until a moment. */
export function snooze(state: QueueState, item: QueueItem, until: string): QueueState {
  const rest = state.snoozed.filter((s) => s.key !== item.key);
  const { until: _old, ...plain } = item as Snoozed;
  void _old;
  return { ...state, snoozed: [...rest, { ...plain, until }] };
}

/** Drops snoozes for an item (it was done or opened). */
export function unsnooze(state: QueueState, key: string): QueueState {
  return { ...state, snoozed: state.snoozed.filter((s) => s.key !== key) };
}

/** Reads saved state, mending anything missing or malformed. */
export function readQueueState(raw: unknown): QueueState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<QueueState>;
  return {
    lastCheck: typeof r.lastCheck === "string" ? r.lastCheck : undefined,
    fired: r.fired && typeof r.fired === "object" ? { ...r.fired } : {},
    snoozed: Array.isArray(r.snoozed) ? r.snoozed.filter((s) => s && typeof s.until === "string" && typeof s.key === "string") : [],
  };
}

/* ---------- The file for the phone app ---------- */

/** What the phone app reads: one entry per reminder in the next days. */
export interface PhoneReminder {
  id: string;
  when: string;
  title: string;
  project?: string;
  path: string;
  line: number;
  occurrence?: string;
  /** When the task starts or is due: "YYYY-MM-DD" or "YYYY-MM-DD HH:MM" (0.8.6). */
  start?: string;
}

export const PHONE_FILE_VERSION = 1;

/** What else the phone app needs (0.8.6): projects for `+` suggestions, and how dates are read. */
export interface PhoneExtras {
  projects?: { short: string; shorts: string[]; title: string; colour?: string }[];
  settings?: { weekStart: number; clock12: boolean; monthFirst: boolean; remindTime: string; linkDates: boolean };
  /** Home-screen widgets' results, by widget id (0.8.7). */
  widgets?: Record<string, unknown>;
  /** Which device wrote the note, and when (0.8.9; see task/phoneWriter). */
  writer?: { device: string; at: number };
}

/** The note Praxis keeps for the phone app: a short explanation, then the data as JSON. */
export function phoneFileText(items: QueueItem[], extras: PhoneExtras = {}): string {
  const reminders: PhoneReminder[] = items.map((i) => ({
    id: i.key,
    when: i.when,
    title: i.title,
    ...(i.project ? { project: i.project } : {}),
    path: i.path,
    line: i.line,
    ...(i.occurrence ? { occurrence: i.occurrence } : {}),
    ...(i.start ? { start: i.start.time ? `${i.start.date} ${i.start.time}` : i.start.date } : {}),
  }));
  const json = JSON.stringify({ version: PHONE_FILE_VERSION, reminders, ...extras }, null, 2);
  return [
    "---",
    "praxis: reminders",
    "---",
    "Praxis writes this note for its phone app: your reminders for the next 60 days. Don't edit it; it is rewritten when your tasks change.",
    "",
    "```json",
    json,
    "```",
    "",
  ].join("\n");
}

/** The reminders in a phone file's text, or undefined if it can't be read. */
export function readPhoneFile(text: string): PhoneReminder[] | undefined {
  const m = /```json\s*\n([\s\S]*?)\n```/.exec(text);
  if (!m) return undefined;
  try {
    const data = JSON.parse(m[1]) as { version?: number; reminders?: PhoneReminder[] } | null;
    return data?.version === PHONE_FILE_VERSION && Array.isArray(data.reminders) ? data.reminders : undefined;
  } catch {
    return undefined;
  }
}

/** Window for the phone file: from the start of today for 60 days. */
export function phoneWindow(today: string): { from: string; to: string } {
  return { from: `${today} 00:00`, to: `${addDays(today, 60)} 23:59` };
}
