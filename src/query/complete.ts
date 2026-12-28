import { displayName } from "../model/build";
import { Model } from "../model/types";
import { LAYOUT_FIELDS } from "./query";

/**
 * Suggestions while typing a query line: "so" → "sort by", then "sort by " → priority, due…, then
 * values that fit (your projects after "project is", your tags after "tags include", date words
 * after a date filter).
 */

export interface Completion {
  /** What the line becomes, from its start (after any indent or "(") to the cursor. */
  insert: string;
  /** The words added, for the list. */
  label: string;
  /** More can follow (so a space is added and suggestions continue). */
  more: boolean;
}

type Seg = string[] | { slot: string; optional?: boolean };

const ops = (...xs: string[]) => xs;
const DATE_OPS = ops("before", "after", "on", "on or before", "on or after", "in");
const DATES = [
  "today", "tomorrow", "yesterday", "this week", "next week", "last week", "this month", "next month", "last month",
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "next monday", "next friday",
  "this weekend", "next weekend",
  "title date",
];
const PRIORITIES = ["highest", "high", "medium", "normal", "low", "lowest", "none"];
const SORT_FIELDS = [
  "priority", "due", "scheduled", "start", "happens", "done", "time", "urgency", "description", "status", "project",
  "project order", "tag", "path", "filename", "heading", "recurring",
];
const GROUP_FIELDS = [
  "happens", "due", "scheduled", "start", "done", "priority", "status", "status.type", "project", "project status",
  "project group", "tags", "folder", "path", "filename", "root", "heading", "recurrence", "backlink",
];
const TEXT_OPS = ops("includes", "does not include", "regex matches", "regex does not match");

/** Each pattern is a run of segments; a segment is a choice of words or a slot filled from the vault. */
const PATTERNS: Seg[][] = [
  ...["not done", "done", "has project", "no project", "has tags", "no tags", "has time", "no time", "is recurring", "is not recurring",
    "exclude sub-items", "spans multiple days", "overdue", "has reminder", "no reminder", "is held up", "is not held up", "is waiting", "is not waiting",
    "is step", "is not step", "is sequence", "is not sequence", "hide waiting", "explain", "short mode", "full mode", "ignore global query"].map((w) => [[w]]),
  ...["due", "scheduled", "start", "happens", "done"].flatMap((f): Seg[][] => [
    [["has", "no"], [`${f} date`]],
  ]),
  ...["due", "scheduled", "starts", "happens", "done"].flatMap((f): Seg[][] => [
    [[f], { slot: "date" }],
    [[f], DATE_OPS, { slot: "date" }],
  ]),
  [["priority is"], ["above", "below", "not"], { slot: "priority" }],
  [["priority is"], { slot: "priority" }],
  [["tags"], ["include", "do not include"], { slot: "tag" }],
  [["project"], ["is", "is not"], { slot: "project" }],
  [["project includes", "project does not include"]],
  [["project status"], ["is", "is not"], { slot: "pstatus" }],
  [["project group"], ["is", "is not"], { slot: "group" }],
  ...["description", "path", "filename", "folder", "heading", "recurrence"].map((f): Seg[] => [[f], TEXT_OPS]),
  [["time"], ["before", "after", "on or before", "on or after", "is"]],
  [["status"], ["is", "is not"], ["to do", "in progress", "waiting", "done", "cancelled"]],
  [["status.type"], ["is", "is not"], ["todo", "in_progress", "on_hold", "done", "cancelled", "non_task"]],
  [["sort by"], { slot: "sort" }, { slot: "reverse", optional: true }],
  [["group by"], { slot: "groupf" }, { slot: "reverse", optional: true }],
  [["limit", "limit groups"]],
  [["hide", "show"], { slot: "layout" }],
];

