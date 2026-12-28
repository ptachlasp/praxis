import { formatDuration } from "./datetime";
import { formatReminders, Reminder } from "./remind";
import { Completion, Deadline, Schedule, STATUS_CHAR, StepGap, TaskStatus } from "./types";

const dateText = (date: string, linked?: boolean) => (linked ? `[[${date}]]` : date);

export function formatSchedule(s: Schedule): string {
  const date = dateText(s.date, s.linked);
  if (s.endDate && s.endDate !== s.date) return `${date}..${dateText(s.endDate, s.linked)}`;
  if (s.start && s.end) return `${date} ${s.start}-${s.end}`;
  if (s.start) return `${date} ${s.start}`;
  return date;
}

export function formatDeadline(d: Deadline): string {
  return `{${dateText(d.date, d.linked)}${d.time ? ` ${d.time}` : ""}}`;
}

export function formatCompletion(c: Completion): string {
  return c.style === "emoji" ? `✅ ${c.date}` : `✓${dateText(c.date, c.linked)}`;
}

export const formatUntil = (date: string) => `until ${date}`;
export const formatSkip = (dates: string[]) => `skip ${[...new Set(dates)].sort().join(", ")}`;
export const formatProject = (name: string) => `+${name}`;
export const formatTag = (tag: string) => `#${tag.replace(/^#/, "")}`;
export const formatPriority = (p: 1 | 2 | 3) => `p${p}`;

/** A step's gap, in its largest whole unit: `1w after`, `2d after at 09:00`, `90m after` (0.8.11). */
export function formatGap(g: StepGap): string {
  const m = g.minutes;
  const unit = m % 10080 === 0 ? [m / 10080, "w"] : m % 1440 === 0 ? [m / 1440, "d"] : m % 60 === 0 ? [m / 60, "h"] : [m, "m"];
  return `${unit[0]}${unit[1]} after${g.at ? ` at ${g.at}` : ""}`;
}
export { formatDuration };

export interface NewTask {
  title: string;
  status?: TaskStatus;
  indent?: string;
  projects?: string[];
  scheduled?: Schedule;
  durationMinutes?: number;
  deadline?: Deadline;
  repeat?: string;
  until?: string;
  skip?: string[];
  reminders?: Reminder[];
  priority?: 1 | 2 | 3;
  tags?: string[];
  completion?: Completion;
  blockId?: string;
  /** A step's gap (0.8.11); written only on numbered lines. */
  after?: StepGap;
  /** The list marker, "-" unless given ("1." for a step). */
  bullet?: string;
}

/** Builds a fresh task line in the plugin's canonical order. */
export function formatTaskLine(t: NewTask): string {
  const parts: string[] = [];
  for (const p of t.projects ?? []) parts.push(formatProject(p));
  if (t.scheduled) parts.push(formatSchedule(t.scheduled));
  // A duration is redundant once an end time or span is written.
  if (t.durationMinutes && !(t.scheduled?.end || t.scheduled?.endDate)) {
    parts.push(formatDuration(t.durationMinutes));
  }
  if (t.after && /^\d/.test(t.bullet ?? "")) parts.push(formatGap(t.after));
  if (t.deadline) parts.push(formatDeadline(t.deadline));
  if (t.repeat) parts.push(t.repeat);
  if (t.repeat && t.until) parts.push(formatUntil(t.until));
  if (t.repeat && t.skip?.length) parts.push(formatSkip(t.skip));
  if (t.reminders?.length) parts.push(formatReminders(t.reminders));
  if (t.priority) parts.push(formatPriority(t.priority));
  for (const tag of t.tags ?? []) parts.push(formatTag(tag));
  if (t.completion) parts.push(formatCompletion(t.completion));
  if (t.blockId) parts.push(`^${t.blockId}`);
  const status = STATUS_CHAR[t.status ?? "todo"];
  const meta = parts.length ? ` ${parts.join(" ")}` : "";
  return `${t.indent ?? ""}${t.bullet ?? "-"} [${status}] ${t.title.trim()}${meta}`;
}
