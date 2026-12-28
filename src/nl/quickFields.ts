/**
 * Quick add's fields set by hand (0.8.14). Each detail under the box (Project, When, Deadline,
 * Repeats, Reminder, Priority, Tags) can be typed into, cleared with ×, or added with "+ When".
 * A field set or cleared by hand is left alone by the parser from then on: its words stay in the
 * title. Pure: no `obsidian` import.
 */
import { humanDate, showTime } from "../task/datetime";
import { NewTask } from "../task/format";
import { remindLabel, parseRemindWords } from "./remindWords";
import { describeSchedule, QuickField, startRepeat } from "./suggest";
import { parseRepeatWords, parseWhen, parseWhenRepeat, scheduleOf } from "./when";

export type { QuickField } from "./suggest";

/** The order the rows are shown in. */
export const QUICK_FIELDS: QuickField[] = ["project", "when", "deadline", "repeat", "remind", "priority", "tags"];

export const QUICK_LABELS: Record<QuickField, string> = {
  project: "Project",
  when: "When",
  deadline: "Deadline",
  repeat: "Repeats",
  remind: "Reminder",
  priority: "Priority",
  tags: "Tags",
};

/** A field set by hand: the words typed in its box, or "" for cleared. */
export type QuickOverrides = Partial<Record<QuickField, string>>;

export type FieldRead = { ok: true; patch: Partial<NewTask>; label: string } | { ok: false; message: string };

const PRIORITY_WORDS: Record<string, 1 | 2 | 3> = { p1: 1, high: 1, "1": 1, p2: 2, medium: 2, med: 2, "2": 2, p3: 3, low: 3, "3": 3 };
export const PRIORITY_NAME: Record<number, string> = { 1: "High", 2: "Medium", 3: "Low" };

/** Short names typed in the Project box: "+Survey Admin", "survey, admin". */
export function readShorts(text: string): string[] | undefined {
  const names = text.split(/[\s,]+/).map((n) => n.replace(/^\+/, "")).filter(Boolean);
  return names.every((n) => /^\p{L}[\p{L}\p{N}_-]*$/u.test(n)) ? names : undefined;
}

/**
 * Reads one field's box. An empty box clears the field. `task` is the rest of the task, for a
 * reminder that counts from its dates.
 */
