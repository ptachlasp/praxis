import { formatDuration, humanDate, humanRange, minutesToTime, showTime, timeToMinutes } from "../task/datetime";
import { formatDeadline, formatGap, formatSchedule, NewTask } from "../task/format";
import { parseTaskLine } from "../task/parse";
import { isClosed, Schedule, StepGap } from "../task/types";
import { formatReminders, Reminder, RemindableTask } from "../task/remind";
import { remindLabel, parseRemindWords } from "./remindWords";
import { lengthEnd, parseDurationWords, parseRepeatWords, parseWhen, parseWhenFull, parseWhenRepeat, repeatStart, scheduleOf, When } from "./when";

export interface Suggestion {
  /** "notice" is a message only: nothing to accept, Tab does what it normally does. */
  kind: "when" | "deadline" | "repeat" | "remind" | "gap" | "notice";
  /** Offsets in the line to replace. */
  from: number;
  to: number;
  insert: string;
  /** What the hint shows, e.g. "Tue 3 Nov · 14:00–16:00". */
  label: string;
  /** Set when the date in `insert` is only the first day of a repeat typed without one (0.8.21): the repeat by itself. */
  repeat?: string;
}

/** The hint without the first day added to it, for a window where the task already has a day. */
export function withoutStart(s: Suggestion, phrase: string): Suggestion {
  return s.repeat ? confirmOr({ kind: "repeat", from: s.from, to: s.to, insert: s.repeat, label: s.repeat }, phrase) : s;
}

export function describeSchedule(s: Schedule & { durationMinutes?: number }, today: string): string {
  const year = Number(today.slice(0, 4));
  const day = s.date === today ? "Today" : s.endDate ? "" : humanDate(s.date, year);
  if (s.endDate) return humanRange(s.date, s.endDate, year);
  if (s.start && s.end) return `${day} · ${showTime(s.start)}–${showTime(s.end)}`;
  if (s.start) return `${day} · ${showTime(s.start)}`;
  if (s.durationMinutes) return `${day} · ${describeLength(s.durationMinutes)}`;
  return day;
}

