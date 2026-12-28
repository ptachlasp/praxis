import { addDays, daysBetween } from "./datetime";
import type { Deadline, Schedule, TaskPatch } from "./types";

/**
 * The change that moves a task to another day. A scheduled task moves there with its times; a span
 * keeps its length. A task without a scheduled date gets one; a deadline stays where it is.
 * For a later occurrence of a repeating task, the patch is that occurrence's new schedule (see reschedule).
 */
export function postponePatch(task: { scheduled?: Schedule }, to: string): TaskPatch {
  const s = task.scheduled;
  if (!s) return { scheduled: { date: to } };
  // A span keeps its length, counted from its new start.
  const moved: Schedule = { ...s, date: to };
  if (s.endDate) moved.endDate = addDays(to, daysBetween(s.date, s.endDate));
  return { scheduled: moved };
}

/** The day after `date`, or tomorrow when `date` is today or earlier. */
export function dayOn(date: string, today: string): string {
  const tomorrow = addDays(today, 1);
  return date < tomorrow ? tomorrow : addDays(date, 1);
}

/**
 * Postpone a day (0.8.1), for the `>>` button and the task menu. A task due today or overdue goes to
 * tomorrow; one on tomorrow or later moves one day on. A task with only a deadline (or a row shown
 * for its deadline) has its deadline moved instead; one with no date at all gets tomorrow.
 * `occurrence` is the day of a later occurrence of a repeating task, counted from instead of the line's date.
 */
export function postponeDayPatch(
  task: { scheduled?: Schedule; deadline?: Deadline },
  today: string,
  opts: { deadline?: boolean; occurrence?: string } = {},
): TaskPatch {
  if (task.deadline && (opts.deadline || !task.scheduled)) {
    return { deadline: { ...task.deadline, date: dayOn(task.deadline.date, today) } };
  }
  if (!task.scheduled) return { scheduled: { date: addDays(today, 1) } };
  return postponePatch(task, dayOn(opts.occurrence ?? task.scheduled.date, today));
}
