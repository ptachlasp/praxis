import { displayName } from "../model/build";
import { isHeldUp } from "../model/sequence";
import { findStatus, statusName } from "../model/statuses";
import { IndexedTask, Model } from "../model/types";
import { addDays, addMonths, humanDate, isValidDate, isValidTime, normaliseTime } from "../task/datetime";
import { isClosed, STATUS_LABEL, TaskStatus } from "../task/types";
import { DateRange, describeRange, parseDateExpression } from "./dates";

export interface QueryContext {
  today: string;
  model: Model;
  /** The note the query sits in, for {{query.file.*}} placeholders. */
  queryPath?: string;
}

interface Filter {
  explain: string;
  test: (t: IndexedTask) => boolean;
}

interface Sorter {
  explain: string;
  compare: (a: IndexedTask, b: IndexedTask) => number;
}

interface GroupLabel {
  /** Sorts the groups. */
  key: string;
  label: string;
}

interface Grouper {
  explain: string;
  reverse: boolean;
  labels: (t: IndexedTask) => GroupLabel[];
}

export interface QueryError {
  line: string;
  message: string;
  /** A filter that couldn't be read: until it's fixed the query shows no tasks (0.8.20). */
  filter?: boolean;
}

export interface Query {
  filters: Filter[];
  sorters: Sorter[];
  groupers: Grouper[];
  limit?: number;
  groupLimit?: number;
  hidden: Set<string>;
  shortMode: boolean;
  explain: boolean;
  errors: QueryError[];
}

export interface QueryGroup {
  headings: string[];
  tasks: IndexedTask[];
}

export interface QueryResult {
  groups: QueryGroup[];
  /** Tasks matching the filters, before any limit. */
  matched: number;
  shown: number;
}

/** Fields that `hide` / `show` accept. */
export const LAYOUT_FIELDS = [
  "scheduled date", "due date", "done date", "priority", "recurrence rule", "tags", "backlink",
  "project", "task count", "time", "postpone button", "copy button", "steps", "reminder",
];

/** Fields the Tasks plugin can hide and Praxis never shows: accepted, so its queries carry over, but not suggested. */
const TASKS_ONLY_FIELDS = [
  "start date", "edit button", "tree", "urgency", "id", "depends on", "created date", "cancelled date", "on completion",
];

class QueryParseError extends Error {}

// ───────────────────────── helpers ─────────────────────────

type DateField = "due" | "scheduled" | "start" | "happens" | "done";

/** Every date range a task has for a field. A task can have several (happens). */
function taskRanges(t: IndexedTask, field: DateField): DateRange[] {
  const scheduled = t.scheduled ? [{ start: t.scheduled.date, end: t.scheduled.endDate ?? t.scheduled.date }] : [];
  const due = t.deadline ? [{ start: t.deadline.date, end: t.deadline.date }] : [];
  switch (field) {
    case "due":
      return due;
    case "scheduled":
    case "start":
      return scheduled;
    case "happens":
      return [...scheduled, ...due];
    case "done":
      return t.completion ? [{ start: t.completion.date, end: t.completion.date }] : [];
  }
}

/** Earliest date for sorting and grouping. */
function firstDate(t: IndexedTask, field: DateField): string | undefined {
  return taskRanges(t, field).map((r) => r.start).sort()[0];
}

type Relation = "on" | "before" | "after" | "on or before" | "on or after";

function relates(task: DateRange, query: DateRange, rel: Relation): boolean {
  switch (rel) {
    case "on":
      return task.start <= query.end && task.end >= query.start;
    case "before":
      return task.end < query.start;
    case "after":
      return task.start > query.end;
    case "on or before":
      return task.start <= query.end;
    case "on or after":
      return task.end >= query.start;
  }
}

const STATUS_WORDS: Record<string, TaskStatus> = {
  "todo": "todo", "to do": "todo", "not started": "todo",
  "in progress": "doing", "doing": "doing", "started": "doing",
  "waiting": "waiting", "on hold": "waiting", "blocked": "waiting",
  "done": "done", "complete": "done", "completed": "done",
  "cancelled": "cancelled", "canceled": "cancelled",
};
const STATUS_TYPES: Record<string, TaskStatus> = {
  TODO: "todo", IN_PROGRESS: "doing", ON_HOLD: "waiting", WAITING: "waiting", DONE: "done", CANCELLED: "cancelled",
};
const STATUS_TYPE_NAME: Record<TaskStatus, string> = {
  todo: "TODO", doing: "IN_PROGRESS", waiting: "ON_HOLD", done: "DONE", cancelled: "CANCELLED",
};