/** "1 hour", "90 minutes", "2 hours 15 minutes". */
export function describeLength(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} minute${m === 1 ? "" : "s"}`;
  const hours = `${h} hour${h === 1 ? "" : "s"}`;
  return m ? `${hours} ${m} minute${m === 1 ? "" : "s"}` : hours;
}

/** The text a parsed phrase becomes in a task line. */
function whenText(when: When, linked: boolean): string {
  const text = formatSchedule({ ...scheduleOf(when), linked });
  return when.durationMinutes && !when.end && !when.endDate ? `${text} ${formatDuration(when.durationMinutes)}` : text;
}

/** Words before the cursor, with their offsets, last word last. */
function wordsBefore(line: string, from: number, cursor: number): { text: string; start: number }[] {
  const out: { text: string; start: number }[] = [];
  const rx = /\S+/g;
  const part = line.slice(from, cursor);
  let m: RegExpExecArray | null;
  while ((m = rx.exec(part))) out.push({ text: m[0], start: from + m.index });
  return out;
}

/**
 * What to offer at the cursor in a task line, if anything. Only looks at the
 * words just before the cursor. The cursor must be at the end of the line, just
 * before an auto-inserted closing brace, or before the task's trailing metadata
 * (so a date can be changed in front of +Short), never in the middle of the title.
 */
export function suggestAt(line: string, cursor: number, today: string, linkDates = false): Suggestion | undefined {
  const here = suggestHere(line, cursor, today, linkDates);
  if (here) return here;
  // Just after a space ("at 2-3pm |"): still offer what the words before it make.
  if (cursor >= 2 && line[cursor - 1] === " " && /\S/.test(line[cursor - 2])) return suggestHere(line, cursor - 1, today, linkDates);
  return undefined;
}

/** Words the typing hint can finish while they're being typed (0.8.1), with the letters needed first. */
const FINISHABLE: [string, number][] = [
  ...["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((w): [string, number] => [w, 3]),
  ...["january", "february", "march", "april", "june", "july", "august", "september", "october", "november", "december"].map((w): [string, number] => [w, 3]),
  ["tomorrow", 4],
  ["today", 3],
  ["fortnight", 4],
];

/** The one word a partly typed word is the start of, or nothing (too short, a whole word, or more than one fits). */
export function finishWord(part: string): string | undefined {
  const p = part.toLowerCase();
  const fits = FINISHABLE.filter(([w, min]) => p.length >= min && p.length < w.length && w.startsWith(p)).map(([w]) => w);
  return fits.length === 1 ? fits[0] : undefined;
}

/**
 * The typing hint (0.8.1): as suggestAt, and while a day or month name is still being typed
 * ("Wedn", "15 dece", "tomo") the hint for the whole word stays up. Tab replaces the part typed.
 * Only for the live hint: a half-typed word is never written out on leaving a line.
 */
export function suggestTyping(line: string, cursor: number, today: string, linkDates = false): Suggestion | undefined {
  const plain = suggestAt(line, cursor, today, linkDates);
  if (plain) return plain;
  const m = /(^|[\s(])(\p{L}+)$/u.exec(line.slice(0, cursor));
  if (!m) return undefined;
  const whole = finishWord(m[2]);
  if (!whole) return undefined;
  const start = m.index + m[1].length;
  const longer = line.slice(0, start) + whole + line.slice(cursor);
  const end = start + whole.length;
  const s = suggestHere(longer, end, today, linkDates);
  if (!s || s.kind === "notice" || s.to !== end || s.from > start) return undefined;
  return { ...s, to: cursor, label: s.label.replace(/^✓ /, "") };
}

/**
 * A phrase already written the way Praxis writes it ("every 2 weeks", "2026-11-06") still gets a
 * pill, marked ✓, so you can see it was understood. Tab leaves the text as it is.
 */
function confirmOr(s: Suggestion, phrase: string): Suggestion {
  return s.insert === phrase ? { ...s, label: `✓ ${s.label}` } : s;
}

const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const GAP_RX = /(?:^|\s)((?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s*(m|mins?|minutes?|h|hours?|d|days?|w|weeks?)\s+(?:after|later)(?:\s+at\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?)$/i;

/** A step's gap typed in words at the end of `text` (0.8.11): "a week after", "2d after at 9am". */
export function gapPhrase(text: string): { gap: StepGap; start: number } | undefined {
  const m = GAP_RX.exec(text);
  if (!m) return undefined;
  const n = NUMBER_WORDS[m[1].split(/[\s\d]/)[0].toLowerCase()] ?? parseInt(m[1], 10);
  const unit = m[2][0].toLowerCase();
  const minutes = n * (unit === "m" ? 1 : unit === "h" ? 60 : unit === "d" ? 1440 : 10080);
  if (!minutes) return undefined;
  const gap: StepGap = { minutes };
  if (m[3]) {
    let h = Number(m[3]);
    if (m[5]?.toLowerCase() === "pm" && h < 12) h += 12;
    if (m[5]?.toLowerCase() === "am" && h === 12) h = 0;
    if (h > 23 || Number(m[4] ?? 0) > 59) return undefined;
    gap.at = `${String(h).padStart(2, "0")}:${m[4] ?? "00"}`;
  }
  return { gap, start: m.index + (m[0].length - m[1].length) };
}

/** "1 week after the step before, at 09:00". */
export function describeGap(g: StepGap): string {
  const m = g.minutes;
  const [n, unit] = m % 10080 === 0 ? [m / 10080, "week"] : m % 1440 === 0 ? [m / 1440, "day"] : m % 60 === 0 ? [m / 60, "hour"] : [m, "minute"];
  return `${n} ${unit}${n === 1 ? "" : "s"} after the step before${g.at ? `, at ${showTime(g.at)}` : ""}`;
}

/** Shown when a time is typed after a span. */
export const SPAN_NO_TIME = 'Spans can\'t have a time. For timed recurring tasks, try "every day at [time]"';

/** Words left after the cursor that may be part of an old date being edited: times, dates, lengths. */
const DATEISH = /^(?:at|to|from|until|\d{1,2}(?::\d{2})?(?:am|pm)?(?:[-–]\d{1,2}(?::\d{2})?(?:am|pm)?)?|\d{4}-\d{2}-\d{2}(?:\.\.\d{4}-\d{2}-\d{2})?|\[\[\d{4}-\d{2}-\d{2}\]\](?:\.\.\[\[\d{4}-\d{2}-\d{2}\]\])?|\d+h(?:\d+m)?|\d+m)$/i;

function suggestHere(line: string, cursor: number, today: string, linkDates: boolean): Suggestion | undefined {
  const task = parseTaskLine(line);
  if (!task) return undefined;
  const after = line.slice(cursor);
  if (after.trim() !== "" && !/^\s*\}/.test(after)) {
    // Mid-line: only before the task's trailing metadata (+Short, tags, a deadline…) or what's
    // left of a date being changed (a time, another date), never inside the title.
    if (!/^\s/.test(after)) return undefined;
    const tail = parseTaskLine(`- [ ] x${after}`);
    if (!tail) return undefined;
    const rest = tail.title.split(/\s+/).slice(1);
    if (tail.title.split(/\s+/)[0] !== "x" || !rest.every((w) => DATEISH.test(w))) return undefined;
  }
  const before = line.slice(0, cursor);
  if (!before.length || /\s$/.test(before)) return undefined;
  const bodyStart = task.titleFrom;
  if (cursor <= bodyStart) return undefined;
  // Not inside an unfinished link or code span.
  const body = before.slice(bodyStart);
  if ((body.match(/\[\[/g) ?? []).length > (body.match(/\]\]/g) ?? []).length) return undefined;
  if ((body.match(/`/g) ?? []).length % 2 === 1) return undefined;
  // A step's gap (0.8.11), on a numbered line: "a week after", "2 days later at 9am".
  if (/^\d/.test(task.bullet)) {
    const gap = gapPhrase(body);
    if (gap) {
      const from = bodyStart + gap.start;
      if (body.slice(0, gap.start).trim()) {
        const insert = formatGap(gap.gap);
        return confirmOr({ kind: "gap", from, to: cursor, insert, label: `Step: ${describeGap(gap.gap)}` }, line.slice(from, cursor));
      }
    }
  }

  // Deadline: "{fri}", or "{fri" with the closing brace after the cursor.
  const brace = /\{([^{}]*)\}?$/.exec(before);
  if (brace && brace.index >= bodyStart) {
    const closedAfter = !before.endsWith("}") && after.trimStart().startsWith("}");
    const to = closedAfter ? cursor + after.indexOf("}") + 1 : cursor;
    const when = parseWhen(brace[1], today, true);
    if (!when || when.endDate || when.end || when.durationMinutes) return undefined;
    const insert = formatDeadline({ date: when.date, time: when.start, linked: linkDates });
    if (insert === line.slice(brace.index, to)) return undefined;
    const year = Number(today.slice(0, 4));
    return {
      kind: "deadline",
      from: brace.index,
      to,
      insert,
      label: `Due ${humanDate(when.date, year)}${when.start ? ` ${showTime(when.start)}` : ""}`,
    };
  }

  const words = wordsBefore(line, bodyStart, cursor);

  // Reminders (0.8.4): "remind me 15 minutes before", "remind 8:30", "remind tomorrow 8am".
  // While one is being typed, nothing after "remind me" is offered as the task's own date.
  const remind = remindHere(line, words, cursor, today, linkDates);
  if (remind) return remind === "wait" ? undefined : remind;

  // "by Friday" (0.7.11): a deadline. Only when a readable date follows "by", so "reviewed by
  // Sam" stays in the title. A date or repeat said just before it is written out with it.
  // Not when the line already has a deadline (in braces anywhere before).
  const hasDeadline = !!task.deadline || /\{[^{}]+\}/.test(line.slice(bodyStart, cursor));
  const by = hasDeadline ? undefined : byDeadline(line, words, cursor, today, linkDates);
  if (by) {
    const head = line.slice(0, by.from).trimEnd();
    const prev = head.length > bodyStart ? suggestHere(head, head.length, today, linkDates) : undefined;
    if (prev && prev.kind !== "notice" && prev.kind !== "deadline" && prev.to === head.length) {
      return {
        kind: prev.kind,
        from: prev.from,
        to: cursor,
        insert: `${prev.repeat ?? prev.insert} ${by.insert}`,
        label: `${(prev.repeat ?? prev.label).replace(/^✓ /, "")} · ${by.label.replace(/^Due/, "due")}`,
      };
    }
    return by;
  }

  // A date and a repeat said together: "tomorrow every week", "every monday at 9am".
  for (let k = Math.min(12, words.length); k >= 2; k--) {
    const start = words[words.length - k].start;
    const phrase = line.slice(start, cursor);
    const both = parseWhenRepeat(phrase, today);
    if (!both?.when || !both.repeat) continue;
    const until = both.until ? ` until ${both.until}` : "";
    const insert = `${whenText(both.when, linkDates)} ${both.repeat}${until}`;
    const untilLabel = both.until ? ` until ${humanDate(both.until, Number(today.slice(0, 4)))}` : "";
    return confirmOr({ kind: "when", from: start, to: cursor, insert, label: `${describeSchedule(both.when, today)} · ${both.repeat}${untilLabel}` }, phrase);
  }

  // Repeat rules come first, so "every monday" isn't read as a date.
  for (let k = Math.min(6, words.length); k >= 1; k--) {
    const phrase = line.slice(words[words.length - k].start, cursor);
    const repeat = parseRepeatWords(phrase);
    if (!repeat) continue;
    const from = words[words.length - k].start;
    // "every monday" with no day anywhere on the line starts on the nearest Monday (0.8.21). Not on a
    // step, whose day comes from the one before, or on a task that's done.
    const first = /^\d/.test(task.bullet) || isClosed(task.status) ? undefined : repeatStart(repeat, today);
    if (first) {
      const rest = remindContext(line.slice(0, from).trimEnd() + line.slice(cursor), today, linkDates);
      if (!rest.scheduled && !rest.deadline) {
        const on: When = { date: first };
        return { kind: "when", from, to: cursor, insert: `${whenText(on, linkDates)} ${repeat}`, label: `${describeSchedule(on, today)} · ${repeat}`, repeat };
      }
    }
    return confirmOr({ kind: "repeat", from, to: cursor, insert: repeat, label: repeat }, phrase);
  }

  // "mon to fri 9-5": a span with a time (0.8.20).
  const timed = timedSpan(line, words, cursor, today);
  if (timed !== undefined) return { kind: "notice", from: timed, to: cursor, insert: "", label: SPAN_NO_TIME };

  for (let k = Math.min(7, words.length); k >= 1; k--) {
    const start = words[words.length - k].start;
    const phrase = line.slice(start, cursor);
    // "for a week" alone belongs to the length step below (it uses the date already on the line).
    if (/^for\s/i.test(phrase)) continue;
    // A repeat's own "until 2026-11-19" isn't a span from today.
    const untilTok = task.repeat ? task.tokens.find((t) => t.kind === "until") : undefined;
    if (untilTok && start < untilTok.to && cursor > untilTok.from) continue;
    const full = parseWhenFull(phrase, today, true);
    if (!full) continue;
    const { dateImplied, ...when } = full;
    // A time on its own after the task's date ("2026-11-07 +Lab at 2pm") goes on that date.
    // After a span there's nothing to offer: a span has no times.
    if (dateImplied && when.start) {
      const prev = parseTaskLine(line.slice(0, start).trimEnd());
      const tok = prev?.tokens.find((t) => t.kind === "scheduled");
      if (prev?.scheduled && tok) {
        if (prev.scheduled.endDate) return { kind: "notice", from: start, to: cursor, insert: "", label: SPAN_NO_TIME };
        const on: When = { ...when, date: prev.scheduled.date };
        const between = line.slice(tok.to, start).trimEnd();
        return { kind: "when", from: tok.from, to: cursor, insert: whenText(on, prev.scheduled.linked ?? linkDates) + between, label: describeSchedule(on, today) };
      }
    }
    const insert = whenText(when, linkDates);
    return confirmOr({ kind: "when", from: start, to: cursor, insert, label: describeSchedule(when, today) }, phrase);
  }

  // A length in days or more, "for a week", "for 14 days": it stretches the task's date into a span
  // wherever that date is on the line, or starts today when there's none.
  for (let k = Math.min(3, words.length); k >= 2; k--) {
    const start = words[words.length - k].start;
    const phrase = line.slice(start, cursor);
    if (!/^for\s/i.test(phrase)) continue;
    const rest = parseTaskLine(line.slice(0, start).trimEnd() + line.slice(cursor));
    const tok = rest?.tokens.find((t) => t.kind === "scheduled");
    const s = rest?.scheduled;
    const from = s?.date ?? today;
    const end = lengthEnd(from, phrase);
    if (!end) continue;
    const schedule: Schedule = { date: from, endDate: end === from ? undefined : end, linked: s?.linked ?? linkDates };
    const year = Number(today.slice(0, 4));
    const label = schedule.endDate ? humanRange(from, end, year) : humanDate(from, year);
    if (!s || !tok || tok.from >= start) return { kind: "when", from: start, to: cursor, insert: formatSchedule(schedule), label };
    // The date sits earlier on the line: rewrite from it to the cursor, keeping what's between.
    const between = line.slice(tok.to, start).trimEnd();
    return { kind: "when", from: tok.from, to: cursor, insert: formatSchedule(schedule) + between, label };
  }

  // A length with no date or time before it ("for an hour") becomes a duration, e.g. 1h.
  for (let k = Math.min(4, words.length); k >= 1; k--) {
    const start = words[words.length - k].start;
    const phrase = line.slice(start, cursor);
    if (!/^for\s/i.test(phrase)) continue;
    const minutes = parseDurationWords(phrase);
    if (minutes === undefined) continue;
    return { kind: "when", from: start, to: cursor, insert: formatDuration(minutes), label: describeLength(minutes) };
  }
  return undefined;
}

