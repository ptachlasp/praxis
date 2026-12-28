import { humanDate, showTime } from "../task/datetime";
import { parseTaskLine } from "../task/parse";
import { suggestAt } from "./suggest";
import { parseRepeatWords, parseWhen } from "./when";
import { describeMoment, describeReminder, fromNow, parseLengthWords, parseRemindWords, parseTimeWords } from "./remindWords";
import { formatReminders, RemindableTask } from "../task/remind";

/**
 * Guided task creation (0.8): a fill-in strip under the text that shows which parts a repeat or
 * a span needs, in order. This module is the pure part: what opens the strip, its slots, and the
 * text the filled-in slots become (written the way the hint writes it).
 */

export type GuideKind = "repeat" | "span" | "remind";
export type GuideSlot = "repeat" | "from" | "until" | "at" | "to" | "before" | "on";

export interface GuideTrigger {
  kind: GuideKind;
  /** Offsets in the text that the result replaces (the trigger words, and a date just before them). */
  from: number;
  to: number;
  /** The repeat typed ("every other week"); missing when a keyword such as "recur" opened the strip. */
  repeat?: string;
  /** A date (and time) written just before the trigger: they start the from and at slots. */
  date?: string;
  time?: string;
  /** Only offered in the hint (Tab opens it): "from" is too common in titles to open the strip itself. */
  offer: boolean;
  /** For a reminder (0.8.7): the task's dates, which the list of choices counts from. */
  task?: RemindableTask;
}

const REPEAT = /(?:^|\s)(every\s+(?:other\s+)?(?:day|week|month)|every\s+\d+\s+(?:day|week|month)s?)$/i;
const KEYWORD = /(?:^|\s)(repeat|recur|recurrent|recurring)$/i;
const SPAN = /(?:^|\s)(span)$/i;
const FROM = /(?:^|\s)(from)$/i;
const REMIND = /\s(remind(?:\s+me)?)$/i;
const DATE_BEFORE = /(?:^|\s)(?:\[\[)?(\d{4}-\d{2}-\d{2})(?:\]\])?(?:\s+(\d{1,2}:\d{2}(?:-\d{1,2}:\d{2})?))?\s+$/;

/**
 * What opens the strip at the cursor in a plain text (a text box, or a task line's body).
 * The cursor must be at the end of the text, a space after the words at most.
 */
export function guideTrigger(text: string, cursor: number, dated?: (before: string) => RemindableTask | undefined): GuideTrigger | undefined {
  // At the end, or before trailing metadata only (+Short, tags, a deadline, priority…) (0.8.11).
  const after = text.slice(cursor);
  if (after.trim() !== "" && !(/^\s/.test(after) && parseTaskLine(`- [ ] x ${after.trim()}`)?.title === "x")) return undefined;
  const before = text.slice(0, cursor).replace(/\s+$/, "");
  const hit = (rx: RegExp) => {
    const m = rx.exec(before);
    return m ? { word: m[1], at: before.length - m[1].length } : undefined;
  };
  const withDate = (t: GuideTrigger): GuideTrigger => {
    const d = DATE_BEFORE.exec(text.slice(0, t.from));
    if (!d) return t;
    const start = d.index + (/^\s/.test(d[0]) ? 1 : 0);
    return { ...t, from: start, date: d[1], time: d[2] };
  };
  const r = hit(REPEAT);
  if (r) {
    const repeat = parseRepeatWords(r.word) ?? r.word.toLowerCase().replace(/\s+/g, " ");
    return withDate({ kind: "repeat", from: r.at, to: cursor, repeat, offer: false });
  }
  const k = hit(KEYWORD);
  if (k) return withDate({ kind: "repeat", from: k.at, to: cursor, offer: false });
  const s = hit(SPAN);
  if (s) return { kind: "span", from: s.at, to: cursor, offer: false };
  const f = hit(FROM);
  if (f) return { kind: "span", from: f.at, to: cursor, offer: true };
  // "remind" (0.8.4) after some title: opens on a task with a date or deadline, else only offered.
  const rm = hit(REMIND);
  if (rm && before.slice(0, rm.at).trim()) {
    const task = dated?.(text.slice(0, rm.at));
    return { kind: "remind", from: rm.at, to: cursor, offer: !(task?.scheduled || task?.deadline), task: task ?? {} };
  }
  return undefined;
}

