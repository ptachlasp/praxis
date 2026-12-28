import { formatDeadline, formatSchedule } from "../task/format";
import { isValidRepeat, TASK_LINE } from "../task/parse";
import { isValidDate } from "../task/datetime";
import { Schedule } from "../task/types";

/**
 * Converting task lines written for the Tasks plugin (emoji or [field:: value] style) into
 * Praxis's own syntax. Pure functions, so every conversion can be shown before it's made.
 */

export interface LineConversion {
  before: string;
  after: string;
  /** Things kept as text (no Praxis equivalent) or adjusted, in plain words, for the review. */
  notes: string[];
}

const D = String.raw`(\d{4}-\d{2}-\d{2})`;
const VS = "\\uFE0F?"; // emoji presentation selector some editors add

/** Tasks' emoji signifiers, as regexes that capture the value. */
const EMOJI = {
  due: new RegExp(String.raw`(?:📅|📆|🗓)${VS}\s*${D}`, "u"),
  scheduled: new RegExp(String.raw`(?:⏳|⌛)${VS}\s*${D}`, "u"),
  start: new RegExp(String.raw`🛫${VS}\s*${D}`, "u"),
  done: new RegExp(String.raw`✅${VS}\s*${D}`, "u"),
  cancelled: new RegExp(String.raw`❌${VS}\s*${D}`, "u"),
  created: new RegExp(String.raw`➕${VS}\s*${D}`, "u"),
  recurrence: new RegExp(String.raw`🔁${VS}\s*([^📅📆🗓⏳⌛🛫✅❌➕🆔⛔🏁🔺⏫🔼🔽⏬#^]+)`, "u"),
};
const PRIORITY: [RegExp, 1 | 2 | 3, string][] = [
  [new RegExp(`🔺${VS}`, "u"), 1, "highest"],
  [new RegExp(`⏫${VS}`, "u"), 1, "high"],
  [new RegExp(`🔼${VS}`, "u"), 2, "medium"],
  [new RegExp(`🔽${VS}`, "u"), 3, "low"],
  [new RegExp(`⏬${VS}`, "u"), 3, "lowest"],
];
/** Signifiers Praxis has no equivalent for; left as text. */
const KEEP = [
  { rx: new RegExp(`🆔${VS}\\s*[\\w-]+`, "u"), what: "a task id (🆔)" },
  { rx: new RegExp(`⛔${VS}\\s*[\\w,-]+`, "u"), what: "a dependency (⛔)" },
  { rx: new RegExp(`🏁${VS}\\s*\\w+`, "u"), what: "an on-completion action (🏁)" },
];

/** Dataview-style fields: [due:: 2026-11-03] or (due:: 2026-11-03). */
const FIELD = /[[(]\s*(due|scheduled|start|completion|cancelled|created|repeat|priority|id|dependsOn|onCompletion)\s*::\s*([^\])]*)[\])]/gi;

/** Whether a line is a task written in Tasks' style (and so worth converting). */
export function isTasksStyle(line: string): boolean {
  const m = TASK_LINE.exec(line);
  if (!m) return false;
  const body = m[5];
  if (/(?:📅|📆|🗓|⏳|⌛|🛫|❌|🔁|🔺|⏫|🔼|🔽|⏬)/u.test(body)) return true;
  // ✅ alone is already read by Praxis; ➕ alone needs nothing.
  FIELD.lastIndex = 0;
  return FIELD.test(body);
}

/** Tasks' recurrence text in Praxis's form, or undefined if Praxis can't express it. */
export function convertRecurrence(rule: string): { repeat?: string; note?: string } {
  let r = rule.trim().replace(/\s+/g, " ");
  let note: string | undefined;
  if (/\bwhen done\b/i.test(r)) {
    r = r.replace(/\s*\bwhen done\b/i, "").trim();
    note = `"when done" dropped from the repeat (Praxis repeats from the task's date)`;
  }
  const lower = r.toLowerCase();
  if (isValidRepeat(lower)) return { repeat: lower, note };
  // "every week on Monday" / "every week on Monday, Thursday" → "every monday every thursday"
  const on = /^every (?:week|1 week) on (.+)$/.exec(lower);
  if (on) {
    const days = on[1].split(/\s*(?:,|and)\s*/).map((d) => d.trim()).filter(Boolean);
    const rule2 = days.map((d) => `every ${d}`).join(" ");
    if (isValidRepeat(rule2)) return { repeat: rule2, note };
  }
  if (lower === "every weekday") {
    return { repeat: "every monday every tuesday every wednesday every thursday every friday", note };
  }
  // "every 2 weeks" etc. are already valid; anything else stays as text.
  return { note: `repeat "${r}" kept as text: Praxis can't express it` };
}

