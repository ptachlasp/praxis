import { addDays } from "../task/datetime";
import { isClosed, TaskPatch, TaskStatus } from "../task/types";
import type { IndexedTask } from "./types";

/**
 * Sequences (0.8.11): a numbered list of tasks under a parent task is a sequence of steps, done in
 * order. The steps are linked only by where they sit, so no line carries an id.
 *
 * - The first open step is live; later open steps are waiting.
 * - A step without a date of its own comes up when the step before it is done (plus its gap, if it
 *   has one: `1w after`). The first step goes on the parent's date. Until then the step has an
 *   expected date, worked out from the step before.
 * - A live step without a date of its own is given its worked-out date (`step.derived`), so it shows
 *   in the calendar and lists like any dated task.
 * - A waiting step with a date of its own that has come is held up, not overdue (`isHeldUp`).
 */

export type StepState = "done" | "live" | "waiting";

export interface StepInfo {
  parentId: string;
  /** 1-based position in the sequence. */
  index: number;
  count: number;
  state: StepState;
  prevId?: string;
  nextId?: string;
  /** The date the step is on or expected on (its own date, or worked out from the step before). */
  expected?: string;
  /** The live step's date was worked out, not written on its line. */
  derived?: boolean;
  /** For a waiting step: the day of the open step it waits on (its date or expected date). */
  liveDate?: string;
}

export interface SequenceInfo {
  stepIds: string[];
  done: number;
  liveId?: string;
}

/** A numbered list item, as opposed to a bullet. */
export const isNumbered = (t: { bullet: string }) => /^\d/.test(t.bullet);

/** The day a step's gap lands on: days and weeks move the date, shorter gaps keep it. */
function afterGap(base: string, minutes: number): string {
  return minutes >= 1440 ? addDays(base, Math.floor(minutes / 1440)) : base;
}

/**
 * Marks the steps and sequences in a list of tasks, in place. `byId` must hold every task.
 * Called by buildModel once every task has its parent and children.
 */
export function markSequences(tasks: IndexedTask[], byId: Map<string, IndexedTask>): void {
  for (const parent of tasks) {
    const steps = parent.childIds.map((id) => byId.get(id)!).filter((c) => c && isNumbered(c));
    if (!steps.length) continue;
    const info: SequenceInfo = { stepIds: steps.map((s) => s.id), done: 0 };
    let prevDate: string | undefined = parent.scheduled?.date;
    let prevDone: string | undefined;
    let first = true;
    steps.forEach((s, i) => {
      const closed = isClosed(s.status);
      const own = s.scheduled?.date;
      let base: string | undefined;
      if (i === 0) base = parent.scheduled?.date;
      else base = prevDone ?? prevDate;
      const expected = own ?? (base && s.after ? afterGap(base, s.after.minutes) : base);
      const state: StepState = closed ? "done" : first ? "live" : "waiting";
      if (!closed && first) first = false;
      if (closed) info.done++;
      const step: StepInfo = { parentId: parent.id, index: i + 1, count: steps.length, state };
      if (i > 0) step.prevId = steps[i - 1].id;
      if (i < steps.length - 1) step.nextId = steps[i + 1].id;
      if (expected) step.expected = expected;
      if (state === "live" && !own && expected) {
        s.scheduled = { date: expected, ...(s.after?.at ? { start: s.after.at } : {}) };
        step.derived = true;
      }
      if (state === "live") info.liveId = s.id;
      s.step = step;
      // The next step counts from the day this one was ticked (or from its own day while open).
      prevDone = closed ? (s.completion?.date ?? expected) : undefined;
      prevDate = expected ?? prevDate;
    });
    // Waiting steps note the day of the step they wait on, so "held up" can tell a step stuck
    // behind an earlier day from one simply next in line on the same day.
    const live = info.liveId ? byId.get(info.liveId) : undefined;
    const liveDate = live?.scheduled?.date ?? live?.step?.expected;
    if (liveDate) for (const s of steps) if (s.step!.state === "waiting") s.step!.liveDate = liveDate;
    parent.sequence = info;
  }
}

/**
 * A waiting step whose own date has come while the step it waits on is from an earlier day:
 * stuck, not late. A step next in line on the same day is only waiting. (If the open step has no
 * day at all, a dated step whose day has come still counts as held up, so it isn't lost.)
 */
export function isHeldUp(t: Pick<IndexedTask, "step" | "scheduled" | "status">, today: string): boolean {
  if (!t.step || t.step.state !== "waiting" || t.step.derived || isClosed(t.status) || !t.scheduled) return false;
  const day = t.scheduled.date;
  return day <= today && !(t.step.liveDate && t.step.liveDate >= day);
}

/**
 * What else changes when a step's status changes: ticking the last open step closes the parent,
 * and reopening a step reopens a closed parent. Returns the parent's patch, or undefined.
 */
export function parentPatchFor(
  step: IndexedTask,
  next: TaskStatus,
  byId: Map<string, IndexedTask>,
  today: string,
): { parent: IndexedTask; patch: TaskPatch } | undefined {
  if (!step.step) return undefined;
  const parent = byId.get(step.step.parentId);
  if (!parent?.sequence) return undefined;
  const others = parent.sequence.stepIds.filter((id) => id !== step.id).map((id) => byId.get(id)!);
  if (isClosed(next)) {
    if (isClosed(parent.status) || others.some((o) => o && !isClosed(o.status))) return undefined;
    return { parent, patch: { status: "done", completion: { date: today, style: parent.completion?.style ?? "check" } } };
  }
  if (isClosed(parent.status)) return { parent, patch: { status: "todo", completion: null } };
  return undefined;
}
