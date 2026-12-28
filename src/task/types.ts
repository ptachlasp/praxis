import type { Reminder } from "./remind";

/** Task statuses, matching ITM's checkbox characters. */
export type TaskStatus = "todo" | "doing" | "waiting" | "done" | "cancelled";

export const STATUS_CHAR: Record<TaskStatus, string> = {
  todo: " ",
  doing: "/",
  waiting: "?",
  done: "x",
  cancelled: "-",
};

export const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: "To do",
  doing: "In progress",
  waiting: "Waiting",
  done: "Done",
  cancelled: "Cancelled",
};

export function statusFromChar(ch: string): TaskStatus {
  switch (ch) {
    case "x":
    case "X":
      return "done";
    case "/":
      return "doing";
    case "?":
      return "waiting";
    case "-":
      return "cancelled";
    default:
      return "todo";
  }
}

export function isClosed(status: TaskStatus): boolean {
  return status === "done" || status === "cancelled";
}

/** How long after the step before a step comes up (0.8.11). */
export interface StepGap {
  /** Minutes; days and weeks are counted as 1440 and 10080. */
  minutes: number;
  /** A time of day for the step, HH:MM. */
  at?: string;
}

/** When a task is planned to happen. */
export interface Schedule {
  /** Start date, YYYY-MM-DD. */
  date: string;
  /** Start time, HH:MM. */
  start?: string;
  /** End time, HH:MM (time range on a single day). */
  end?: string;
  /** Last day of a multi-day span, YYYY-MM-DD. */
  endDate?: string;
  /** Whether the date was written as a wikilink, [[YYYY-MM-DD]]. */
  linked?: boolean;
}

export interface Deadline {
  date: string;
  time?: string;
  linked?: boolean;
}

export interface Completion {
  date: string;
  linked?: boolean;
  /** "check" = ✓date (ITM), "emoji" = ✅ date (Tasks). */
  style: "check" | "emoji";
}

/** The kinds of metadata token that can trail a task's title. */
export type TokenKind =
  | "project"
  | "scheduled"
  | "duration"
  | "after"
  | "deadline"
  | "repeat"
  | "until"
  | "skip"
  | "remind"
  | "priority"
  | "tag"
  | "completion"
  | "destination"
  | "note"
  | "blockId";

/** Order in which the plugin writes metadata after the title. */
export const TOKEN_ORDER: Record<TokenKind, number> = {
  project: 0,
  scheduled: 1,
  duration: 2,
  after: 2.5,
  deadline: 3,
  repeat: 4,
  until: 4.1,
  skip: 4.2,
  remind: 4.3,
  priority: 5,
  tag: 6,
  completion: 7,
  destination: 8,
  note: 8.5,
  blockId: 9,
};

export interface Token {
  kind: TokenKind;
  /** Offset in the full line where the token text starts. */
  from: number;
  /** Offset in the full line where the token text ends. */
  to: number;
  text: string;
}

/** A `+name` project marker found anywhere in the task text. */
export interface ProjectMention {
  name: string;
  from: number;
  to: number;
  /** True when it sits among the trailing metadata rather than mid-title. */
  trailing: boolean;
}

export interface ParsedTask {
  /** The full original line. */
  line: string;
  /** Callout/blockquote prefix such as "> ", if any. */
  quote: string;
  /** Leading whitespace before the bullet. */
  indent: string;
  /** Indent width with tabs counted as 4 columns, for nesting. */
  indentWidth: number;
  bullet: string;
  statusChar: string;
  /** Offset of the status character in the line. */
  statusIndex: number;
  status: TaskStatus;
  /** Title text: everything before the trailing metadata. May contain mid-title +mentions and #tags. */
  title: string;
  titleFrom: number;
  titleTo: number;
  /** Every +name marker in the line, trailing or mid-title, in order. Resolved against projects later. */
  projects: ProjectMention[];
  scheduled?: Schedule;
  durationMinutes?: number;
  deadline?: Deadline;
  /** Recurrence, e.g. "every week" or "every monday every friday". */
  repeat?: string;
  /** Last day a repeating task can occur (`until 2026-12-20`). */
  until?: string;
  /** Occurrences left out of a repeating task (`skip 2026-11-09, 2026-11-23`). */
  skip?: string[];
  /** Reminders (`remind 15m before, at 08:30`), 0.8.4. */
  reminders?: Reminder[];
  priority?: 1 | 2 | 3;
  /** A step's gap after the step before it (`1w after`, `2d after at 09:00`), 0.8.11. Only on numbered lines. */
  after?: StepGap;
  /** Tags in the trailing metadata. */
  tags: string[];
  /** Every tag anywhere in the line (title and metadata), without "#". */
  allTags: string[];
  completion?: Completion;
  /** Legacy ITM `~[[Note#Heading]]` destination. */
  destination?: string;
  blockId?: string;
  /** A note on the task line itself: everything after `note:` (kept out of the title). */
  note?: string;
  /** Trailing metadata tokens, in line order. */
  tokens: Token[];
}

/** Fields that can be changed through updateTaskLine. Use null to remove a field. */
export interface TaskPatch {
  status?: TaskStatus;
  title?: string;
  /** Full list of trailing project markers (mid-title mentions are left alone). */
  projects?: string[];
  scheduled?: Schedule | null;
  durationMinutes?: number | null;
  deadline?: Deadline | null;
  repeat?: string | null;
  /** `until` date of a repeating task. */
  until?: string | null;
  /** Full list of skipped dates. An empty list or null removes `skip`. */
  skip?: string[] | null;
  /** Full list of reminders. An empty list or null removes `remind`. */
  reminders?: Reminder[] | null;
  priority?: 1 | 2 | 3 | null;
  /** A step's gap after the step before it. */
  after?: StepGap | null;
  /** Full list of trailing tags, without "#". */
  tags?: string[];
  completion?: Completion | null;
  blockId?: string | null;
  /** The note on the task line (`note: …`). */
  note?: string | null;
}
