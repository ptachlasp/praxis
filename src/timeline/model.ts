import { buildEvents, CalEvent } from "../calendar/events";
import { IndexedTask, Model, Project } from "../model/types";
import { addDays, addMonths, daysBetween, startOfMonth, startOfWeek } from "../task/datetime";
import { Deadline, isClosed, Schedule } from "../task/types";

export type TimelineScale = "day" | "week" | "month";

export interface TimelineRange {
  start: string;
  end: string;
  days: number;
  /** Width of one day in pixels. */
  dayWidth: number;
}

/** Pixels per day at each scale. */
export const DAY_WIDTH: Record<TimelineScale, number> = { day: 40, week: 16, month: 5 };

/**
 * The dates drawn at each scale around the anchor date: a little history, then the weeks or
 * months ahead. The view scrolls sideways within this; ‹ and › move it by `step`.
 */
export function rangeBetween(scale: TimelineScale, start: string, end: string, dayWidth = DAY_WIDTH[scale]): TimelineRange {
  return { start, end, days: daysBetween(start, end) + 1, dayWidth };
}

/** Zoom steps, in pixels per day. */
export const ZOOM_LEVELS = [3, 4, 5, 6, 8, 10, 12, 14, 16, 20, 24, 30, 40, 52, 64, 80];

/** Which headings a zoom level gets: days when a day is wide enough to label, then weeks, then months. */
export function scaleForWidth(dayWidth: number): TimelineScale {
  return dayWidth >= 30 ? "day" : dayWidth >= 9 ? "week" : "month";
}

/** The next zoom level in (1) or out (-1) from a width. */
export function nextZoom(dayWidth: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_LEVELS.find((z) => z > dayWidth + 0.01) ?? ZOOM_LEVELS[ZOOM_LEVELS.length - 1];
  return [...ZOOM_LEVELS].reverse().find((z) => z < dayWidth - 0.01) ?? ZOOM_LEVELS[0];
}

/** How many days the range grows by when you scroll near either end. */
export const GROW_DAYS: Record<TimelineScale, number> = { day: 28, week: 84, month: 183 };
/** The most days kept at once; the far end is trimmed beyond this. */
export const MAX_DAYS: Record<TimelineScale, number> = { day: 400, week: 1100, month: 5000 };