/** Words that, right after "remind", mean a reminder is being typed rather than a title ("Remind Ana"). */
const REMIND_NEXT = /^(?:me|at|the|a|an|when|on|in|\d.*)$/i;

/**
 * A reminder phrase ending at the cursor: the suggestion, "wait" while one is still being typed
 * (so its words aren't read as the task's date), or nothing. "remind" must follow some title text.
 */
function remindHere(line: string, words: { text: string; start: number }[], cursor: number, today: string, linkDates: boolean): Suggestion | "wait" | undefined {
  for (let i = Math.max(1, words.length - 14); i < words.length; i++) {
    if (!/^remind(?:er)?$/i.test(words[i].text)) continue;
    const start = words[i].start;
    const phrase = line.slice(start, cursor);
    const list = parseRemindWords(phrase, today);
    if (!list) {
      const next = words[i + 1]?.text;
      if (next && REMIND_NEXT.test(next)) return "wait";
      continue;
    }
    const head = line.slice(0, start).trimEnd() + line.slice(cursor);
    return remindSuggestion(list, phrase, start, cursor, remindContext(head, today, linkDates), today);
  }
  return undefined;
}

/** The hint for reminders read from `phrase` (at from..to), counted from `task`'s dates. */
export function remindSuggestion(list: Reminder[], phrase: string, from: number, to: number, task: RemindableTask, today: string): Suggestion {
  const { label, problem } = remindLabel(list, task, today);
  if (problem) return { kind: "notice", from, to, insert: "", label };
  return confirmOr({ kind: "remind", from, to, insert: formatReminders(list), label }, phrase);
}

