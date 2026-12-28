import { IndexedTask } from "../model/types";
import { isHeldUp } from "../model/sequence";
import { Query, rankOf } from "../query/query";
import { CalEvent } from "./events";
import { addDays, endOfMonth, startOfMonth, startOfWeek } from "../task/datetime";

export interface AgendaGroup {
  /** Subheadings inside the day (one per `group by` line); empty when the query doesn't group. */
  headings: string[];
  events: CalEvent[];
}

/** A day's events in the agenda: a span appears on its first visible day, other items on their own day. */
export function agendaEventsOn(events: CalEvent[], days: string[], date: string): CalEvent[] {
  return events.filter((e) => (e.kind === "allday" ? (e.date >= days[0] ? e.date === date : date === days[0]) : e.date === date));
}

/** Within a day, by default: highest priority first, then all-day before timed (by start), then title. */
export function defaultAgendaOrder(a: CalEvent, b: CalEvent): number {
  return (
    rankOf(a.task) - rankOf(b.task) ||
    (a.kind === "timed" ? a.start! : -1) - (b.kind === "timed" ? b.start! : -1) ||
    (a.task.title || "").localeCompare(b.task.title || "")
  );
}

/**
 * Steps of the same task keep their order (0.8.11), whatever else the sort says: once sorted, each
 * task's steps are put back in step order in the places they took. (Comparing steps only with each
 * other inside the sort isn't a consistent order once other items sit between them.) Timed steps
 * are left to the clock, so the day still reads top to bottom.
 */
export function keepStepOrder(events: CalEvent[]): CalEvent[] {
  const out = [...events];
  const slots = new Map<string, number[]>();
  out.forEach((e, i) => {
    const step = e.task.step;
    if (!step || e.kind === "timed") return;
    const list = slots.get(step.parentId) ?? [];
    list.push(i);
    slots.set(step.parentId, list);
  });
  for (const list of slots.values()) {
    if (list.length < 2) continue;
    const steps = list.map((i) => events[i]).sort((a, b) => a.task.step!.index - b.task.step!.index);
    list.forEach((slot, k) => (out[slot] = steps[k]));
  }
  return out;
}

/**
 * One day's items in the agenda. Each task appears once (a span is listed on one day, and its
 * deadline isn't listed again). The query's `sort by` lines replace the default order, and its
 * `group by` lines add subheadings inside the day.
 */