/** Tasks priority scale: highest 0 … lowest 5; ITM p1 = high, p2 = medium, p3 = low, none = normal. */
const PRIORITY_RANK: Record<string, number> = { highest: 0, high: 1, medium: 2, none: 3, normal: 3, low: 4, lowest: 5 };
const PRIORITY_NAME = ["Highest", "High", "Medium", "Normal", "Low", "Lowest"];
/** The priority (1–3) a "group by priority" heading stands for; none for "Normal priority" or other headings. */
export function priorityOfHeading(label: string): 1 | 2 | 3 | undefined {
  return label === "High priority" ? 1 : label === "Medium priority" ? 2 : label === "Low priority" ? 3 : undefined;
}

export const rankOf = (t: IndexedTask): number => (t.priority === 1 ? 1 : t.priority === 2 ? 2 : t.priority === 3 ? 4 : 3);

function textMatcher(op: string, value: string): (s: string) => boolean {
  if (op.includes("regex")) {
    const m = /^\/(.*)\/([gimsuy]*)$/.exec(value.trim());
    if (!m) throw new QueryParseError("A regex must be written between slashes, e.g. /^Draft/i");
    let rx: RegExp;
    try {
      rx = new RegExp(m[1], m[2].replace("g", ""));
    } catch (e) {
      throw new QueryParseError(`Can't read that regex: ${(e as Error).message}`);
    }
    const negate = /does not|not match/.test(op);
    return (s) => rx.test(s) !== negate;
  }
  const needle = value.trim().toLowerCase();
  const negate = /not/.test(op);
  return (s) => s.toLowerCase().includes(needle) !== negate;
}

const TEXT_OP = String.raw`(includes|does not include|regex matches|regex does not match|does not regex match)`;

function folderOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "/" : path.slice(0, i + 1);
}

function rootOf(path: string): string {
  const i = path.indexOf("/");
  return i < 0 ? "/" : path.slice(0, i + 1);
}

// ───────────────────────── filters ─────────────────────────

function projectMatches(ctx: QueryContext, path: string, ref: string): boolean {
  const p = ctx.model.projects.get(path);
  if (!p) return false;
  const want = ref.trim().replace(/^\+/, "").replace(/^\[\[|\]\]$/g, "").toLowerCase();
  return (
    p.shorts.some((s) => s.toLowerCase() === want) ||
    p.name.toLowerCase() === want ||
    p.title?.toLowerCase() === want ||
    p.path.toLowerCase() === want
  );
}

function projectText(ctx: QueryContext, path: string): string {
  const p = ctx.model.projects.get(path);
  return p ? `${p.short ?? ""} ${p.title ?? ""} ${p.name}` : "";
}

