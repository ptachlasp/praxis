import { isValidDate, isValidTime, normaliseTime, parseDuration } from "./datetime";
import {
  Completion,
  Deadline,
  ParsedTask,
  ProjectMention,
  Schedule,
  statusFromChar,
  Token,
  TokenKind,
} from "./types";
import { parseReminderList, REMIND_CLAUSE_RX } from "./remind";

/**
 * A task line: optional blockquote/callout prefix, indent, bullet, [status], body.
 * Groups: 1 quote, 2 indent, 3 bullet, 4 status char, 5 body.
 */
export const TASK_LINE = /^((?:[ \t]*>[ \t]?)*)([ \t]*)([-*+]|\d+[.)])[ \t]+\[(.)\][ \t]+(.*)$/;

const DATE = String.raw`(?:\[\[(\d{4}-\d{2}-\d{2})\]\]|(\d{4}-\d{2}-\d{2}))`;
const TIME = String.raw`(?:[01]?\d|2[0-3]):[0-5]\d`;

/** Repeat rule as ITM accepts it, one "every …" clause. */
const REPEAT_CLAUSE = String.raw`every\s+(?:(?:other|second|third|fourth|\d+(?:st|nd|rd|th)?)\s+)?(?:day|week|month|year|sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?`;

const TAG_BODY = String.raw`[\p{L}\p{N}_\-/]*[\p{L}_\-/][\p{L}\p{N}_\-/]*`;

/** Trailing-token patterns. Each is anchored to the end of the remaining body. */
const RX = {
  blockId: /\s\^([A-Za-z0-9-]+)\s*$/,
  tag: new RegExp(String.raw`(?:^|\s)#(${TAG_BODY})\s*$`, "u"),
  destination: /(?:^|\s)~\[\[([^[\]\r\n]+)\]\]\s*$/,
  completion: new RegExp(String.raw`(?:^|\s)(?:✓\s?${DATE}|✅\s*${DATE})\s*$`),
  priority: /(?:^|\s)p([123])\s*$/i,
  deadline: /(?:^|\s)\{([^{}]+)\}\s*$/,
  duration: /(?:^|\s)((?:\d+h)?(?:\d+m)?)\s*$/i,
  repeat: new RegExp(String.raw`\s(${REPEAT_CLAUSE})\s*$`, "i"),
  until: new RegExp(String.raw`(?:^|\s)until\s+${DATE}\s*$`, "i"),
  skip: new RegExp(String.raw`(?:^|\s)skip\s+(${DATE}(?:\s*,\s*${DATE})*)\s*$`, "i"),
  after: new RegExp(String.raw`(?:^|\s)(\d+)\s*(m|min|h|d|w)\s+after(?:\s+at\s+(${TIME}))?\s*$`, "i"),
  project: /(?:^|\s)\+(\p{L}[\p{L}\p{N}_-]*)\s*$/u,
  scheduled: new RegExp(
    String.raw`(?:^|\s)${DATE}(?:\.\.${DATE}|\s+(${TIME})(?:\s*[-–]\s*(${TIME}))?)?\s*$`,
  ),
};

const PROJECT_ANYWHERE = /(^|\s)\+(\p{L}[\p{L}\p{N}_-]*)/gu;
const TAG_ANYWHERE = new RegExp(String.raw`(^|\s)#(${TAG_BODY})`, "gu");
const DEADLINE_INNER = new RegExp(String.raw`^\s*${DATE}(?:\s+(${TIME}))?\s*$`);

/** Kinds that may appear only once in the trailing metadata. */
const SINGLE: TokenKind[] = ["destination", "completion", "priority", "deadline", "duration", "after", "scheduled", "until", "skip", "remind"];

const GAP_UNIT: Record<string, number> = { m: 1, min: 1, h: 60, d: 1440, w: 10080 };

/** `until` and `skip` count only on a repeating task: an "every …" clause must come before them. */
const REPEAT_BEFORE = new RegExp(String.raw`(?:^|\s)${REPEAT_CLAUSE}(?:\s|$)`, "i");
const DATE_ANY = /\[\[(\d{4}-\d{2}-\d{2})\]\]|(\d{4}-\d{2}-\d{2})/g;

export function isTaskLine(line: string): boolean {
  return TASK_LINE.test(line);
}