export function readQuickField(field: QuickField, text: string, today: string, task: NewTask = { title: "" }, linkDates = false): FieldRead {
  const value = text.trim();
  const year = Number(today.slice(0, 4));
  if (!value) return { ok: true, patch: {}, label: "" };
  switch (field) {
    case "project": {
      const names = readShorts(value);
      if (!names) return { ok: false, message: "Short names, e.g. +Survey" };
      return { ok: true, patch: { projects: names }, label: names.map((n) => `+${n}`).join(" ") };
    }
    case "when": {
      // A repeat may come with the date ("tomorrow every week"): it fills Repeats unless that was set too.
      const both = parseWhenRepeat(value, today, true);
      if (!both) return { ok: false, message: "Can't read this date or time" };
      const patch: Partial<NewTask> = {};
      if (both.when) {
        const s = scheduleOf(both.when);
        patch.scheduled = linkDates ? { ...s, linked: true } : s;
        if (both.when.durationMinutes) patch.durationMinutes = both.when.durationMinutes;
      }
      if (both.repeat) patch.repeat = both.repeat;
      if (both.until) patch.until = both.until;
      const date = both.when ? describeSchedule({ ...scheduleOf(both.when), durationMinutes: both.when.durationMinutes }, today) : "";
      const until = both.until ? ` until ${humanDate(both.until, year)}` : "";
      return { ok: true, patch, label: [date, both.repeat ? `repeats ${both.repeat}${until}` : ""].filter(Boolean).join(" · ") };
    }
    case "deadline": {
      const s = parseWhen(value, today, true);
      if (!s || s.end || s.endDate || s.durationMinutes) return { ok: false, message: "One date, with an optional time" };
      return { ok: true, patch: { deadline: { date: s.date, time: s.start, linked: linkDates || undefined } }, label: `${humanDate(s.date, year)}${s.start ? ` ${showTime(s.start)}` : ""}` };
    }
    case "repeat": {
      const r = parseRepeatWords(value);
      if (!r) return { ok: false, message: "Try weekly, every 2 weeks, every monday" };
      return { ok: true, patch: { repeat: r }, label: r };
    }
    case "remind": {
      const list = parseRemindWords(`remind ${value.replace(/^remind(?:er)?(?:\s+me)?\s+/i, "")}`, today);
      if (!list) return { ok: false, message: "Try 15 min before, in 2 hours, tomorrow 9am" };
      const { label, problem } = remindLabel(list, task, today);
      if (problem) return { ok: false, message: problem };
      return { ok: true, patch: { reminders: list }, label: label.replace(/^Reminder · /, "") };
    }
    case "priority": {
      const p = PRIORITY_WORDS[value.toLowerCase()];
      if (!p) return { ok: false, message: "High, Medium or Low" };
      return { ok: true, patch: { priority: p }, label: PRIORITY_NAME[p] };
    }
    case "tags": {
      const tags = value.split(/[\s,]+/).map((t) => t.replace(/^#/, "")).filter(Boolean);
      if (!tags.every((t) => /^[\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*$/u.test(t))) return { ok: false, message: "Tags, e.g. #admin #home" };
      return { ok: true, patch: { tags }, label: tags.map((t) => `#${t}`).join(" ") };
    }
  }
}

/** What clears each field's own part of a task. */
const CLEAR: Record<QuickField, (t: NewTask) => void> = {
  project: (t) => (t.projects = []),
  when: (t) => {
    delete t.scheduled;
    delete t.durationMinutes;
  },
  deadline: (t) => delete t.deadline,
  repeat: (t) => {
    delete t.repeat;
    delete t.until;
  },
  remind: (t) => delete t.reminders,
  priority: (t) => delete t.priority,
  tags: (t) => (t.tags = []),
};

export interface QuickApplied {
  task: NewTask;
  /** Fields whose box can't be read, with the reason. */
  errors: Partial<Record<QuickField, string>>;
  /** Each field's description from its box. */
  labels: Partial<Record<QuickField, string>>;
}

/**
 * Puts the fields set by hand on the task read from the line (which was read with those fields
 * skipped). A repeat typed in When counts unless Repeats was set by hand too. Reminders are read
 * last, as they count from the dates.
 */
export function applyQuickFields(parsed: NewTask, overrides: QuickOverrides, today: string, linkDates = false): QuickApplied {
  const task: NewTask = { ...parsed, projects: [...(parsed.projects ?? [])], tags: [...(parsed.tags ?? [])] };
  const errors: QuickApplied["errors"] = {};
  const labels: QuickApplied["labels"] = {};
  const order: QuickField[] = [...QUICK_FIELDS.filter((f) => f !== "remind"), "remind"];
  for (const field of order) {
    const text = overrides[field];
    // Every field but the reminder is in: a repeat with no day gets its first one, unless When was cleared.
    if (field === "remind" && overrides.when !== "") startRepeat(task, today, linkDates);
    if (text === undefined) continue;
    CLEAR[field](task);
    const read = readQuickField(field, text, today, task, linkDates);
    if (!read.ok) {
      errors[field] = read.message;
      continue;
    }
    labels[field] = read.label;
    const patch = { ...read.patch };
    if (field === "when" && overrides.repeat !== undefined) {
      delete patch.repeat;
      delete patch.until;
    }
    if (field === "when" && patch.repeat && task.repeat) {
      // A repeat read from the line gives way to one typed in When.
      delete task.until;
    }
    Object.assign(task, patch);
  }
  return { task, errors, labels };
}

/**
 * Takes words out of the typed line: the last place they stand as whole words. Spaces in the
 * phrase match any run of spaces. Returns the line unchanged if they aren't there.
 */
export function removeWords(input: string, phrase: string): string {
  const words = phrase.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return input;
  const esc = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  const rx = new RegExp(`(^|\\s)${esc}(?=\\s|$)`, "g");
  let last: RegExpExecArray | null = null;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(input))) {
    last = m;
    rx.lastIndex = m.index + 1;
  }
  if (!last) return input;
  const start = last.index + last[1].length;
  const end = start + last[0].length - last[1].length;
  return (input.slice(0, start) + input.slice(end)).replace(/\s{2,}/g, " ").trim();
}

/** Markers that mean only one thing (+Short, #tag, p1, {date}): × takes them out of the line. */
export function isMarker(phrase: string): boolean {
  return /^(?:\+\p{L}|#|[pP][123]$|\{)/u.test(phrase.trim());
}

/**
 * The words to put in a field's box when it's opened from the line, and the line without them.
 * For a field read from words ("next week"), the words move into the box.
 */
export function takeFromLine(input: string, phrases: string[] | undefined): { input: string; text: string } {
  let line = input;
  for (const p of phrases ?? []) line = removeWords(line, p);
  return { input: line, text: (phrases ?? []).join(" ") };
}
