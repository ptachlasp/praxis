import { displayName } from "../model/build";
import { Project } from "../model/types";
import { RemindableTask } from "../task/remind";
import { parseRemindWords } from "./remindWords";
import { remindSuggestion, suggestTyping, Suggestion, withoutStart } from "./suggest";

/**
 * Suggestions for plain text boxes (0.7.11): Quick add's box and the edit window's title.
 * They work as if the text were a task line, so they offer exactly what a note offers.
 */
const PREFIX = "- [ ] ";

/**
 * The date hint for a text box, with offsets in the box's own text. With `hasDay`, the task's day is
 * held elsewhere (a field, a calendar slot), so "every monday" isn't given a first one (0.8.21).
 */
export function fieldHint(text: string, cursor: number, today: string, linkDates = false, remindFrom?: RemindableTask, hasDay = false): Suggestion | undefined {
  if (/\n/.test(text)) return undefined;
  const s = suggestTyping(PREFIX + text, cursor + PREFIX.length, today, linkDates);
  if (!s) return undefined;
  const from = s.from - PREFIX.length;
  const to = s.to - PREFIX.length;
  if (from < 0 || to < from) return undefined;
  // In the edit window the dates are in their own fields (0.8.4): a reminder counts from those.
  const phrase = text.slice(from, to);
  if (remindFrom && (s.kind === "remind" || s.kind === "notice") && /^remind/i.test(phrase)) {
    const list = parseRemindWords(phrase, today);
    if (list) return remindSuggestion(list, phrase, from, to, remindFrom, today);
  }
  return { ...(hasDay ? withoutStart(s, phrase) : s), from, to };
}

/** The text and cursor after accepting a hint. A space typed after the phrase stays after it. */
export function acceptFieldHint(text: string, cursor: number, hint: Suggestion): { text: string; cursor: number } {
  const gap = Math.max(0, cursor - hint.to);
  const out = text.slice(0, hint.from) + hint.insert + text.slice(hint.to);
  return { text: out, cursor: hint.from + hint.insert.length + gap };
}

/** The title with the hint's phrase taken out (the edit window moves it into a field). */
export function removePhrase(text: string, hint: Suggestion): { text: string; cursor: number } {
  const before = text.slice(0, hint.from).replace(/\s+$/, "");
  const after = text.slice(hint.to).replace(/^\s+/, "");
  const joined = before && after ? `${before} ${after}` : before + after;
  const cursor = before.length + (before && after ? 1 : 0);
  return { text: joined, cursor: Math.min(cursor, joined.length) };
}

/** Where a "+short" being typed starts, and what's typed after the +. */
export function plusQuery(text: string, cursor: number): { start: number; query: string } | undefined {
  const m = /(^|\s)\+([\p{L}\p{N}_-]*)$/u.exec(text.slice(0, cursor));
  if (!m) return undefined;
  return { start: m.index + m[1].length, query: m[2] };
}

/** Projects for a "+" query: shorts that start with it, then shorts or names that contain it. */
export function matchProjects(projects: Iterable<Project>, query: string): Project[] {
  const q = query.toLowerCase();
  const score = (p: Project) => {
    const shorts = p.shorts.length ? p.shorts : p.short ? [p.short] : [];
    if (shorts.some((s) => s.toLowerCase().startsWith(q))) return 0;
    if (displayName(p).toLowerCase().startsWith(q) || p.name.toLowerCase().startsWith(q)) return 1;
    if (shorts.some((s) => s.toLowerCase().includes(q))) return 2;
    if (displayName(p).toLowerCase().includes(q) || p.name.toLowerCase().includes(q)) return 3;
    return -1;
  };
  return [...projects]
    .filter((p) => p.short)
    .map((p) => ({ p, s: score(p) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s || a.p.short!.localeCompare(b.p.short!))
    .map((x) => x.p);
}

/** The text after picking a project for the "+" being typed: "+Short ", with one space after. */
export function acceptProject(text: string, start: number, cursor: number, short: string): { text: string; cursor: number } {
  const next = text.charAt(cursor);
  const insert = `+${short}${next === " " ? "" : " "}`;
  const out = text.slice(0, start) + insert + text.slice(cursor);
  return { text: out, cursor: start + insert.length + (next === " " ? 1 : 0) };
}