function indentWidth(indent: string): number {
  let w = 0;
  for (const ch of indent) w += ch === "\t" ? 4 : 1;
  return w;
}

/** Offset of the first non-space character of a regex match. */
function tokenStart(match: RegExpExecArray): number {
  return match.index + match[0].search(/\S/);
}

/**
 * Parses one Markdown line. Returns undefined if it is not a task.
 * Never throws; text that isn't recognised metadata stays in the title.
 */
export function parseTaskLine(line: string): ParsedTask | undefined {
  const m = TASK_LINE.exec(line);
  if (!m) return undefined;
  const quote = m[1] ?? "";
  const indent = m[2];
  const bullet = m[3];
  const statusChar = m[4];
  const body = m[5];
  const bodyStart = line.length - body.length;
  const statusIndex = line.lastIndexOf("[", bodyStart) + 1;

  const task: ParsedTask = {
    line,
    quote,
    indent,
    indentWidth: indentWidth(indent),
    bullet,
    statusChar,
    statusIndex,
    status: statusFromChar(statusChar),
    title: "",
    titleFrom: bodyStart,
    titleTo: bodyStart,
    projects: [],
    tags: [],
    allTags: [],
    tokens: [],
  };

  let rest = body.replace(/\s+$/, "");
  const tokens: Token[] = [];
  const seen = new Set<TokenKind>();
  const trailingProjects: ProjectMention[] = [];
  const repeats: string[] = [];

  const take = (kind: TokenKind, match: RegExpExecArray) => {
    const start = tokenStart(match);
    const text = rest.slice(start).trimEnd();
    tokens.unshift({ kind, from: bodyStart + start, to: bodyStart + start + text.length, text });
    rest = rest.slice(0, match.index).replace(/\s+$/, "");
    if (SINGLE.includes(kind)) seen.add(kind);
  };

  // A block id can only be the very last thing on the line.
  const blockMatch = RX.blockId.exec(rest);
  if (blockMatch) {
    task.blockId = blockMatch[1];
    take("blockId", blockMatch);
  }

  // A note: everything after "note:" to the end of the line, once there's a title before it.
  const noteMatch = /(^|\s)note:(?:\s|$)/i.exec(rest);
  if (noteMatch && rest.slice(0, noteMatch.index).trim()) {
    const at = noteMatch.index + noteMatch[1].length;
    const text = rest.slice(at).trimEnd();
    tokens.unshift({ kind: "note", from: bodyStart + at, to: bodyStart + at + text.length, text });
    task.note = text.replace(/^note:\s*/i, "");
    rest = rest.slice(0, noteMatch.index).replace(/\s+$/, "");
  }

  for (;;) {
    let match: RegExpExecArray | null;

    if ((match = RX.tag.exec(rest))) {
      task.tags.unshift(match[1]);
      take("tag", match);
      continue;
    }
    if (!seen.has("destination") && (match = RX.destination.exec(rest))) {
      task.destination = match[1];
      take("destination", match);
      continue;
    }
    if (!seen.has("completion") && (match = RX.completion.exec(rest))) {
      const linkedDate = match[1] ?? match[3];
      const date = match[1] ?? match[2] ?? match[3] ?? match[4];
      if (date && isValidDate(date)) {
        const completion: Completion = {
          date,
          style: match[0].includes("✅") ? "emoji" : "check",
        };
        if (linkedDate) completion.linked = true;
        task.completion = completion;
        take("completion", match);
        continue;
      }
    }
    if (!seen.has("priority") && (match = RX.priority.exec(rest))) {
      task.priority = Number(match[1]) as 1 | 2 | 3;
      take("priority", match);
      continue;
    }
    if (!seen.has("remind") && (match = REMIND_CLAUSE_RX.exec(rest)) && rest.slice(0, match.index).trim()) {
      const list = parseReminderList(match[1]);
      if (list) {
        task.reminders = list;
        take("remind", match);
        continue;
      }
    }
    if (!seen.has("deadline") && (match = RX.deadline.exec(rest))) {
      const inner = DEADLINE_INNER.exec(match[1]);
      const date = inner && (inner[1] ?? inner[2]);
      if (inner && date && isValidDate(date)) {
        const deadline: Deadline = { date };
        if (inner[1]) deadline.linked = true;
        if (inner[3]) deadline.time = normaliseTime(inner[3]);
        task.deadline = deadline;
        take("deadline", match);
        continue;
      }
    }
    // A step's gap (0.8.11): only on a numbered line, with a title before it.
    if (!seen.has("after") && /^\d/.test(bullet) && (match = RX.after.exec(rest)) && rest.slice(0, match.index).trim()) {
      const n = Number(match[1]);
      if (n > 0) {
        task.after = { minutes: n * GAP_UNIT[match[2].toLowerCase()] };
        if (match[3]) task.after.at = normaliseTime(match[3]);
        take("after", match);
        continue;
      }
    }
    if (!seen.has("duration") && (match = RX.duration.exec(rest)) && match[1]) {
      const minutes = parseDuration(match[1]);
      if (minutes) {
        task.durationMinutes = minutes;
        take("duration", match);
        continue;
      }
    }
    if (!seen.has("until") && (match = RX.until.exec(rest)) && REPEAT_BEFORE.test(rest.slice(0, match.index))) {
      const date = match[1] ?? match[2];
      if (isValidDate(date)) {
        task.until = date;
        take("until", match);
        continue;
      }
    }
    if (!seen.has("skip") && (match = RX.skip.exec(rest)) && REPEAT_BEFORE.test(rest.slice(0, match.index))) {
      const dates = [...match[1].matchAll(DATE_ANY)].map((d) => d[1] ?? d[2]);
      if (dates.every(isValidDate)) {
        task.skip = [...new Set(dates)].sort();
        take("skip", match);
        continue;
      }
    }
    if ((match = RX.repeat.exec(rest))) {
      repeats.unshift(match[1].toLowerCase().replace(/\s+/g, " "));
      take("repeat", match);
      continue;
    }
    if ((match = RX.project.exec(rest))) {
      const start = tokenStart(match);
      trailingProjects.unshift({
        name: match[1],
        from: bodyStart + start,
        to: bodyStart + start + 1 + match[1].length,
        trailing: true,
      });
      take("project", match);
      continue;
    }
    if (!seen.has("scheduled") && (match = RX.scheduled.exec(rest))) {
      const schedule = scheduleFromMatch(match);
      if (schedule) {
        task.scheduled = schedule;
        take("scheduled", match);
        continue;
      }
    }
    break;
  }

  if (repeats.length) task.repeat = repeats.join(" ");
  task.tokens = tokens;
  task.title = rest;
  task.titleTo = bodyStart + rest.length;

  // Mid-title +mentions, then the trailing ones.
  const inline: ProjectMention[] = [];
  PROJECT_ANYWHERE.lastIndex = 0;
  let pm: RegExpExecArray | null;
  while ((pm = PROJECT_ANYWHERE.exec(rest))) {
    const from = bodyStart + pm.index + pm[1].length;
    inline.push({ name: pm[2], from, to: from + 1 + pm[2].length, trailing: false });
  }
  task.projects = [...inline, ...trailingProjects];

  TAG_ANYWHERE.lastIndex = 0;
  let tm: RegExpExecArray | null;
  const allTags = new Set<string>();
  while ((tm = TAG_ANYWHERE.exec(body))) allTags.add(tm[2]);
  task.allTags = [...allTags];

  return task;
}

function scheduleFromMatch(match: RegExpExecArray): Schedule | undefined {
  // Groups: 1 linked date, 2 plain date, 3 linked end date, 4 plain end date, 5 start, 6 end.
  const date = match[1] ?? match[2];
  if (!date || !isValidDate(date)) return undefined;
  const schedule: Schedule = { date };
  if (match[1]) schedule.linked = true;
  const endDate = match[3] ?? match[4];
  if (endDate) {
    if (!isValidDate(endDate) || endDate < date) return undefined;
    schedule.endDate = endDate;
  }
  if (match[5]) {
    if (!isValidTime(match[5])) return undefined;
    schedule.start = normaliseTime(match[5]);
    if (match[6]) {
      if (!isValidTime(match[6])) return undefined;
      schedule.end = normaliseTime(match[6]);
    }
  }
  return schedule;
}

/** Validates a recurrence string, one or more "every …" clauses. */
export function isValidRepeat(s: string): boolean {
  const clause = new RegExp(`^${REPEAT_CLAUSE}$`, "i");
  const parts = s.trim().split(/\s+(?=every\s)/i);
  return parts.length > 0 && parts.every((p) => clause.test(p.trim()));
}