/** What a reminder counts from: the line's own dates, or dates still in plain words ("Call Sam fri 2pm"). */
function remindContext(head: string, today: string, linkDates: boolean): RemindableTask {
  const task = parseTaskLine(head);
  if (task?.scheduled || task?.deadline) return task;
  const body = task ? head.slice(task.titleFrom) : head;
  const quick = parseQuickAdd(body, today, linkDates);
  return { scheduled: quick?.scheduled, deadline: quick?.deadline, repeat: quick?.repeat ?? task?.repeat };
}

/** "by <date>" at the cursor, as a deadline: "by fri", "by 15 dec 5pm", "by tomorrow". */
function byDeadline(line: string, words: { text: string; start: number }[], cursor: number, today: string, linkDates: boolean): Suggestion | undefined {
  for (let k = Math.min(7, words.length); k >= 2; k--) {
    const word = words[words.length - k].text.toLowerCase();
    // "by Friday", and since 0.8.12 "due Friday", "due on 11 Dec", "due by 5pm fri".
    if (word !== "by" && word !== "due") continue;
    let next = words.length - k + 1;
    if (word === "due" && next < words.length - 1 && /^(?:on|by)$/i.test(words[next].text)) next++;
    if (next > words.length - 1 || (word === "by" && k > 6)) continue;
    const from = words[words.length - k].start;
    const when = parseWhen(line.slice(words[next].start, cursor), today, true);
    if (!when || when.endDate || when.end || when.durationMinutes) continue;
    const year = Number(today.slice(0, 4));
    return {
      kind: "deadline",
      from,
      to: cursor,
      insert: formatDeadline({ date: when.date, time: when.start, linked: linkDates }),
      label: `Due ${humanDate(when.date, year)}${when.start ? ` ${showTime(when.start)}` : ""}`,
    };
  }
  return undefined;
}