function parseFilterLine(line: string, ctx: QueryContext): Filter {
  const s = line.trim();
  const lower = s.toLowerCase();
  let m: RegExpExecArray | null;

  if (lower === "done") return { explain: "done", test: (t) => isClosed(t.status) };
  if (lower === "not done") return { explain: "not done", test: (t) => !isClosed(t.status) };

  // Overdue (0.8.20): what the Overdue list shows. Steps still waiting aren't late.
  if ((m = /^(?:is )?(not )?overdue$/.exec(lower))) {
    const want = !m[1];
    const late = (t: IndexedTask) =>
      !isClosed(t.status) && t.step?.state !== "waiting" &&
      (["scheduled", "due"] as const).some((f) => taskRanges(t, f).some((r) => r.end < ctx.today));
    return { explain: want ? "overdue (open, with a date or deadline before today)" : "not overdue", test: (t) => late(t) === want };
  }

  // Dates.
  if ((m = /^(no|has) (due|scheduled|start|happens|done) date$/.exec(lower))) {
    const has = m[1] === "has";
    const field = m[2] as DateField;
    return { explain: lower, test: (t) => (taskRanges(t, field).length > 0) === has };
  }
  if ((m = /^(due|scheduled|start|starts|happens|done) date is invalid$/.exec(lower))) {
    return { explain: `${lower} (dates are always valid in Praxis, so this matches nothing)`, test: () => false };
  }
  // "happening today" reads as "happens today" (0.8.7).
  if ((m = /^(due|scheduled|starts?|happens|happening|done)(?: (on or before|on or after|in or before|in or after|before|after|on|in))? (.+)$/.exec(lower))) {
    const field = (m[1] === "starts" ? "start" : m[1] === "happening" ? "happens" : m[1]) as DateField;
    const rel = (m[2] ?? "on").replace(/^in$/, "on").replace(/^in or/, "on or") as Relation;
    // "due in 2 weeks" is one day, two weeks from today; "due in 2026" is any time in it (0.8.21).
    const range = (m[2] === "in" ? dateValue(`in ${m[3]}`, ctx) : undefined) ?? dateValue(m[3], ctx);
    if (!range) throw new QueryParseError(`Can't read the date "${m[3]}"`);
    return {
      explain: `${m[1]} ${rel} ${describeRange(range)}`,
      test: (t) => taskRanges(t, field).some((r) => relates(r, range, rel)),
    };
  }

  // Status.
  if ((m = /^status\.type (is not|is) ([a-z_]+)$/i.exec(s))) {
    const st = STATUS_TYPES[m[2].toUpperCase()];
    if (!st && m[2].toUpperCase() !== "NON_TASK") throw new QueryParseError(`Unknown status type "${m[2]}"`);
    const is = m[1].toLowerCase() === "is";
    return { explain: s, test: (t) => (t.status === st) === is };
  }
  if ((m = /^status\.name (includes|does not include) (.+)$/i.exec(s))) {
    const match = textMatcher(m[1].toLowerCase(), m[2]);
    return { explain: s, test: (t) => match(STATUS_LABEL[t.status]) };
  }
  if ((m = /^status (is not|is) (.+)$/.exec(lower))) {
    const st = STATUS_WORDS[m[2].trim()];
    if (!st) throw new QueryParseError(`Unknown status "${m[2]}". Use to do, in progress, waiting, done or cancelled`);
    const is = m[1] === "is";
    return { explain: `status ${m[1]} ${STATUS_LABEL[st]}`, test: (t) => (t.status === st) === is };
  }

  // Priority.
  if ((m = /^priority is (?:(above|below|not) )?(highest|high|medium|none|normal|low|lowest)$/.exec(lower))) {
    const target = PRIORITY_RANK[m[2]];
    const op = m[1];
    return {
      explain: lower,
      test: (t) => {
        const r = rankOf(t);
        return op === "above" ? r < target : op === "below" ? r > target : op === "not" ? r !== target : r === target;
      },
    };
  }

  // Recurrence and structure.
  if (lower === "is recurring") return { explain: lower, test: (t) => !!t.repeat };
  if (lower === "is not recurring") return { explain: lower, test: (t) => !t.repeat };
  // Reminders (0.8.11).
  if (lower === "has reminder" || lower === "has reminders") return { explain: "has a reminder", test: (t) => !!t.reminders?.length };
  if (lower === "no reminder" || lower === "no reminders") return { explain: "has no reminder", test: (t) => !t.reminders?.length };
  // Sequences (0.8.11).
  if (lower === "is held up") return { explain: "is held up (a dated step waiting on an earlier one)", test: (t) => isHeldUp(t, ctx.today) };
  if (lower === "is not held up") return { explain: lower, test: (t) => !isHeldUp(t, ctx.today) };
  if (lower === "is waiting") return { explain: "is waiting (a step after an open one)", test: (t) => t.step?.state === "waiting" };
  if (lower === "is not waiting") return { explain: lower, test: (t) => t.step?.state !== "waiting" };
  if (lower === "is step") return { explain: "is a step of a sequence", test: (t) => !!t.step };
  if (lower === "is not step") return { explain: "is not a step of a sequence", test: (t) => !t.step };
  if (lower === "is not sequence") return { explain: "has no steps in order", test: (t) => !t.sequence };
  if (lower === "is sequence") return { explain: "has steps in order", test: (t) => !!t.sequence };
  if (lower === "exclude sub-items") return { explain: lower, test: (t) => t.depth === 0 };
  if ((m = /^recurrence (includes|does not include) (.+)$/.exec(lower))) {
    const match = textMatcher(m[1], m[2]);
    return { explain: lower, test: (t) => match(t.repeat ?? "") };
  }

  // Text fields.
  const textField = (name: string, get: (t: IndexedTask) => string): Filter | undefined => {
    const rx = new RegExp(`^${name} ${TEXT_OP} (.+)$`, "i");
    const mm = rx.exec(s);
    if (!mm) return undefined;
    const match = textMatcher(mm[1].toLowerCase(), mm[2]);
    return { explain: s, test: (t) => match(get(t)) };
  };
  const text =
    textField("description", (t) => t.title) ??
    textField("path", (t) => t.path) ??
    textField("filename", (t) => t.path.split("/").pop() ?? "") ??
    textField("folder", (t) => folderOf(t.path)) ??
    textField("root", (t) => rootOf(t.path)) ??
    textField("heading", (t) => t.heading ?? "");
  if (text) return text;

  // Tags.
  if (lower === "has tags") return { explain: lower, test: (t) => t.allTags.length > 0 };
  if (lower === "no tags") return { explain: lower, test: (t) => t.allTags.length === 0 };
  if ((m = /^(note )?tags? (include|includes|do not include|does not include|regex matches|regex does not match) (.+)$/i.exec(s))) {
    const op = m[2].toLowerCase();
    const negate = /not/.test(op);
    const positive = textMatcher(op.startsWith("regex") ? "regex matches" : "includes", m[3]);
    const isNote = !!m[1];
    return {
      explain: s,
      test: (t) => {
        const tags = isNote ? t.noteTags : t.allTags.map((x) => `#${x}`);
        const any = tags.some((tag) => positive(tag));
        return negate ? !any : any;
      },
    };
  }

  // Projects.
  if (lower === "has project") return { explain: lower, test: (t) => t.projectPaths.length > 0 };
  if (lower === "no project") return { explain: lower, test: (t) => t.projectPaths.length === 0 };
  if ((m = /^project group (is not|is) (.+)$/i.exec(s))) {
    const want = m[2].trim().toLowerCase();
    const is = m[1].toLowerCase() === "is";
    return {
      explain: s,
      test: (t) => t.projectPaths.some((p) => (ctx.model.projects.get(p)?.group ?? "").toLowerCase() === want) === is,
    };
  }
  if ((m = /^project (is not|is) (.+)$/i.exec(s)) && !/^project (status|group)\b/i.test(s)) {
    const ref = m[2];
    const known = [...ctx.model.projects.keys()].some((p) => projectMatches(ctx, p, ref));
    if (!known) throw new QueryParseError(`No project is called "${ref}". Use its short name or note name`);
    const is = m[1].toLowerCase() === "is";
    return {
      explain: s,
      test: (t) => t.projectPaths.some((p) => projectMatches(ctx, p, ref)) === is,
    };
  }
  if ((m = /^project (includes|does not include) (.+)$/i.exec(s))) {
    const negate = /not/.test(m[1]);
    const match = textMatcher("includes", m[2]);
    return {
      explain: s,
      test: (t) => t.projectPaths.some((p) => match(projectText(ctx, p))) !== negate,
    };
  }
  if ((m = /^project status (is not|is) (.+)$/i.exec(s))) {
    const def = findStatus(ctx.model.statuses, m[2]);
    if (!def) throw new QueryParseError(`No project status is called "${m[2].trim()}" (they are: ${ctx.model.statuses.map((x) => x.name).join(", ")})`);
    const st = def.id;
    const is = m[1].toLowerCase() === "is";
    return {
      explain: `project status ${m[1].toLowerCase()} ${def.name}`,
      test: (t) => {
        const any = t.projectPaths.some((p) => ctx.model.projects.get(p)?.status === st);
        return is ? any : !any;
      },
    };
  }

  // Times.
  if (lower === "has time") return { explain: lower, test: (t) => !!t.scheduled?.start };
  if (lower === "no time") return { explain: lower, test: (t) => !t.scheduled?.start };
  if ((m = /^time (before|after|on or before|on or after|is) (\d{1,2}:\d{2})$/.exec(lower))) {
    if (!isValidTime(m[2])) throw new QueryParseError(`Can't read the time "${m[2]}"`);
    const at = normaliseTime(m[2]);
    const op = m[1];
    return {
      explain: `time ${op} ${at}`,
      test: (t) => {
        const st = t.scheduled?.start;
        if (!st) return false;
        if (op === "before") return st < at;
        if (op === "after") return st > at;
        if (op === "on or before") return st <= at;
        if (op === "on or after") return st >= at;
        return st === at;
      },
    };
  }
  if (lower === "spans multiple days") return { explain: lower, test: (t) => !!t.scheduled?.endDate };

  throw new QueryParseError("Praxis doesn't understand this line");
}