/** Converts one Tasks-style task line. Lines that aren't tasks, or need nothing, come back unchanged. */
export function convertTasksLine(line: string): LineConversion {
  const m = TASK_LINE.exec(line);
  if (!m || !isTasksStyle(line)) return { before: line, after: line, notes: [] };
  const [, quote, indent, bullet, statusChar] = m;
  let body = m[5];
  const notes: string[] = [];
  let status = statusChar;

  const take = (rx: RegExp): string | undefined => {
    const hit = rx.exec(body);
    if (!hit) return undefined;
    body = (body.slice(0, hit.index) + " " + body.slice(hit.index + hit[0].length)).replace(/\s{2,}/g, " ");
    return hit[1];
  };

  let due = take(EMOJI.due);
  let scheduled = take(EMOJI.scheduled);
  let start = take(EMOJI.start);
  let done = take(EMOJI.done);
  let cancelled = take(EMOJI.cancelled);
  let recurrence = take(EMOJI.recurrence);
  let priority: 1 | 2 | 3 | undefined;
  for (const [rx, p] of PRIORITY) {
    if (rx.test(body)) {
      body = body.replace(rx, " ").replace(/\s{2,}/g, " ");
      priority ??= p;
    }
  }

  // Dataview-style fields.
  let createdField: string | undefined;
  const kept: string[] = [];
  body = body.replace(FIELD, (all, key: string, value: string) => {
    const k = key.toLowerCase();
    const v = value.trim();
    switch (k) {
      case "due":
        due ??= v;
        return " ";
      case "scheduled":
        scheduled ??= v;
        return " ";
      case "start":
        start ??= v;
        return " ";
      case "completion":
        done ??= v;
        return " ";
      case "cancelled":
        cancelled ??= v;
        return " ";
      case "repeat":
        recurrence ??= v;
        return " ";
      case "priority": {
        const p = /highest|high/i.test(v) ? 1 : /medium/i.test(v) ? 2 : /low/i.test(v) ? 3 : undefined;
        if (p) priority ??= p;
        return p ? " " : all;
      }
      case "created":
        createdField = all;
        return all;
      default:
        kept.push(all);
        return all;
    }
  });
  body = body.replace(/\s{2,}/g, " ");

  // ➕ created dates stay as text, written without a space ("➕2026-10-01") so the date is
  // never mistaken for a scheduled date.
  body = body.replace(new RegExp(String.raw`➕${VS}\s*${D}`, "gu"), (_all, d: string) => {
    notes.push("created date (➕) kept as text");
    return `➕${d}`;
  });
  if (createdField) notes.push("created date kept as text");
  for (const k of KEEP) if (k.rx.test(body)) notes.push(`${k.what} kept as text`);
  for (const k of kept) notes.push(`${k} kept as text`);

  const valid = (d: string | undefined, what: string) => {
    if (d && !isValidDate(d)) {
      notes.push(`${what} "${d}" isn't a valid date, so it was left out`);
      return undefined;
    }
    return d;
  };
  due = valid(due, "due date");
  scheduled = valid(scheduled, "scheduled date");
  start = valid(start, "start date");
  done = valid(done, "done date");
  cancelled = valid(cancelled, "cancelled date");

  // Start date: the start of a span ending on the scheduled date (or, without one, the due
  // date); with neither, it becomes the scheduled date.
  let schedule: Schedule | undefined;
  if (start) {
    const end = scheduled ?? due;
    if (end && end > start) {
      schedule = { date: start, endDate: end };
      notes.push(`start date (🛫) is the start of a span to the ${scheduled ? "scheduled" : "due"} date`);
    } else if (end && end === start) {
      schedule = { date: start };
    } else if (end && end < start) {
      schedule = { date: scheduled ?? start };
      notes.push(`start date (🛫 ${start}) is after the ${scheduled ? "scheduled" : "due"} date, so ${scheduled ? "the scheduled date was kept" : "it became the scheduled date"}`);
    } else {
      schedule = { date: start };
      notes.push("start date (🛫) became the scheduled date");
    }
  } else if (scheduled) {
    schedule = { date: scheduled };
  }

  let repeat: string | undefined;
  let repeatText: string | undefined;
  if (recurrence) {
    const r = convertRecurrence(recurrence);
    repeat = r.repeat;
    if (r.note) notes.push(r.note);
    if (!r.repeat) repeatText = `🔁 ${recurrence.trim()}`;
  }

  // Cancelled: the tick becomes [-]; the date is kept as the closing date.
  let completion: string | undefined;
  if (cancelled) {
    if (status !== "-") status = "-";
    completion = `✓${cancelled}`;
    notes.push("cancelled (❌) became a cancelled tick [-], with its date kept as the closing date");
  } else if (done) {
    completion = `✅ ${done}`;
    if (status === " ") status = "x";
  }

  // Rebuild: the title (and whatever stays as text), then Praxis's details in its usual order.
  const title = body.trim() + (repeatText ? ` ${repeatText}` : "");
  const parts: string[] = [];
  if (schedule) parts.push(formatSchedule(schedule));
  if (due) parts.push(formatDeadline({ date: due }));
  if (repeat) parts.push(repeat);
  if (priority) parts.push(`p${priority}`);
  if (completion) parts.push(completion);
  // A trailing block id (^abc) stays last.
  let blockId = "";
  const block = /\s\^([A-Za-z0-9-]+)$/.exec(title);
  const titleText = block ? title.slice(0, block.index) : title;
  if (block) blockId = ` ^${block[1]}`;
  const after = `${quote}${indent}${bullet} [${status}] ${titleText}${parts.length ? ` ${parts.join(" ")}` : ""}${blockId}`;
  return { before: line, after, notes: [...new Set(notes)] };
}