/** The pill's words when the strip is only offered. */
export function offerLabel(t: GuideTrigger): string {
  return t.kind === "remind" ? "→ Reminder: before … at …" : "→ Span: from … to …";
}

/** The same, on a task line in a note: offsets are in the line. Not for lines that aren't tasks. */
export function guideTriggerInLine(line: string, cursor: number): GuideTrigger | undefined {
  const task = parseTaskLine(line);
  if (!task || cursor <= task.titleFrom) return undefined;
  const dated = (before: string): RemindableTask | undefined => {
    const head = parseTaskLine(line.slice(0, task.titleFrom) + before.trimEnd());
    return head ? { scheduled: head.scheduled, deadline: head.deadline, repeat: head.repeat } : undefined;
  };
  const t = guideTrigger(line.slice(task.titleFrom), cursor - task.titleFrom, dated);
  // A line that already repeats (or has a span) has nothing to fill in.
  if (!t || (t.kind === "repeat" && task.repeat && !t.repeat)) return undefined;
  return { ...t, from: t.from + task.titleFrom, to: t.to + task.titleFrom };
}

/** The strip's slots, in order, with their labels and what to type. */
export function guideSlots(t: GuideTrigger): { slot: GuideSlot; label: string; placeholder: string; optional: boolean }[] {
  if (t.kind === "remind") {
    return [
      { slot: "before", label: "before", placeholder: "15 min, in 2 hours", optional: true },
      { slot: "at", label: "at", placeholder: "9:00", optional: true },
      { slot: "on", label: "on", placeholder: "or a day", optional: true },
    ];
  }
  if (t.kind === "span") {
    return [
      { slot: "from", label: "from", placeholder: "mon", optional: false },
      { slot: "to", label: "to", placeholder: "fri", optional: false },
    ];
  }
  return [
    ...(t.repeat ? [] : [{ slot: "repeat" as GuideSlot, label: "repeats", placeholder: "every week", optional: false }]),
    { slot: "from", label: "from", placeholder: "today", optional: true },
    { slot: "until", label: "until", placeholder: "no end", optional: true },
    { slot: "at", label: "at", placeholder: "any time", optional: true },
  ];
}

/** What a slot starts with: the date and time already on the line. */
export function guideStart(t: GuideTrigger): Partial<Record<GuideSlot, string>> {
  return { ...(t.date ? { from: t.date } : {}), ...(t.time ? { at: t.time } : {}) };
}

/** How one slot's text is read, for the line under it; `ok: false` when it can't be read. */
export function slotPreview(slot: GuideSlot, value: string, today: string): { ok: boolean; text: string } {
  const v = value.trim();
  if (!v) return { ok: true, text: "" };
  if (slot === "repeat") {
    const r = parseRepeatWords(v);
    return r ? { ok: true, text: r } : { ok: false, text: "e.g. every week, every 2 days" };
  }
  if (slot === "before") {
    const later = fromNow(v);
    if (later?.kind === "fixed") return { ok: true, text: describeMoment(`${later.date} ${later.time}`, today) };
    const n = parseLengthWords(v.replace(/\s+before$/i, ""));
    return n ? { ok: true, text: describeReminder({ kind: "before", minutes: n, from: "start" }, today) } : { ok: false, text: "e.g. 15 min, 2 hours, 1 day" };
  }
  if (slot === "at") {
    const w = parseWhen(`today at ${v.replace(/^at\s+/i, "")}`, today, true);
    return w?.start ? { ok: true, text: w.end ? `${showTime(w.start)}–${showTime(w.end)}` : showTime(w.start) } : { ok: false, text: "e.g. 9, 2pm, 14:00-15:30" };
  }
  const w = parseWhen(v, today, true);
  if (!w || w.endDate || w.start) return { ok: false, text: "e.g. mon, 3 dec, tomorrow" };
  return { ok: true, text: humanDate(w.date, Number(today.slice(0, 4))) };
}