/**
 * A date in a query: anything parseDateExpression reads, plus "title date" (the date in the
 * name of the note holding the query, found anywhere in it, e.g. "2026-10-27 - weekly meeting"),
 * optionally moved: "title date +1", "title date - 2 weeks".
 */
function dateValue(text: string, ctx: QueryContext): DateRange | undefined {
  const t = text.trim().toLowerCase();
  const m = /^(?:title|note|file(?:name)?) date(?:\s*([+-])\s*(\d+)\s*(d|days?|w|weeks?|m|months?)?)?$/.exec(t);
  if (m) {
    if (!ctx.queryPath) throw new QueryParseError(`"title date" only works in a query inside a note (it uses the note's name)`);
    const name = (ctx.queryPath.split("/").pop() ?? "").replace(/\.md$/, "");
    const found = /(\d{4}-\d{2}-\d{2})/.exec(name);
    if (!found || !isValidDate(found[1])) throw new QueryParseError(`This note's name has no date in it (like 2026-10-27), so "title date" can't be used`);
    let date = found[1];
    if (m[1]) {
      const n = Number(m[2]) * (m[1] === "-" ? -1 : 1);
      const unit = (m[3] ?? "d")[0];
      date = unit === "w" ? addDays(date, 7 * n) : unit === "m" ? addMonths(date, n) : addDays(date, n);
    }
    return { start: date, end: date };
  }
  const range = parseDateExpression(text, ctx.today);
  if (range) return range;
  // A date at the start of longer text, e.g. a note name put in by {{query.file.filenameWithoutExtension}}.
  const lead = /^(\d{4}-\d{2}-\d{2})(?![\d.])/.exec(text.trim());
  return lead && isValidDate(lead[1]) ? { start: lead[1], end: lead[1] } : undefined;
}

// ───────────────────── boolean combinations ─────────────────────

const CLOSERS: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

type BoolToken = { kind: "operand"; text: string } | { kind: "op"; op: "AND" | "OR" | "XOR" | "NOT" };

