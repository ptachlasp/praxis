/**
 * The reminder list (0.8.7): a few ready-made choices that fit the task, each with the time it would
 * go off, in place of the before/at/on boxes. Used by the strip in notes and the windows, and by the
 * phone app's Quick add. Pure.
 */
import { addDays, showTime } from "../task/datetime";
import { formatReminder, Reminder, reminderMoment, reminderProblem, RemindableTask, shiftMoment } from "../task/remind";
import { describeMoment } from "./remindWords";

export interface RemindOption {
  /** "15 minutes before", "Tomorrow morning". */
  label: string;
  reminder: Reminder;
  /** The stored item, e.g. "15m before". */
  text: string;
  /** When it would go off ("YYYY-MM-DD HH:MM"). */
  when: string;
  /** The time for the list: "21:45", "Thu 09:00". */
  whenLabel: string;
}

const EVENING = "18:00";

function fixedAt(moment: string): Reminder {
  return { kind: "fixed", date: moment.slice(0, 10), time: moment.slice(11) };
}

/** Shorter than describeMoment for the list: "21:45" today, "Thu 09:00" this week, else "Fri 4 Dec 09:00". */
export function shortWhen(when: string, now: string): string {
  const today = now.slice(0, 10);
  const date = when.slice(0, 10);
  const time = showTime(when.slice(11));
  if (date === today) return time;
  const days = Math.round((Date.parse(`${date}T00:00Z`) - Date.parse(`${today}T00:00Z`)) / 86_400_000);
  if (days > 0 && days < 7) {
    const name = new Date(`${date}T12:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
    return `${name} ${time}`;
  }
  return describeMoment(when, today);
}

/**
 * The choices for a task. `now` is "YYYY-MM-DD HH:MM". Choices already past, or that the task
 * can't have (minutes before a task with no time), are left out.
 */
export function remindOptions(task: RemindableTask, now: string, defaultTime = "09:00"): RemindOption[] {
  const today = now.slice(0, 10);
  const tomorrow = addDays(today, 1);
  const day = task.scheduled?.date ?? task.deadline?.date;
  const time = task.scheduled ? task.scheduled.start : task.deadline?.time;
  const repeats = !!task.repeat;
  const picks: [string, Reminder][] = [];
  const fromNow = (minutes: number) => fixedAt(shiftMoment(now.slice(0, 10), now.slice(11), -minutes));

  if (day && time) {
    picks.push(["15 minutes before", { kind: "before", minutes: 15, from: "start" }]);
    picks.push(["1 hour before", { kind: "before", minutes: 60, from: "start" }]);
    picks.push(["At the start", { kind: "start" }]);
  } else if (day) {
    picks.push([`On the day at ${showTime(defaultTime)}`, { kind: "start" }]);
    picks.push([`The day before at ${showTime(defaultTime)}`, { kind: "before", minutes: 1440, from: "start" }]);
  }
  if (!repeats) {
    picks.push(["In 30 minutes", fromNow(30)]);
    if (!day) picks.push(["In 1 hour", fromNow(60)]);
    if (!day && now.slice(11) < "17:30") picks.push(["This evening", fixedAt(`${today} ${EVENING}`)]);
    // Tomorrow morning, unless the task is over by then.
    if (!day || day >= tomorrow) picks.push(["Tomorrow morning", fixedAt(`${tomorrow} ${defaultTime}`)]);
  }

  const out: RemindOption[] = [];
  const seen = new Set<string>();
  for (const [label, r] of picks) {
    if (reminderProblem(task, r)) continue;
    const when = reminderMoment(task, r, { defaultTime });
    if (!when || when <= now || seen.has(when)) continue;
    seen.add(when);
    out.push({ label, reminder: r, text: formatReminder(r), when, whenLabel: shortWhen(when, now) });
  }
  return out;
}