/**
 * Words that change what the date after them means (0.8.20): "last fri", "before 3 nov", "every monday
 * except 16 nov". Writing the date out there would garble the title, so it only happens when it's chosen
 * with Tab.
 */
const CHANGES_DATE = /(?:^|\s)(?:last|before|after|since|except)\s*$/i;

/**
 * Where a span with a time starts among the last words ("mon to fri 9-5"), or nothing (0.8.20).
 * Spans can't have a time, and reading only its end ("fri 9-5") would garble it.
 */
function timedSpan(text: string, words: { text: string; start: number }[], cursor: number, today: string): number | undefined {
  for (let t = 1; t <= Math.min(4, words.length - 1); t++) {
    const at = words[words.length - t].start;
    // Only a time: it reads after "today", and doesn't name a day of its own.
    const time = parseWhenFull(`today ${text.slice(at, cursor)}`, today, true);
    const alone = parseWhenFull(text.slice(at, cursor), today, true);
    if (!time?.start || (alone && !alone.dateImplied)) continue;
    for (let k = Math.min(7, words.length - t); k >= 1; k--) {
      const start = words[words.length - t - k].start;
      if (parseWhenFull(text.slice(start, cursor), today, true)) continue;
      if (parseWhenFull(text.slice(start, at), today, true)?.endDate) return start;
    }
  }
  return undefined;
}

/** How far back from the end of a line trailing metadata is looked for, so a very long line stays quick (0.9). */
const LONGEST_TAIL = 1000;

/**
 * What to rewrite when the cursor leaves a task line typed in plain words (0.7.8): the change the
 * hint would offer at the end of the line, or just before its trailing +Short, tags or deadline.
 * Nothing when the line is already in Praxis's form (the ✓ hints) or the hint is only a message.
 */
const ORDINARY_WORDS = /^(?:sat|sun|daily|weekly|fortnightly|biweekly|monthly|quarterly|yearly|annually|weekdays|weekends)$/i;