function tokeniseBoolean(s: string): BoolToken[] {
  const out: BoolToken[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
    } else if (ch in CLOSERS) {
      // ( ), [ ] and { } group a part, as in the Tasks plugin.
      const close = CLOSERS[ch];
      let depth = 0;
      let j = i;
      for (; j < s.length; j++) {
        if (s[j] === ch) depth++;
        else if (s[j] === close && --depth === 0) break;
      }
      if (depth !== 0) throw new QueryParseError("A bracket is not closed");
      out.push({ kind: "operand", text: s.slice(i + 1, j) });
      i = j + 1;
    } else if (ch === '"') {
      const j = s.indexOf('"', i + 1);
      if (j < 0) throw new QueryParseError("A quote is not closed");
      out.push({ kind: "operand", text: s.slice(i + 1, j) });
      i = j + 1;
    } else {
      const word = /^[A-Za-z]+/.exec(s.slice(i))?.[0] ?? ch;
      if (!["AND", "OR", "XOR", "NOT"].includes(word)) {
        throw new QueryParseError(`Expected AND, OR, XOR or NOT, found "${word}". Put each part in brackets`);
      }
      out.push({ kind: "op", op: word as "AND" | "OR" | "XOR" | "NOT" });
      i += word.length;
    }
  }
  return out;
}

function parseBoolean(s: string, ctx: QueryContext): Filter {
  const tokens = tokeniseBoolean(s);
  let pos = 0;
  const peek = () => tokens[pos];

  const operand = (): Filter => {
    const tok = tokens[pos++];
    if (!tok) throw new QueryParseError("The expression ends too early");
    if (tok.kind === "op") {
      if (tok.op !== "NOT") throw new QueryParseError(`Unexpected ${tok.op}`);
      const inner = operand();
      return { explain: `NOT (${inner.explain})`, test: (t) => !inner.test(t) };
    }
    const text = tok.text.trim();
    return isBooleanLine(text) ? parseBoolean(text, ctx) : parseFilterLine(text, ctx);
  };
  const level = (ops: string[], next: () => Filter): (() => Filter) => () => {
    let left = next();
    while (peek()?.kind === "op" && ops.includes((peek() as { op: string }).op)) {
      const op = (tokens[pos++] as { op: string }).op;
      let negate = false;
      if (peek()?.kind === "op" && (peek() as { op: string }).op === "NOT") {
        pos++;
        negate = true;
      }
      const rightRaw = next();
      const right = negate ? { explain: `NOT (${rightRaw.explain})`, test: (t: IndexedTask) => !rightRaw.test(t) } : rightRaw;
      const l = left;
      left = {
        explain: `(${l.explain}) ${op} (${right.explain})`,
        test:
          op === "AND"
            ? (t) => l.test(t) && right.test(t)
            : op === "OR"
              ? (t) => l.test(t) || right.test(t)
              : (t) => l.test(t) !== right.test(t),
      };
    }
    return left;
  };
  const and = level(["AND"], operand);
  const xor = level(["XOR"], and);
  const or = level(["OR"], xor);
  const result = or();
  if (pos < tokens.length) throw new QueryParseError("Unexpected text after the expression");
  return result;
}