/** Converts a whole note's text; returns the new text and one entry per changed line. */
export function convertTasksNote(text: string): { text: string; changes: (LineConversion & { line: number })[]; queries: QueryBlockChange[] } {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const changes: (LineConversion & { line: number })[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const f = /^\s*(`{3,}|~{3,})/.exec(l);
    if (f) {
      if (!fence) fence = f[1];
      else if (l.trim().startsWith(fence)) fence = null;
      continue;
    }
    if (fence) continue;
    const c = convertTasksLine(l);
    if (c.after !== c.before) {
      lines[i] = c.after;
      changes.push({ ...c, line: i });
    }
  }
  const queries = findTasksQueryBlocks(lines);
  return { text: lines.join(eol), changes, queries };
}

export interface QueryBlockChange {
  /** Line of the opening fence. */
  line: number;
  /** The query's lines (without fences). */
  source: string[];
}

/** ```tasks blocks in a note. */
export function findTasksQueryBlocks(lines: string[]): QueryBlockChange[] {
  const out: QueryBlockChange[] = [];
  for (let i = 0; i < lines.length; i++) {
    const open = /^(\s*)(`{3,}|~{3,})\s*tasks\s*$/i.exec(lines[i]);
    if (!open) continue;
    const fence = open[2];
    let j = i + 1;
    while (j < lines.length && !lines[j].trim().startsWith(fence)) j++;
    out.push({ line: i, source: lines.slice(i + 1, j) });
    i = j;
  }
  return out;
}

/** Switches ```tasks blocks to ```praxis (the query inside is kept as written). */
export function switchQueryBlocks(text: string, blocks: QueryBlockChange[]): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  for (const b of blocks) lines[b.line] = lines[b.line].replace(/tasks\s*$/i, "praxis");
  return lines.join(eol);
}