export function agendaDay(events: CalEvent[], query: Pick<Query, "sorters" | "groupers">): AgendaGroup[] {
  const byTask = (f: (a: IndexedTask, b: IndexedTask) => number) => (a: CalEvent, b: CalEvent) => f(a.task, b.task);
  const comparators = [...query.sorters.map((s) => byTask(s.compare)), defaultAgendaOrder];
  const sorted = keepStepOrder(
    [...events].sort((a, b) => {
      for (const c of comparators) {
        const r = c(a, b);
        if (r) return r;
      }
      return 0;
    }),
  );
  const seen = new Set<string>();
  const items = sorted.filter((e) => {
    const id = `${e.task.id}${e.ghost ? e.key : ""}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  if (!query.groupers.length) return items.length ? [{ headings: [], events: items }] : [];

  // As in a query block: a task goes into every combination of its labels (two tags, two groups).
  const groups = new Map<string, { keys: string[]; headings: string[]; events: CalEvent[] }>();
  for (const e of items) {
    let combos: { keys: string[]; headings: string[] }[] = [{ keys: [], headings: [] }];
    for (const g of query.groupers) {
      const labels = g.labels(e.task);
      combos = combos.flatMap((c) => labels.map((l) => ({ keys: [...c.keys, l.key], headings: [...c.headings, l.label] })));
    }
    for (const c of combos) {
      const id = `${c.keys.join("\u0000")}\u0001${c.headings.join("\u0000")}`;
      const entry = groups.get(id) ?? { ...c, events: [] };
      entry.events.push(e);
      groups.set(id, entry);
    }
  }
  return [...groups.values()]
    .sort((a, b) => {
      for (let i = 0; i < query.groupers.length; i++) {
        const r = a.keys[i] === b.keys[i] ? 0 : a.keys[i] < b.keys[i] ? -1 : 1;
        if (r) return query.groupers[i].reverse ? -r : r;
      }
      return 0;
    })
    .map((g) => ({ headings: g.headings, events: g.events }));
}

/** Open tasks whose scheduled date (the end of a span) or deadline has passed, earliest first. */
export function overdueTasks<T extends { status: string; scheduled?: { date: string; endDate?: string }; deadline?: { date: string }; step?: { state: string } }>(tasks: T[], today: string): T[] {
  const when = (t: T) => {
    const dates = [t.scheduled && (t.scheduled.endDate ?? t.scheduled.date), t.deadline?.date].filter((d): d is string => !!d && d < today);
    return dates.sort()[0];
  };
  return tasks
    // A step waiting on an earlier one isn't late: it's held up (0.8.11).
    .filter((t) => t.status !== "done" && t.status !== "cancelled" && t.step?.state !== "waiting" && when(t))
    .sort((a, b) => when(a).localeCompare(when(b)));
}

/** Dated steps whose day has come while the step they wait on is from an earlier day (0.8.11), earliest first. */
export function heldUpTasks<T extends Pick<IndexedTask, "status" | "scheduled" | "step">>(tasks: T[], today: string): T[] {
  return tasks
    .filter((t) => isHeldUp(t, today))
    .sort((a, b) => a.scheduled!.date.localeCompare(b.scheduled!.date));
}

/** Open tasks with a deadline from today to `days` days ahead, earliest first (the agenda's side panel). */
export function deadlinesSoon<T extends { status: string; deadline?: { date: string; time?: string } }>(tasks: T[], today: string, days = 14): T[] {
  const last = addDays(today, days - 1);
  const key = (t: T) => `${t.deadline!.date} ${t.deadline!.time ?? "99:99"}`;
  return tasks
    .filter((t) => t.status !== "done" && t.status !== "cancelled" && t.deadline && t.deadline.date >= today && t.deadline.date <= last)
    .sort((a, b) => key(a).localeCompare(key(b)));
}

/** The days a small month calendar shows: whole weeks from the one holding the 1st to the one holding the last day. */
export function miniMonthDays(month: string): string[] {
  const first = startOfWeek(startOfMonth(month));
  const last = addDays(startOfWeek(endOfMonth(month)), 6);
  const out: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) out.push(d);
  return out;
}

/** From this pane width the agenda's side columns show until a pill says otherwise (0.7.12). */
export const AGENDA_WIDE = 1000;

/**
 * Which of the desktop agenda's side columns show (0.7.12). Each pill's choice (true or false) holds
 * at any width; before one is made (null) a column shows when the pane is at least 1000px wide.
 * An open filter brings the right-hand column with it, since the filter panel lives there.
 */
export function agendaColumns(
  width: number,
  picker: boolean | null,
  side: boolean | null,
  filterOpen = false,
  narrow: { picker: boolean; side: boolean } = { picker: false, side: false },
): { picker: boolean; side: boolean; column: boolean; stacked: boolean } {
  // Narrow panes (0.8.3): one centred column, with the date picker and the overdue column stacked
  // above the days when their pills ask for them. Narrow keeps its own choices, off by default.
  if (width > 0 && width < AGENDA_NARROW) return { picker: narrow.picker, side: narrow.side, column: narrow.side || filterOpen, stacked: true };
  const wide = width >= AGENDA_WIDE;
  const showPicker = picker ?? wide;
  const showSide = side ?? wide;
  return { picker: showPicker, side: showSide, column: showSide || filterOpen, stacked: false };
}

/** Below this pane width the agenda is one column (0.8.3). */
export const AGENDA_NARROW = 760;

/** Which width band the agenda is in: a change of band redraws it. */
export function agendaBand(width: number): "narrow" | "mid" | "wide" {
  return width < AGENDA_NARROW ? "narrow" : width < AGENDA_WIDE ? "mid" : "wide";
}