function isBooleanLine(s: string): boolean {
  return /^([([{"]|NOT\s*[([{"])/.test(s.trim());
}

const BARE_OPERATOR = /\s+(AND|OR|XOR)\s+(NOT\s+)?/;

/**
 * "happens today OR happens tomorrow": parts joined by AND, OR or XOR (in capitals) without
 * brackets. Only used when every part reads as a filter on its own, so a text search such as
 * "description includes cats OR dogs" still means what it says.
 */
function parseBareBoolean(s: string, ctx: QueryContext): Filter | undefined {
  if (!BARE_OPERATOR.test(s)) return undefined;
  const parts = s.split(/\s+(AND|OR|XOR)\s+/);
  const rebuilt: string[] = [];
  let previous = "";
  for (let i = 0; i < parts.length; i++) {
    if (i % 2) {
      rebuilt.push(parts[i]);
      continue;
    }
    let part = parts[i].trim();
    let not = "";
    const m = /^NOT\s+(.+)$/.exec(part);
    if (m) {
      not = "NOT ";
      part = m[1];
    }
    if (!readable(part, ctx)) {
      // "happens today OR tomorrow": borrow the start of the instruction before ("happens").
      const words = previous.split(/\s+/);
      let borrowed: string | undefined;
      for (let k = words.length - 1; k >= 1 && !borrowed; k--) {
        const candidate = `${words.slice(0, k).join(" ")} ${part}`;
        if (readable(candidate, ctx)) borrowed = candidate;
      }
      if (!borrowed) return undefined;
      part = borrowed;
    }
    previous = part;
    rebuilt.push(`${not}(${part})`);
  }
  return parseBoolean(rebuilt.join(" "), ctx);
}

function readable(line: string, ctx: QueryContext): boolean {
  try {
    parseFilterLine(line, ctx);
    return true;
  } catch {
    return false;
  }
}

/** A line that couldn't be read matches nothing, so a typo never looks like a full result. */
const NOTHING: Filter = { explain: "Nothing, because a line couldn't be read", test: () => false };

// ───────────────────────── sorting and grouping ─────────────────────────

const cmp = (a: string | number | undefined, b: string | number | undefined): number => {
  if (a === b) return 0;
  if (a === undefined) return 1;
  if (b === undefined) return -1;
  return a < b ? -1 : 1;
};

function sorterFor(field: string, ctx: QueryContext): ((a: IndexedTask, b: IndexedTask) => number) | undefined {
  const projectLabel = (t: IndexedTask) => {
    const p = t.projectPaths[0] ? ctx.model.projects.get(t.projectPaths[0]) : undefined;
    return p ? displayName(p).toLowerCase() : undefined;
  };
  switch (field) {
    case "status":
      return (a, b) => Number(isClosed(a.status)) - Number(isClosed(b.status));
    case "status.name":
      return (a, b) => cmp(STATUS_LABEL[a.status], STATUS_LABEL[b.status]);
    case "description":
      return (a, b) => cmp(a.title.toLowerCase(), b.title.toLowerCase());
    case "path":
      return (a, b) => cmp(a.path, b.path) || a.lineNo - b.lineNo;
    case "filename":
      return (a, b) => cmp(a.basename.toLowerCase(), b.basename.toLowerCase());
    case "heading":
      return (a, b) => cmp(a.heading?.toLowerCase(), b.heading?.toLowerCase());
    case "priority":
      return (a, b) => rankOf(a) - rankOf(b);
    case "due":
    case "scheduled":
    case "start":
    case "happens":
    case "done":
      return (a, b) => cmp(firstDate(a, field), firstDate(b, field));
    case "time":
      return (a, b) => cmp(a.scheduled?.start, b.scheduled?.start);
    case "project":
      return (a, b) => cmp(projectLabel(a), projectLabel(b));
    case "project order":
      return (a, b) =>
        cmp(projectLabel(a), projectLabel(b)) || cmp(ctx.model.projectOrder.get(a.id), ctx.model.projectOrder.get(b.id));
    case "tag":
      return (a, b) => cmp(a.allTags[0]?.toLowerCase(), b.allTags[0]?.toLowerCase());
    case "urgency":
      return (a, b) => cmp(firstDate(a, "happens"), firstDate(b, "happens")) || rankOf(a) - rankOf(b);
    case "recurring":
      return (a, b) => Number(!a.repeat) - Number(!b.repeat);
  }
  return undefined;
}

function grouperFor(field: string, ctx: QueryContext): ((t: IndexedTask) => GroupLabel[]) | undefined {
  const year = Number(ctx.today.slice(0, 4));
  const dateGroup = (f: DateField, none: string) => (t: IndexedTask) => {
    const d = firstDate(t, f);
    return [d ? { key: d, label: humanDate(d, year) } : { key: "￿", label: none }];
  };
  switch (field) {
    case "filename":
      return (t) => [{ key: t.basename.toLowerCase(), label: t.basename }];
    case "path":
      return (t) => {
        const p = t.path.replace(/\.md$/, "");
        return [{ key: p.toLowerCase(), label: p }];
      };
    case "folder":
      return (t) => [{ key: folderOf(t.path).toLowerCase(), label: folderOf(t.path) }];
    case "root":
      return (t) => [{ key: rootOf(t.path).toLowerCase(), label: rootOf(t.path) }];
    case "heading":
      return (t) => [t.heading ? { key: t.heading.toLowerCase(), label: t.heading } : { key: "￿", label: "(No heading)" }];
    case "backlink":
      return (t) => {
        const label = t.heading ? `${t.basename} > ${t.heading}` : t.basename;
        return [{ key: label.toLowerCase(), label }];
      };
    case "status":
      return (t) => [isClosed(t.status) ? { key: "1", label: "Done" } : { key: "0", label: "Todo" }];
    case "status.name":
      return (t) => [{ key: STATUS_LABEL[t.status], label: STATUS_LABEL[t.status] }];
    case "status.type":
      return (t) => [{ key: STATUS_TYPE_NAME[t.status], label: STATUS_TYPE_NAME[t.status] }];
    case "priority":
      return (t) => {
        const r = rankOf(t);
        return [{ key: String(r), label: `${PRIORITY_NAME[r]} priority` }];
      };
    case "due":
      return dateGroup("due", "No deadline");
    case "scheduled":
      return dateGroup("scheduled", "No scheduled date");
    case "start":
      return dateGroup("start", "No start date");
    case "happens":
      return dateGroup("happens", "No date");
    case "done":
      return dateGroup("done", "Not done");
    case "tags":
      return (t) =>
        t.allTags.length
          ? t.allTags.map((tag) => ({ key: tag.toLowerCase(), label: `#${tag}` }))
          : [{ key: "￿", label: "(No tags)" }];
    case "recurring":
      return (t) => [t.repeat ? { key: "0", label: "Recurring" } : { key: "1", label: "Not recurring" }];
    case "recurrence":
      return (t) => [t.repeat ? { key: t.repeat, label: t.repeat } : { key: "￿", label: "None" }];
    case "project":
      return (t) =>
        t.projectPaths.length
          ? t.projectPaths.map((p) => {
              const pr = ctx.model.projects.get(p)!;
              return { key: displayName(pr).toLowerCase(), label: displayName(pr) };
            })
          : [{ key: "￿", label: "No project" }];
    case "project group":
      return (t) => {
        const names = [...new Set(t.projectPaths.map((p) => ctx.model.projects.get(p)?.group?.trim()).filter((g): g is string => !!g))];
        return names.length ? names.map((g) => ({ key: g.toLowerCase(), label: g })) : [{ key: "￿", label: "No group" }];
      };
    case "project status":
      return (t) => {
        const statuses = [...new Set(t.projectPaths.map((p) => ctx.model.projects.get(p)!.status))];
        const order = ctx.model.statuses.map((x) => x.id);
        return statuses.length
          ? statuses.map((st) => ({ key: String(order.indexOf(st)).padStart(3, "0"), label: statusName(ctx.model.statuses, st) }))
          : [{ key: "￿", label: "No project" }];
      };
  }
  return undefined;
}

// ───────────────────────── parsing ─────────────────────────

function substitutePlaceholders(line: string, ctx: QueryContext): string {
  if (!line.includes("{{")) return line;
  const path = ctx.queryPath ?? "";
  const filename = path.split("/").pop() ?? "";
  const values: Record<string, string> = {
    "query.file.path": path,
    "query.file.pathWithoutExtension": path.replace(/\.md$/, ""),
    "query.file.folder": folderOf(path),
    "query.file.root": rootOf(path),
    "query.file.filename": filename,
    "query.file.filenameWithoutExtension": filename.replace(/\.md$/, ""),
  };
  return line.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (all, key: string) => {
    if (!(key in values)) throw new QueryParseError(`Unknown placeholder ${all}`);
    if (!ctx.queryPath) throw new QueryParseError(`${all} only works in a query block inside a note`);
    return values[key];
  });
}

export function parseQuery(source: string, ctx: QueryContext): Query {
  const q: Query = {
    filters: [],
    sorters: [],
    groupers: [],
    hidden: new Set(),
    shortMode: false,
    explain: false,
    errors: [],
  };
  // A trailing backslash continues the line, as in Tasks.
  const lines = source.replace(/\\\r?\n/g, " ").split(/\r?\n/);
  for (const rawLine of lines) {
    const raw = rawLine.trim();
    if (!raw || raw.startsWith("#")) continue;
    let filterLine = false;
    try {
      const line = substitutePlaceholders(raw, ctx);
      const lower = line.toLowerCase();
      let m: RegExpExecArray | null;
      if (lower === "explain") q.explain = true;
      else if (lower === "short mode" || lower === "short") q.shortMode = true;
      else if (lower === "full mode" || lower === "full") q.shortMode = false;
      else if (lower === "ignore global query") continue;
      else if ((m = /^limit(?: to)? (\d+)(?: tasks?)?$/.exec(lower))) q.limit = Number(m[1]);
      else if ((m = /^limit groups(?: to)? (\d+)(?: tasks?)?$/.exec(lower))) q.groupLimit = Number(m[1]);
      else if (lower === "hide waiting" || lower === "show waiting") {
        // Sequences (0.8.11): steps still waiting on an earlier one.
        if (lower === "hide waiting") q.filters.push({ explain: "hide waiting steps", test: (t) => t.step?.state !== "waiting" });
      } else if ((m = /^(hide|show) (.+)$/.exec(lower))) {
        const field = m[2].trim();
        if (!LAYOUT_FIELDS.includes(field) && !TASKS_ONLY_FIELDS.includes(field)) throw new QueryParseError(`Can't ${m[1]} "${field}"`);
        if (m[1] === "hide") q.hidden.add(field);
        else q.hidden.delete(field);
      } else if ((m = /^sort by (.+?)( reverse)?$/.exec(lower))) {
        const field = m[1].trim();
        const compare = sorterFor(field, ctx);
        if (!compare) throw new QueryParseError(`Can't sort by "${field}"`);
        const reverse = !!m[2];
        q.sorters.push({ explain: line, compare: reverse ? (a, b) => -compare(a, b) : compare });
      } else if ((m = /^group by (.+?)( reverse)?$/.exec(lower))) {
        const field = m[1].trim();
        const labels = grouperFor(field, ctx);
        if (!labels) throw new QueryParseError(`Can't group by "${field}"`);
        q.groupers.push({ explain: line, reverse: !!m[2], labels });
      } else {
        filterLine = true;
        if (isBooleanLine(line)) q.filters.push(parseBoolean(line, ctx));
        else q.filters.push(parseBareBoolean(line, ctx) ?? parseFilterLine(line, ctx));
      }
    } catch (e) {
      if (e instanceof QueryParseError) {
        q.errors.push({ line: raw, message: e.message, ...(filterLine ? { filter: true } : {}) });
        if (filterLine && !q.filters.includes(NOTHING)) q.filters.push(NOTHING);
      } else throw e;
    }
  }
  return q;
}

/** Plain-language account of a query, for `explain`. */
export function explainQuery(q: Query): string[] {
  const out: string[] = [];
  if (!q.filters.length) out.push("All tasks");
  for (const f of q.filters) out.push(f.explain);
  for (const s of q.sorters) out.push(s.explain);
  for (const g of q.groupers) out.push(g.explain + (g.reverse ? "" : ""));
  if (q.limit !== undefined) out.push(`limit ${q.limit}`);
  if (q.groupLimit !== undefined) out.push(`limit groups ${q.groupLimit}`);
  return out;
}

// ───────────────────────── running ─────────────────────────

function defaultSort(ctx: QueryContext): ((a: IndexedTask, b: IndexedTask) => number)[] {
  return ["status", "happens", "time", "priority", "path"].map((f) => sorterFor(f, ctx)!);
}

export function runQuery(q: Query, tasks: IndexedTask[], ctx: QueryContext): QueryResult {
  const matched = tasks.filter((t) => q.filters.every((f) => f.test(t)));
  const comparators = [...q.sorters.map((s) => s.compare), ...defaultSort(ctx)];
  matched.sort((a, b) => {
    for (const c of comparators) {
      const r = c(a, b);
      if (r) return r;
    }
    return 0;
  });
  const limited = q.limit !== undefined ? matched.slice(0, q.limit) : matched;

  if (!q.groupers.length) {
    return { groups: [{ headings: [], tasks: limited }], matched: matched.length, shown: limited.length };
  }

  // Each task goes into every combination of its group labels (a task with two tags is in both).
  const groups = new Map<string, { keys: string[]; headings: string[]; tasks: IndexedTask[] }>();
  for (const t of limited) {
    let combos: { keys: string[]; headings: string[] }[] = [{ keys: [], headings: [] }];
    for (const g of q.groupers) {
      const labels = g.labels(t);
      combos = combos.flatMap((c) => labels.map((l) => ({ keys: [...c.keys, l.key], headings: [...c.headings, l.label] })));
    }
    for (const c of combos) {
      const id = c.keys.join("\u0000") + "\u0001" + c.headings.join("\u0000");
      const entry = groups.get(id) ?? { ...c, tasks: [] };
      entry.tasks.push(t);
      groups.set(id, entry);
    }
  }
  const sorted = [...groups.values()].sort((a, b) => {
    for (let i = 0; i < q.groupers.length; i++) {
      const r = a.keys[i] === b.keys[i] ? 0 : a.keys[i] < b.keys[i] ? -1 : 1;
      if (r) return q.groupers[i].reverse ? -r : r;
    }
    return 0;
  });
  const result = sorted.map((g) => ({
    headings: g.headings,
    tasks: q.groupLimit !== undefined ? g.tasks.slice(0, q.groupLimit) : g.tasks,
  }));
  return { groups: result, matched: matched.length, shown: limited.length };
}

/**
 * When a query finds nothing, checks whether swapping `due` (deadlines) and
 * `scheduled` (plain dates) would have found something, and says so.
 */
export function emptyResultHint(source: string, tasks: IndexedTask[], ctx: QueryContext): string | undefined {
  const lines = source.split(/\r?\n/);
  const swaps: { from: string; to: string; message: (n: number) => string }[] = [
    {
      from: "due",
      to: "scheduled",
      message: (n) =>
        `No tasks have a deadline that matches, but ${n} ${n === 1 ? "task is" : "tasks are"} scheduled then. ` +
        "Use `scheduled` for plain dates, or `happens` for either kind.",
    },
    {
      from: "scheduled",
      to: "due",
      message: (n) =>
        `No tasks are scheduled then, but ${n} ${n === 1 ? "task has a deadline" : "tasks have deadlines"} then. ` +
        "Use `due` for deadlines (dates in braces), or `happens` for either kind.",
    },
  ];
  for (const swap of swaps) {
    const rx = new RegExp(`^(\\s*)${swap.from}(?=\\s)(?!\\s+date\\s+is\\b)`, "i");
    if (!lines.some((l) => rx.test(l))) continue;
    const alt = lines.map((l) => l.replace(rx, `$1${swap.to}`)).join("\n");
    const q = parseQuery(alt, ctx);
    if (q.errors.length) continue;
    const n = runQuery(q, tasks, ctx).matched;
    if (n) return swap.message(n);
  }
  return undefined;
}