export interface GuideResult {
  /** The text to write in place of the trigger. */
  insert?: string;
  /** The slot that stops it: empty but needed, or unreadable. */
  bad?: GuideSlot;
  message?: string;
}

/** The filled-in slots as Praxis writes them: "2026-11-16 09:00 every day until 2026-11-20", "2026-11-16..2026-11-20". */
export function buildGuide(t: GuideTrigger, values: Partial<Record<GuideSlot, string>>, today: string, linkDates = false): GuideResult {
  const v = (s: GuideSlot) => (values[s] ?? "").trim();
  if (t.kind === "remind") return buildRemind(v, today);
  for (const { slot, optional } of guideSlots(t)) {
    if (!v(slot)) {
      if (!optional) return { bad: slot, message: slot === "repeat" ? "Say how often, e.g. every week." : `Fill in "${slot}".` };
      continue;
    }
    if (!slotPreview(slot, v(slot), today).ok) return { bad: slot, message: `Can't read "${v(slot)}".` };
  }
  let phrase: string;
  if (t.kind === "span") {
    phrase = `${v("from")} to ${v("to")}`;
  } else {
    const repeat = t.repeat ?? parseRepeatWords(v("repeat"))!;
    const at = v("at").replace(/^at\s+/i, "");
    if (!v("from") && !v("until") && !at) return { insert: repeat };
    phrase = [repeat, v("from") && `from ${v("from")}`, v("until") && `until ${v("until")}`, at && `at ${at}`].filter(Boolean).join(" ");
  }
  const line = `- [ ] x ${phrase}`;
  const s = suggestAt(line, line.length, today, linkDates);
  const whole = s && s.kind !== "notice" && s.kind !== "deadline" && s.from === "- [ ] x ".length && s.to === line.length;
  if (!whole || (t.kind === "span" && !s.insert.includes(".."))) {
    return { bad: t.kind === "span" ? "to" : "until", message: t.kind === "span" ? "The end must come after the start." : "Those dates don't fit together." };
  }
  return { insert: s.insert };
}

/** The reminder strip's boxes as Praxis writes them: "remind 1d before at 09:00", "remind 2026-11-20 08:00". */
function buildRemind(v: (s: GuideSlot) => string, today: string): GuideResult {
  for (const slot of ["before", "at", "on"] as GuideSlot[]) {
    if (v(slot) && !slotPreview(slot, v(slot), today).ok) return { bad: slot, message: `Can't read "${v(slot)}".` };
  }
  const later = fromNow(v("before"));
  if (later) {
    if (v("at") || v("on")) return { bad: v("at") ? "at" : "on", message: "\"In …\" already says when." };
    const list = parseRemindWords(`remind ${v("before")}`, today);
    return list ? { insert: formatReminders(list) } : { bad: "before", message: `Can't read "${v("before")}".` };
  }
  const before = v("before").replace(/\s+before$/i, "");
  const at = v("at") ? parseTimeWords(v("at"), today) : undefined;
  let phrase: string;
  if (v("on")) {
    if (before) return { bad: "on", message: "Use before or on, not both." };
    if (!at) return { bad: "at", message: "Say a time for that day." };
    phrase = `remind ${v("on")} at ${at}`;
  } else if (before) {
    phrase = `remind ${before} before${at ? ` at ${at}` : ""}`;
  } else if (at) {
    phrase = `remind at ${at}`;
  } else {
    return { bad: "before", message: "Fill in when to remind." };
  }
  const list = parseRemindWords(phrase, today);
  if (!list) return { bad: before && at ? "at" : "before", message: before && at ? "A time only goes with whole days, e.g. 1 day before at 9." : "Those don't fit together." };
  return { insert: formatReminders(list) };
}