export function timelineRange(scale: TimelineScale, anchor: string, dayWidth = DAY_WIDTH[scale]): TimelineRange {
  let start: string;
  let end: string;
  switch (scale) {
    case "day":
      start = addDays(startOfWeek(anchor), -7);
      end = addDays(start, 7 * 8 - 1);
      break;
    case "week":
      start = addDays(startOfWeek(anchor), -7 * 4);
      end = addDays(start, 7 * 30 - 1);
      break;
    case "month":
      start = addMonths(startOfMonth(anchor), -2);
      end = addDays(addMonths(start, 15), -1);
      break;
  }
  return { start, end, days: daysBetween(start, end) + 1, dayWidth };
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAY_LETTER = ["S", "M", "T", "W", "T", "F", "S"];

export interface HeaderCell {
  /** Days from the start of the range, and how many days the cell covers (both clipped to the range). */
  from: number;
  length: number;
  label: string;
  /** For day cells: Saturday or Sunday. */
  weekend?: boolean;
  /** Contains today. */
  today?: boolean;
}

/** Two rows of headings: months (or years) on top, then days, weeks or months. */
export function timelineHeader(scale: TimelineScale, range: TimelineRange, today: string): { top: HeaderCell[]; bottom: HeaderCell[] } {
  const top: HeaderCell[] = [];
  const bottom: HeaderCell[] = [];
  const clip = (from: number, length: number) => {
    const a = Math.max(0, from);
    const b = Math.min(range.days, from + length);
    return { from: a, length: b - a };
  };
  const within = (from: string, to: string) => today >= from && today <= to;

  if (scale === "month") {
    // Years on top, months below.
    for (let y = Number(range.start.slice(0, 4)); y <= Number(range.end.slice(0, 4)); y++) {
      const s = `${y}-01-01`;
      const c = clip(daysBetween(range.start, s), daysBetween(s, `${y + 1}-01-01`));
      if (c.length > 0) top.push({ ...c, label: String(y) });
    }
  } else {
    for (let m = startOfMonth(range.start); m <= range.end; m = addMonths(m, 1)) {
      const next = addMonths(m, 1);
      const c = clip(daysBetween(range.start, m), daysBetween(m, next));
      if (c.length > 0) top.push({ ...c, label: `${MONTH_LONG[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}` });
    }
  }

  if (scale === "day") {
    for (let i = 0; i < range.days; i++) {
      const d = addDays(range.start, i);
      const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
      bottom.push({ from: i, length: 1, label: `${DAY_LETTER[wd]} ${Number(d.slice(8))}`, weekend: wd === 0 || wd === 6, today: d === today });
    }
  } else if (scale === "week") {
    // Weeks run Monday to Sunday, whatever day the range starts on.
    for (let d = startOfWeek(range.start); d <= range.end; d = addDays(d, 7)) {
      const c = clip(daysBetween(range.start, d), 7);
      if (c.length > 0) bottom.push({ ...c, label: `${Number(d.slice(8))} ${MONTH_SHORT[Number(d.slice(5, 7)) - 1]}`, today: within(d, addDays(d, 6)) });
    }
  } else {
    for (let m = startOfMonth(range.start); m <= range.end; m = addMonths(m, 1)) {
      const next = addMonths(m, 1);
      const c = clip(daysBetween(range.start, m), daysBetween(m, next));
      if (c.length > 0) bottom.push({ ...c, label: MONTH_SHORT[Number(m.slice(5, 7)) - 1], today: within(m, addDays(next, -1)) });
    }
  }
  return { top, bottom };
}

export type BarKind = "span" | "day" | "timed" | "deadline" | "parent";

/** One thing drawn on a project's row. */
export interface Bar {
  key: string;
  event: CalEvent;
  task: IndexedTask;
  kind: BarKind;
  /** Days from the range start (clipped), and length in days (at least 1). */
  from: number;
  length: number;
  clippedStart: boolean;
  clippedEnd: boolean;
  lane: number;
  ghost: boolean;
  closed: boolean;
  /** For a parent: how many bars of its subtasks it holds, and whether they are folded away. */
  children?: number;
  collapsed?: boolean;
  /** How deeply nested inside parent bars (0 = not inside one). */
  depth: number;
  /** For a parent: the lanes its subtasks take up below it (drawn as one box). */
  spanLanes?: number;
  /** For a parent: the days its box covers (its own dates and all its subtasks'). */
  boxFrom?: number;
  boxLength?: number;
  /** For a parent: the bar shows the parent's own dates, so it can be dragged like any other. */
  ownDates?: boolean;
}

export interface TimelineRow {
  /** Null for the row of tasks that belong to no project (0.8.18). */
  project: Project | null;
  bars: Bar[];
  lanes: number;
  /** Open tasks with no date, in plan order: the "undated" tray. */
  undated: IndexedTask[];
  /** Open tasks in total. */
  open: number;
  /** The project's own dates, if it has any: start/end properties or the spread of its dated tasks. */
  extent?: { from: number; length: number; clippedStart: boolean; clippedEnd: boolean };
  /** The project's deadline property, as days from the range start, if within range. */
  deadline?: number;
}

export interface RowOptions {
  showDone: boolean;
  /** Tasks must pass these to be drawn (the filter bar). */
  filter?: (t: IndexedTask) => boolean;
  /**
   * Room a bar's title takes, in pixels from the bar's start: at least the bar itself. A title
   * longer than its bar may run on a little past it (see labelRoom), then fades.
   */
  labelRoom?: (bar: { task: IndexedTask; kind: BarKind; ghost: boolean }, barWidth: number) => number;
  /** Parent tasks (by id) whose subtasks are folded away. */
  collapsed?: Set<string>;
}

/** Rough width of a bar's text: checkbox (and fold arrow for parents) plus the title. */
export function estimateLabelWidth(title: string, extra = 0): number {
  return Math.ceil(38 + extra + title.length * 6.7);
}

/**
 * How far a bar's title may run from the bar's start: within the bar if it fits; otherwise up to
 * one column of the scale (three days in Days, a week in Weeks, a month in Months), where it fades.
 */
export function labelRoom(dayWidth: number, title: string, barWidth: number, parent: boolean): number {
  const column = dayWidth >= 30 ? 3 * dayWidth : dayWidth >= 10 ? 7 * dayWidth : 30.4 * dayWidth;
  const wanted = estimateLabelWidth(title, parent ? 18 : 0);
  return Math.max(barWidth, Math.min(wanted, Math.round(column)));
}

/** The row of tasks that belong to no project, or null when there is nothing to put on it (0.8.18). */
export function looseRow(model: Model, range: TimelineRange, opts: RowOptions): TimelineRow | null {
  const row = taskRow(model, null, model.tasks.filter((t) => !t.projectPaths.length), range, opts);
  return row.bars.length || (opts.filter ? row.undated.length : row.open) ? row : null;
}

/** The bars for one project across the range. */
export function projectRow(model: Model, project: Project, range: TimelineRange, opts: RowOptions): TimelineRow {
  return taskRow(model, project, model.projectTasks.get(project.path) ?? [], range, opts);
}

/** A row's bars, packed into lanes so neither bars nor labels overlap. */
function taskRow(model: Model, project: Project | null, all: IndexedTask[], range: TimelineRange, opts: RowOptions): TimelineRow {
  const tasks = opts.filter ? all.filter(opts.filter) : all;
  const events = buildEvents(tasks, range.start, range.end, { showDone: opts.showDone });
  const bars: Bar[] = events.map((e) => {
    const kind: BarKind = e.kind === "deadline" ? "deadline" : e.kind === "timed" ? "timed" : e.endDate > e.date ? "span" : "day";
    const from = daysBetween(range.start, e.date);
    const to = daysBetween(range.start, e.endDate);
    const a = Math.max(0, from);
    const b = Math.min(range.days - 1, to);
    return {
      key: e.key,
      event: e,
      task: e.task,
      kind,
      from: a,
      length: b - a + 1,
      clippedStart: from < 0,
      clippedEnd: to > range.days - 1,
      lane: 0,
      ghost: e.ghost,
      closed: e.closed,
      depth: 0,
    };
  });

  const w = range.dayWidth;
  const footprint = (bar: Bar) => {
    const width = bar.kind === "deadline" ? w : bar.length * w;
    // Repeats show no title past their bar, so a long run of them stays on one lane.
    if (bar.ghost) return { start: bar.from * w, end: bar.from * w + width };
    const room = opts.labelRoom ? opts.labelRoom(bar, width) : labelRoom(range.dayWidth, bar.task.title, width, false);
    return { start: bar.from * w, end: bar.from * w + Math.max(width, room) };
  };

  // Subtasks sit inside their parent: each parent with dated subtasks becomes a block of lanes,
  // its own bar on top spanning everything below it.
  const inProject = new Set(tasks.map((t) => t.id));
  const parentOf = (t: IndexedTask) => (t.parentId && inProject.has(t.parentId) ? t.parentId : undefined);
  const barsUnder = new Map<string | undefined, Bar[]>();
  const childParents = new Map<string | undefined, Set<string>>();
  for (const bar of bars) {
    // Attach the bar to its task's own group if the task is itself a parent of dated subtasks (handled below),
    // otherwise to its parent's group.
    const key = parentOf(bar.task);
    if (!barsUnder.has(key)) barsUnder.set(key, []);
    barsUnder.get(key)!.push(bar);
  }
  // Every ancestor of a bar's task is a parent group.
  const isGroup = new Set<string>();
  for (const bar of bars) {
    let id = parentOf(bar.task);
    let child: string | undefined = bar.task.id;
    while (id) {
      isGroup.add(id);
      const up = parentOf(model.byId.get(id)!);
      if (!childParents.has(up)) childParents.set(up, new Set());
      childParents.get(up)!.add(id);
      child = id;
      id = up;
    }
    void child;
  }

  interface Block {
    items: Bar[];
    height: number;
    start: number;
    end: number;
    from: number;
  }
  const order = (b: Bar) => (b.kind === "deadline" ? 1 : 0);
  const pack = (blocks: Block[]): Block => {
    blocks.sort((x, y) => x.from - y.from || y.height - x.height || x.start - y.start);
    const laneEnds: number[] = [];
    const items: Bar[] = [];
    for (const b of blocks) {
      let lane = 0;
      for (; ; lane++) {
        let fits = true;
        for (let k = lane; k < lane + b.height; k++) if ((laneEnds[k] ?? -Infinity) > b.start) fits = false;
        if (fits) break;
      }
      for (let k = lane; k < lane + b.height; k++) laneEnds[k] = Math.max(laneEnds[k] ?? -Infinity, b.end);
      for (const it of b.items) {
        it.lane += lane;
        items.push(it);
      }
    }
    const starts = blocks.map((b) => b.start);
    const ends = blocks.map((b) => b.end);
    return {
      items,
      height: laneEnds.length,
      start: starts.length ? Math.min(...starts) : 0,
      end: ends.length ? Math.max(...ends) : 0,
      from: blocks.length ? Math.min(...blocks.map((b) => b.from)) : 0,
    };
  };
  const leaf = (bar: Bar, depth: number): Block => {
    bar.lane = 0;
    bar.depth = depth;
    const f = footprint(bar);
    return { items: [bar], height: 1, start: f.start, end: f.end, from: bar.from };
  };
  const out: Bar[] = [];
  const group = (parentId: string | undefined, depth: number): Block[] => {
    const own = (barsUnder.get(parentId) ?? []).filter((b) => !isGroup.has(b.task.id)).sort((x, y) => x.from - y.from || order(x) - order(y));
    const blocks = own.map((b) => leaf(b, depth));
    for (const id of childParents.get(parentId) ?? []) blocks.push(parentBlock(id, depth));
    return blocks;
  };
  const parentBlock = (id: string, depth: number): Block => {
    const task = model.byId.get(id)!;
    // A parent with its own date or span is drawn as that bar, on top of its subtasks; its other
    // bars (a deadline, repeats) go inside with the subtasks.
    const mine = (barsUnder.get(parentOf(task)) ?? []).filter((b) => b.task.id === id);
    const own = mine.find((b) => !b.ghost && (b.kind === "span" || b.kind === "day"));
    const ownBars = mine.filter((b) => b !== own).map((b) => leaf(b, depth + 1));
    const inner = pack([...ownBars, ...group(id, depth + 1)]);
    const real = [...inner.items.filter((b) => !b.ghost), ...(own ? [own] : [])];
    const span = real.length ? real : inner.items;
    const boxFrom = Math.min(...span.map((b) => b.from));
    const boxTo = Math.max(...span.map((b) => b.from + b.length - 1));
    const from = own ? own.from : boxFrom;
    const to = own ? own.from + own.length - 1 : boxTo;
    const clippedStart = own ? own.clippedStart : span.some((b) => b.from === from && b.clippedStart);
    const clippedEnd = own ? own.clippedEnd : span.some((b) => b.from + b.length - 1 === to && b.clippedEnd);
    const collapsed = !!opts.collapsed?.has(id);
    const head: Bar = {
      key: `${id}:parent`,
      event: own
        ? own.event
        : { key: `${id}:parent`, task, kind: "allday", date: addDays(range.start, from), endDate: addDays(range.start, to), ghost: false, closed: isClosed(task.status) },
      task,
      kind: "parent",
      from,
      length: to - from + 1,
      clippedStart,
      clippedEnd,
      lane: 0,
      ghost: false,
      closed: isClosed(task.status),
      children: inner.items.filter((b) => !b.ghost && b.kind !== "parent").length,
      collapsed,
      depth,
      spanLanes: collapsed ? 0 : inner.height,
      boxFrom,
      boxLength: boxTo - boxFrom + 1,
      ownDates: !!own,
    };
    const f = footprint(head);
    const boxEnd = (boxTo + 1) * w;
    if (collapsed) return { items: [head], height: 1, start: Math.min(f.start, boxFrom * w), end: f.end, from: boxFrom };
    for (const it of inner.items) it.lane += 1;
    return {
      items: [head, ...inner.items],
      height: inner.height + 1,
      start: Math.min(f.start, inner.start, boxFrom * w),
      end: Math.max(f.end, inner.end, boxEnd),
      from: boxFrom,
    };
  };
  const top = pack(group(undefined, 0));
  out.push(...top.items);
  const laneCount = top.height;

  const open = all.filter((t) => !isClosed(t.status));
  const undated = open.filter((t) => !t.scheduled && !t.deadline && (!opts.filter || opts.filter(t)));

  // The project's extent: its own start/end, or else the spread of its dated tasks.
  let extent: TimelineRow["extent"];
  const dated = all.filter((t) => !isClosed(t.status) || opts.showDone).flatMap((t) => {
    const out: string[] = [];
    if (t.scheduled) out.push(t.scheduled.date, t.scheduled.endDate ?? t.scheduled.date);
    if (t.deadline) out.push(t.deadline.date);
    return out;
  });
  const first = project?.start ?? (dated.length ? dated.reduce((m, d) => (d < m ? d : m)) : undefined);
  let last = project?.end ?? (dated.length ? dated.reduce((m, d) => (d > m ? d : m)) : undefined);
  if (project && !project.end && project.deadline && (!last || project.deadline > last)) last = project.deadline;
  if (project && first && last && last >= first && first <= range.end && last >= range.start) {
    const from = daysBetween(range.start, first);
    const to = daysBetween(range.start, last);
    const a = Math.max(0, from);
    const b = Math.min(range.days - 1, to);
    extent = { from: a, length: b - a + 1, clippedStart: from < 0, clippedEnd: to > range.days - 1 };
  }

  let deadline: number | undefined;
  if (project?.deadline && project.deadline >= range.start && project.deadline <= range.end) deadline = daysBetween(range.start, project.deadline);

  return { project, bars: out, lanes: Math.max(1, laneCount), undated, open: open.length, extent, deadline };
}

// ───────────────────────── drag maths ─────────────────────────

/** The day under a horizontal position on the track (0 = range start), clamped to the range. */
export function dayIndexAt(x: number, range: TimelineRange): number {
  return Math.max(0, Math.min(range.days - 1, Math.floor(x / range.dayWidth)));
}

/** A bar moved by whole days: a span or day keeps its length, a timed task keeps its times. */
export function moveBar(bar: Bar, shift: number): { scheduled?: Schedule; deadline?: Deadline } {
  const t = bar.task;
  if (bar.kind === "deadline") return { deadline: { ...t.deadline!, date: addDays(bar.ghost ? bar.event.date : t.deadline!.date, shift) } };
  const s = { ...t.scheduled!, ...ownDates(bar) };
  return { scheduled: { ...s, date: addDays(s.date, shift), endDate: s.endDate ? addDays(s.endDate, shift) : undefined } };
}

/** A bar's first and last day: the line's own dates, or for a later occurrence of a repeating task, the dates it's drawn on. */
function ownDates(bar: Bar): { date: string; endDate?: string } {
  if (bar.ghost) return { date: bar.event.date, endDate: bar.event.endDate !== bar.event.date ? bar.event.endDate : undefined };
  const s = bar.task.scheduled!;
  return { date: s.date, endDate: s.endDate };
}

/** A bar with a new last day (never before its first). A one-day task becomes a span; times are dropped. */
export function resizeBarEnd(bar: Bar, toDate: string): Schedule {
  const s = { ...bar.task.scheduled!, ...ownDates(bar) };
  const end = toDate < s.date ? s.date : toDate;
  return { date: s.date, endDate: end === s.date ? undefined : end, linked: s.linked };
}

/** A bar with a new first day (never after its last). */
export function resizeBarStart(bar: Bar, toDate: string): Schedule {
  const s = { ...bar.task.scheduled!, ...ownDates(bar) };
  const last = s.endDate ?? s.date;
  const start = toDate > last ? last : toDate;
  return { date: start, endDate: start === last ? undefined : last, linked: s.linked };
}

/** A new task from a click (one day) or drag (a span) on a row. */
export function newSpan(a: string, b: string): Schedule {
  const start = a < b ? a : b;
  const end = a < b ? b : a;
  return { date: start, endDate: end === start ? undefined : end };
}