export function convertOnLeave(line: string, today: string, linkDates = false): Suggestion | undefined {
  const task = parseTaskLine(line);
  if (!task) return undefined;
  const end = line.trimEnd().length;
  // The end of the line, then each space before trailing metadata, from the right.
  const spots = [end];
  for (let i = end - 1; i > Math.max(task.titleFrom, end - LONGEST_TAIL); i--) {
    if (line[i] !== " " || line[i - 1] === " ") continue;
    const tail = parseTaskLine(`- [ ] x${line.slice(i, end)}`);
    if (tail && tail.title === "x") spots.push(i);
  }
  for (const at of spots) {
    const s = suggestHere(line.slice(0, end), at, today, linkDates);
    if (!s || s.kind === "notice") continue;
    const phrase = line.slice(s.from, s.to);
    // A reminder already written out: look on before it (0.8.5), as for trailing metadata.
    if (s.insert === phrase && s.kind === "remind") continue;
    if (s.insert === phrase) return undefined;
    // A lone everyday word that also names a day or a repeat ("Watch the sun", "Draft the weekly")
    // is offered by the hint but never rewritten unasked.
    // Since 0.8.12 "by sun" / "due sat" are read as deadlines: the word before makes the meaning plain.
    if (s.kind !== "deadline" && ORDINARY_WORDS.test(phrase.trim())) return undefined;
    if (s.kind === "when" && CHANGES_DATE.test(line.slice(task.titleFrom, s.from))) return undefined;
    // A deadline or reminder written out: anything still in plain words before it goes in the same change.
    if (s.kind === "deadline" || s.kind === "remind") {
      const next = line.slice(0, s.from) + s.insert + line.slice(s.to);
      const before = convertOnLeave(next, today, linkDates);
      if (before && before.to <= s.from) {
        return { ...before, to: s.to, insert: before.insert + line.slice(before.to, s.from) + s.insert, label: `${before.label} · ${s.label}` };
      }
    }
    return s;
  }
  return undefined;
}

/** The settings Quick add reads, each of which can be set or cleared by hand (0.8.14). */
export type QuickField = "project" | "when" | "deadline" | "repeat" | "remind" | "priority" | "tags";

export interface QuickParseOptions {
  /** Fields set or cleared by hand: their words are left in the title. */
  skip?: ReadonlySet<QuickField>;
  /** Filled in with the words each field was read from, as typed (spaces made single). */
  phrases?: Partial<Record<QuickField, string[]>>;
  /** Leave "every monday" without its first day: for steps, whose day comes from the one before (0.8.21). */
  noStart?: boolean;
}

/** Takes the first p1–p3 and the first {deadline} out of the text (never its first word). */
function pullMarkers(text: string, task: NewTask, today: string, linkDates: boolean, opts: QuickParseOptions = {}): string {
  const first = /^\s*\S+/.exec(text)?.[0].length ?? 0;
  const head = text.slice(0, first);
  let body = text.slice(first);
  const note = (field: QuickField, phrase: string) => {
    if (opts.phrases) (opts.phrases[field] ??= []).push(phrase.trim());
  };
  body = body.replace(/(\s)[pP]([123])(?=\s|$)/g, (all, sp: string, n: string) => {
    if (task.priority || opts.skip?.has("priority")) return all;
    task.priority = Number(n) as 1 | 2 | 3;
    note("priority", all);
    return sp;
  });
  body = body.replace(/(\s)\{([^{}]+)\}(?=\s|$)/g, (all, sp: string, inner: string) => {
    if (task.deadline || opts.skip?.has("deadline")) return all;
    const when = parseWhen(inner, today, true);
    if (!when || when.endDate || when.end || when.durationMinutes) return all;
    task.deadline = { date: when.date, time: when.start, linked: linkDates || undefined };
    note("deadline", all);
    return sp;
  });
  return (head + body).replace(/\s+/g, " ").replace(/\s+$/, "");
}

/**
 * What Quick add couldn't read in a title (0.8.12): words that look like settings, so the window
 * can say "Not read: remind me". A reminder phrase from "remind me"/"remind at|on|in…" to the end,
 * a {…} that isn't one day, and p1–p3 still left. Titles like "Remind Ana" are fine.
 */