function slotValues(slot: string, model: Model): string[] {
  switch (slot) {
    case "date":
      return DATES;
    case "priority":
      return PRIORITIES;
    case "sort":
      return SORT_FIELDS;
    case "groupf":
      return GROUP_FIELDS;
    case "reverse":
      return ["reverse"];
    case "layout":
      return LAYOUT_FIELDS;
    case "pstatus":
      return model.statuses.map((s) => s.name);
    case "group": {
      const seen = new Map<string, string>();
      for (const p of model.projects.values()) if (p.group && !seen.has(p.group.toLowerCase())) seen.set(p.group.toLowerCase(), p.group);
      return [...seen.values()].sort();
    }
    case "project": {
      const out: string[] = [];
      for (const p of model.projects.values()) out.push(p.short ?? displayName(p));
      return [...new Set(out)].sort((a, b) => a.localeCompare(b));
    }
    case "tag": {
      const tags = new Set<string>();
      for (const t of model.tasks) for (const tag of t.allTags) tags.add(`#${tag}`);
      return [...tags].sort();
    }
  }
  return [];
}

/** Every way a pattern can be spelled, as lists of segment texts. */
function expand(pattern: Seg[], model: Model): string[][] {
  let out: string[][] = [[]];
  for (const seg of pattern) {
    if (Array.isArray(seg)) out = out.flatMap((o) => seg.map((w) => [...o, w]));
    else {
      const values = slotValues(seg.slot, model);
      out = out.flatMap((o) => [...(seg.optional ? [o] : []), ...values.map((v) => [...o, v])]);
    }
  }
  return out;
}

let cache: { model: Model; phrases: string[][] } | undefined;
function phrases(model: Model): string[][] {
  if (cache?.model !== model) cache = { model, phrases: PATTERNS.flatMap((p) => expand(p, model)) };
  return cache.phrases;
}

/**
 * Suggestions for the text before the cursor on one query line. Each suggestion completes the
 * current word group ("so" → "sort by", "sort by p" → "sort by priority").
 */
export function completeQuery(typed: string, model: Model, limit = 12): Completion[] {
  const t = typed.replace(/\s+/g, " ").replace(/^ /, "").toLowerCase();
  if (!t) return [];
  const done = t.trimEnd();
  const found = new Map<string, Completion>();
  for (const segs of phrases(model)) {
    let text = "";
    for (let k = 0; k < segs.length; k++) {
      text = k ? `${text} ${segs[k]}` : segs[k];
      const lower = text.toLowerCase();
      // This word group is already typed in full: the suggestion is for what follows.
      if (lower === done || t.startsWith(`${lower} `)) continue;
      if (!lower.startsWith(t)) break;
      const more = k < segs.length - 1;
      const prev = found.get(lower);
      if (!prev) found.set(lower, { insert: text, label: text, more });
      else if (more) prev.more = true;
      break;
    }
  }
  // "… reverse" after the fields it could follow.
  const list = [...found.values()];
  return [...list.filter((c) => !c.insert.endsWith(" reverse")), ...list.filter((c) => c.insert.endsWith(" reverse"))].slice(0, limit);
}

/** Whether the text is already a whole query line (so Enter means a new line, not a suggestion). */
export function isCompleteLine(typed: string, model: Model): boolean {
  const t = typed.replace(/\s+/g, " ").trim().toLowerCase();
  return phrases(model).some((segs) => segs.join(" ").toLowerCase() === t);
}

/** The part of a line suggestions apply to: after its indent, or inside the last "(" of a boolean line. */
export function completionStart(lineBeforeCursor: string): number {
  const paren = lineBeforeCursor.lastIndexOf("(");
  const from = paren >= 0 ? paren + 1 : 0;
  const lead = /^\s*/.exec(lineBeforeCursor.slice(from))![0].length;
  return from + lead;
}

/** Whether a line is inside a ```praxis block (looking upwards for its opening fence). */
export function inPraxisBlock(getLine: (n: number) => string, line: number): boolean {
  for (let n = line - 1; n >= 0 && n >= line - 200; n--) {
    const l = getLine(n).trim();
    if (/^(```|~~~)/.test(l)) return /^(```|~~~)\s*praxis\b/i.test(l);
  }
  return false;
}

