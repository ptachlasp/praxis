import { isValidRepeat, parseTaskLine } from "../task/parse";
import { isClosed, ParsedTask } from "../task/types";

export interface SourceLine {
  path: string;
  /** Zero-based line number. */
  line: number;
  text: string;
}

export type IssueKind = "date-in-title" | "braces-in-title" | "repeat-in-title" | "legacy-destination";

export const ISSUE_LABEL: Record<IssueKind, string> = {
  "date-in-title": "A date was left in the title (not at the end of the line, or not a real date)",
  "braces-in-title": "Braces were left in the title (not a valid deadline)",
  "repeat-in-title": "A repeat rule was left in the title (not at the end of the line)",
  "legacy-destination": "A ~[[note]] move-to link",
};

export interface Issue {
  kind: IssueKind;
  source: SourceLine;
  task: ParsedTask;
}

export interface Report {
  files: number;
  tasks: number;
  open: number;
  closed: number;
  scheduled: number;
  timed: number;
  ranges: number;
  spans: number;
  durations: number;
  deadlines: number;
  recurring: number;
  withProjects: number;
  issues: Issue[];
}

const DATE_LIKE = /\d{4}-\d{2}-\d{2}/;
const BRACES = /\{[^{}]*\}/;
const REPEAT_LIKE = /\bevery\s+(?:(?:other|second|third|fourth|\d+(?:st|nd|rd|th)?)\s+)?(?:day|week|month|year|sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b/i;

/** Read-only analysis of task lines. Nothing here changes any file. */
export function analyse(lines: SourceLine[]): Report {
  const report: Report = {
    files: new Set(lines.map((l) => l.path)).size,
    tasks: 0,
    open: 0,
    closed: 0,
    scheduled: 0,
    timed: 0,
    ranges: 0,
    spans: 0,
    durations: 0,
    deadlines: 0,
    recurring: 0,
    withProjects: 0,
    issues: [],
  };

  for (const source of lines) {
    const task = parseTaskLine(source.text);
    if (!task) continue;
    report.tasks++;
    if (isClosed(task.status)) report.closed++;
    else report.open++;
    if (task.scheduled) report.scheduled++;
    if (task.scheduled?.start) report.timed++;
    if (task.scheduled?.end) report.ranges++;
    if (task.scheduled?.endDate) report.spans++;
    if (task.durationMinutes) report.durations++;
    if (task.deadline) report.deadlines++;
    if (task.repeat) report.recurring++;
    if (task.projects.length) report.withProjects++;

    const issue = (kind: IssueKind) => report.issues.push({ kind, source, task });
    // Links are stripped first so that [[Notes 2026-11-03]] style names don't count.
    const title = task.title.replace(/\[\[[^\]]*\]\]/g, "").replace(/`[^`]*`/g, "");
    if (DATE_LIKE.test(title)) issue("date-in-title");
    if (BRACES.test(title)) issue("braces-in-title");
    const repeat = REPEAT_LIKE.exec(title);
    if (repeat && isValidRepeat(repeat[0])) issue("repeat-in-title");
    if (task.destination) issue("legacy-destination");
  }
  return report;
}