export function unreadSettings(title: string): string[] {
  const out: string[] = [];
  const remind = /(?:^|\s)(remind(?:er)?\s+(?:me|at|on|in|the|when)\b.*)$/i.exec(title);
  if (remind && remind.index > 0) out.push(remind[1].trim());
  for (const m of title.matchAll(/(?:^|\s)(\{[^{}]*\}|[pP][123])(?=\s|$)/g)) {
    if (m.index === 0 && !/^\{/.test(m[1])) continue;
    if (remind && m.index >= remind.index) continue;
    out.push(m[1]);
  }
  return out;
}

/**
 * Quick add: reads "Email the team +Focus fri 10am {mon} weekly p1 #admin" into a task.
 * With defaultDate (a day picked on the calendar), a time typed without a date goes on that day.
 */
export function parseQuickAdd(input: string, today: string, linkDates = false, defaultDate?: string, opts: QuickParseOptions = {}): NewTask | undefined {
  let rest = ` ${input.trim()}`;
  const task: NewTask = { title: "", projects: [], tags: [] };
  const skip = (f: QuickField) => !!opts.skip?.has(f);
  const note = (field: QuickField, phrase: string) => {
    if (opts.phrases) (opts.phrases[field] ??= []).unshift(phrase.trim());
  };
  const take = (m: RegExpExecArray, field: QuickField) => {
    note(field, m[0]);
    rest = rest.slice(0, m.index).trimEnd();
  };
  const cut = (start: number, ...fields: QuickField[]) => {
    for (const f of fields) note(f, rest.slice(start));
    rest = rest.slice(0, start).trimEnd();
  };
  // Words set aside because they couldn't be read (0.8.14): put back at the end of the title.
  let unread = "";
  // Since 0.8.12, p1–p3 and {deadline} are taken from anywhere after the first word, so a word
  // Quick add can't read no longer stops them being read. +Short and #tags mid-title stay put:
  // there they're mentions, and still count (the project, the tag).
  rest = pullMarkers(rest, task, today, linkDates, opts);
  for (let guard = 0; guard < 30; guard++) {
    let m: RegExpExecArray | null;
    if (!task.priority && !skip("priority") && (m = /\s[pP]([123])$/.exec(rest))) {
      task.priority = Number(m[1]) as 1 | 2 | 3;
      take(m, "priority");
      continue;
    }
    if (!skip("tags") && (m = /\s#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)$/u.exec(rest))) {
      task.tags!.unshift(m[1]);
      take(m, "tags");
      continue;
    }
    if (!skip("project") && (m = /\s\+(\p{L}[\p{L}\p{N}_-]*)$/u.exec(rest))) {
      task.projects!.unshift(m[1]);
      take(m, "project");
      continue;
    }
    if (!task.deadline && !skip("deadline") && (m = /\s\{([^{}]+)\}$/.exec(rest))) {
      const when = parseWhen(m[1], today, true);
      if (when && !when.endDate && !when.end && !when.durationMinutes) {
        task.deadline = { date: when.date, time: when.start, linked: linkDates || undefined };
        take(m, "deadline");
        continue;
      }
    }
    const words = wordsBefore(rest, 0, rest.length);
    // A reminder (0.8.4): "remind me 15 minutes before". Leave at least one word for the title.
    if (!task.reminders && !skip("remind")) {
      let found = false;
      for (let i = Math.max(1, words.length - 14); i < words.length && !found; i++) {
        if (!/^remind(?:er)?$/i.test(words[i].text)) continue;
        const list = parseRemindWords(rest.slice(words[i].start), today);
        if (!list) continue;
        task.reminders = list;
        cut(words[i].start, "remind");
        found = true;
      }
      if (found) continue;
    }
    // "by Friday": a deadline (0.7.11). Leave at least one word for the title.
    if (!task.deadline && !skip("deadline") && words.length >= 3) {
      const by = byDeadline(rest, words.slice(1), rest.length, today, linkDates);
      if (by) {
        const d = parseTaskLine(`- [ ] x ${by.insert}`)?.deadline;
        if (d) {
          task.deadline = { date: d.date, time: d.time, linked: linkDates || undefined };
          cut(by.from, "deadline");
          continue;
        }
      }
    }
    let matched = false;
    // A date and a repeat together: "tomorrow every week", "every monday at 9am".
    if (!task.repeat && !task.scheduled && !skip("when") && !skip("repeat")) {
      for (let k = Math.min(12, words.length - 1); k >= 2 && !matched; k--) {
        const start = words[words.length - k].start;
        const both = parseWhenRepeat(rest.slice(start), today);
        if (both?.when && both.repeat) {
          const schedule = scheduleOf(both.when);
          task.scheduled = linkDates ? { ...schedule, linked: true } : schedule;
          if (both.when.durationMinutes) task.durationMinutes = both.when.durationMinutes;
          task.repeat = both.repeat;
          if (both.until) task.until = both.until;
          cut(start, "when", "repeat");
          matched = true;
        }
      }
    }
    if (!matched && !task.repeat && !skip("repeat")) {
      for (let k = Math.min(6, words.length - 1); k >= 1 && !matched; k--) {
        const start = words[words.length - k].start;
        const repeat = parseRepeatWords(rest.slice(start));
        if (repeat) {
          task.repeat = repeat;
          cut(start, "repeat");
          matched = true;
        }
      }
    }
    if (!matched && !task.scheduled && !skip("when") && timedSpan(rest, words.slice(1), rest.length, today) === undefined) {
      // Leave at least one word for the title.
      for (let k = Math.min(7, words.length - 1); k >= 1 && !matched; k--) {
        const start = words[words.length - k].start;
        const when = parseWhenFull(rest.slice(start), today);
        // "last fri", "before 3 nov": left in the title (0.8.20).
        if (when && CHANGES_DATE.test(rest.slice(0, start))) break;
        if (when) {
          const schedule = scheduleOf(when);
          if (when.dateImplied && defaultDate) schedule.date = defaultDate;
          task.scheduled = linkDates ? { ...schedule, linked: true } : schedule;
          if (when.durationMinutes) task.durationMinutes = when.durationMinutes;
          cut(start, "when");
          matched = true;
        }
      }
    }
    // A length on its own: "Call the bank for an hour".
    if (!matched && !task.scheduled && !task.durationMinutes && !skip("when")) {
      for (let k = Math.min(4, words.length - 1); k >= 1 && !matched; k--) {
        const start = words[words.length - k].start;
        const phrase = rest.slice(start).trim();
        // "for a week": a span from the day picked (or today).
        const from = defaultDate ?? today;
        const end = /^for\s/i.test(phrase) ? lengthEnd(from, phrase) : undefined;
        if (end) {
          task.scheduled = { date: from, endDate: end === from ? undefined : end, linked: linkDates || undefined };
          cut(start, "when");
          matched = true;
          continue;
        }
        const minutes = /^for\s/i.test(phrase) ? parseDurationWords(phrase) : undefined;
        if (minutes !== undefined) {
          task.durationMinutes = minutes;
          cut(start, "when");
          matched = true;
        }
      }
    }
    if (matched) continue;
    // 0.8.14: a reminder phrase that can't be read ("remind me sometime") no longer stops what's
    // before it being read. It's set aside, the rest is read, and it goes back at the end of the title.
    if (!unread && !skip("remind")) {
      const r = /\s(remind(?:er)?\s+(?:me|at|on|in|the|when)\b.*)$/i.exec(rest);
      if (r && wordsBefore(rest, 0, r.index).length >= 1) {
        unread = r[1].trim();
        rest = rest.slice(0, r.index).trimEnd();
        continue;
      }
    }
    break;
  }
  // A day picked on the calendar is kept instead (quickAddTask).
  if (!defaultDate && !opts.noStart && !skip("when") && !skip("deadline")) startRepeat(task, today, linkDates);
  task.title = [rest.trim(), unread].filter(Boolean).join(" ");
  return task.title ? task : undefined;
}

/** Gives "every monday" its first day, when the task has no day or deadline to count from (0.8.21). */
export function startRepeat(task: NewTask, from: string, linkDates: boolean): void {
  if (!task.repeat || task.scheduled || task.deadline) return;
  const date = repeatStart(task.repeat, from);
  if (date) task.scheduled = { date, linked: linkDates || undefined };
}

/**
 * Quick add from a calendar slot: the slot's day and time are used unless the text says otherwise.
 * "9am for 3h" keeps the slot's day; "for 2 hours" keeps its start; a typed date wins.
 */
export function quickAddTask(input: string, today: string, linkDates: boolean, preset?: Schedule, opts: QuickParseOptions = {}): NewTask | undefined {
  const task = parseQuickAdd(input, today, linkDates, preset?.date, opts);
  // When set or cleared by hand (0.8.14), the calendar's day and time aren't used either.
  if (!task || !preset || opts.skip?.has("when")) return task;
  if (!task.scheduled) {
    task.scheduled = { ...preset, linked: linkDates || undefined };
    if (task.durationMinutes && preset.start && !preset.endDate) {
      const end = Math.min(timeToMinutes(preset.start) + task.durationMinutes, 24 * 60 - 1);
      task.scheduled.end = minutesToTime(end);
      delete task.durationMinutes;
    }
  }
  return task;
}

/** Quick add with steps (0.8.11): "Release feedback: check X then post on the forum then notify visitors". */
export interface QuickSteps {
  parent: NewTask;
  steps: NewTask[];
}

/**
 * Reads "Parent: step then step then step" into a parent task and numbered steps. The words
 * before the colon are the parent (with its own date, project and so on); each step may carry its
 * own date or a gap ("a week after"). Without a colon, or with fewer than two steps, it's a plain task.
 */
export function quickAddSteps(input: string, today: string, linkDates: boolean, preset?: Schedule, opts: QuickParseOptions = {}): QuickSteps | undefined {
  const m = /^([^:]+?):\s+(.+)$/.exec(input.trim());
  if (!m) return undefined;
  const pieces = m[2].split(/\s+then\s+/i).map((x) => x.trim()).filter(Boolean);
  if (pieces.length < 2) return undefined;
  const parent = quickAddTask(m[1], today, linkDates, preset, opts);
  if (!parent) return undefined;
  const steps: NewTask[] = [];
  pieces.forEach((piece, i) => {
    const gap = gapPhrase(piece);
    const text = gap ? piece.slice(0, gap.start).trim() : piece;
    const step = parseQuickAdd(text, today, linkDates, undefined, { noStart: true }) ?? { title: text };
    steps.push({ ...step, bullet: `${i + 1}.`, indent: "    ", ...(gap && i > 0 ? { after: gap.gap } : {}) });
  });
  return { parent, steps };
}
