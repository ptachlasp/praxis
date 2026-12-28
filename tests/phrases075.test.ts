// How Praxis reads dates, spans and repeats typed in plain words (0.7.5).
// Each phrase is checked in four places: the edit window's When field (parseWhenRepeat), its
// Repeats field (parseRepeatWords), the typing hint on a task line, and Quick add.
// Today is Friday 6 November 2026.
import { describe, expect, it } from "vitest";
import { parseQuickAdd, suggestAt } from "../src/nl/suggest";
import { parseRepeatWords, parseWhenRepeat, repeatStart } from "../src/nl/when";
import { parseTaskLine } from "../src/task/parse";

const T = "2026-11-06";
const EVERY_WEEKDAY = "every monday every tuesday every wednesday every thursday every friday";

/** What a phrase comes to: "date[..end][ time[-end]] | repeat". */
const show = (sched?: { date: string; endDate?: string; start?: string; end?: string }, repeat?: string, until?: string) =>
  `${sched ? sched.date + (sched.endDate ? ".." + sched.endDate : "") + (sched.start ? " " + sched.start + (sched.end ? "-" + sched.end : "") : "") : "-"} | ${repeat ?? "-"}${until ? ` until ${until}` : ""}`;

/** The task line after typing the phrase and pressing Tab on the hint (if any). */
function afterHint(phrase: string): { title: string; result: string } {
  const line = `- [ ] Task ${phrase}`;
  const s = suggestAt(line, line.length, T);
  const done = s && s.kind !== "notice" ? line.slice(0, s.from) + s.insert : line;
  const t = parseTaskLine(done)!;
  return { title: t.title, result: show(t.scheduled, t.repeat, t.until) };
}

function everywhere(phrase: string, expected: string, typed = expected) {
  const w = parseWhenRepeat(phrase, T);
  expect(w ? show(w.when, w.repeat, w.until) : "✗", `edit window: ${phrase}`).toBe(expected);
  const h = afterHint(phrase);
  expect(h.title, `hint leaves a clean title: ${phrase}`).toBe("Task");
  expect(h.result, `hint: ${phrase}`).toBe(typed);
  const q = parseQuickAdd(`Task ${phrase}`, T)!;
  expect(q.title, `quick add title: ${phrase}`).toBe("Task");
  expect(show(q.scheduled, q.repeat, q.until), `quick add: ${phrase}`).toBe(typed);
}

const REPEATS: [string, string][] = [
  ["daily", "every day"], ["weekly", "every week"], ["fortnightly", "every 2 weeks"], ["biweekly", "every 2 weeks"],
  ["monthly", "every month"], ["quarterly", "every 3 months"], ["yearly", "every year"], ["annually", "every year"],
  ["every day", "every day"], ["every week", "every week"], ["every month", "every month"], ["every year", "every year"],
  ["every 2 days", "every 2 days"], ["every 10 days", "every 10 days"], ["every 2 weeks", "every 2 weeks"], ["every two weeks", "every 2 weeks"],
  ["every 6 weeks", "every 6 weeks"], ["every 3 months", "every 3 months"], ["every 2nd week", "every 2nd week"],
  ["every second week", "every second week"], ["every third month", "every third month"],
  ["every other day", "every other day"], ["every other week", "every other week"], ["every other month", "every other month"],
  ["every fortnight", "every 2 weeks"], ["every quarter", "every 3 months"],
  ["every 2 wks", "every 2 weeks"], ["every wk", "every week"], ["every other wk", "every other week"], ["every 3 mths", "every 3 months"], ["every yr", "every year"],
  ["every weekday", EVERY_WEEKDAY], ["every workday", EVERY_WEEKDAY], ["every working day", EVERY_WEEKDAY], ["weekdays", EVERY_WEEKDAY],
  ["every day except weekends", EVERY_WEEKDAY], ["every weekend", "every saturday every sunday"],
  ["every monday", "every monday"], ["every mon", "every monday"], ["every sat", "every saturday"], ["every tues", "every tuesday"],
  ["every mon and thu", "every monday every thursday"], ["every mon, wed and fri", "every monday every wednesday every friday"],
  ["every monday & thursday", "every monday every thursday"], ["every other monday", "every other monday"], ["every 2nd tuesday", "every 2nd tuesday"],
  ["each week", "every week"], ["each monday", "every monday"], ["on mondays", "every monday"], ["mondays and thursdays", "every monday every thursday"],
  ["once a week", "every week"], ["once a month", "every month"], ["once a fortnight", "every 2 weeks"], ["once a year", "every year"],
  ["weekly on mondays", "every monday"], ["every week on mon and thu", "every monday every thursday"],
  ["every 2 weeks on tuesday", "every other tuesday"], ["fortnightly on fri", "every other friday"], ["every 3 weeks on wed", "every 3rd wednesday"],
];

const SPANS: [string, string][] = [
  ["2026-11-07..2026-11-09", "2026-11-07..2026-11-09"], ["2026-11-07 to 2026-11-09", "2026-11-07..2026-11-09"], ["2026-11-07 - 2026-11-09", "2026-11-07..2026-11-09"],
  ["7-9 nov", "2026-11-07..2026-11-09"], ["7–9 november", "2026-11-07..2026-11-09"], ["7th-9th nov", "2026-11-07..2026-11-09"], ["7th to 9th nov", "2026-11-07..2026-11-09"],
  ["nov 7-9", "2026-11-07..2026-11-09"], ["november 7 to 9", "2026-11-07..2026-11-09"],
  ["7 nov - 9 nov", "2026-11-07..2026-11-09"], ["7 nov to 9 nov", "2026-11-07..2026-11-09"], ["7 nov until 9 nov", "2026-11-07..2026-11-09"],
  ["7 nov till 9 nov", "2026-11-07..2026-11-09"], ["7 nov through 9 nov", "2026-11-07..2026-11-09"], ["7 nov thru 9 nov", "2026-11-07..2026-11-09"],
  ["from 7 nov to 9 nov", "2026-11-07..2026-11-09"], ["between 7 and 9 nov", "2026-11-07..2026-11-09"],
  ["7/11 - 9/11", "2026-11-07..2026-11-09"], ["7/11/2026 to 9/11/2026", "2026-11-07..2026-11-09"],
  ["mon to fri", "2026-11-09..2026-11-13"], ["mon-fri", "2026-11-09..2026-11-13"], ["from mon to fri", "2026-11-09..2026-11-13"], ["between mon and fri", "2026-11-09..2026-11-13"],
  ["tomorrow to friday", "2026-11-07..2026-11-13"], ["from tomorrow until friday", "2026-11-07..2026-11-13"],
  ["until tue", "2026-11-06..2026-11-10"], ["till 20 nov", "2026-11-06..2026-11-20"], ["through wednesday", "2026-11-06..2026-11-11"],
  ["for a week", "2026-11-06..2026-11-13"], ["for 3 days", "2026-11-06..2026-11-08"], ["mon for a week", "2026-11-09..2026-11-16"],
  ["mon for 3 days", "2026-11-09..2026-11-11"], ["2026-11-07 for 3 days", "2026-11-07..2026-11-09"], ["tomorrow for a fortnight", "2026-11-07..2026-11-21"],
  ["this week", "2026-11-06..2026-11-08"], ["rest of the week", "2026-11-06..2026-11-08"], ["this weekend", "2026-11-07..2026-11-08"],
  ["the weekend", "2026-11-07..2026-11-08"], ["next weekend", "2026-11-14..2026-11-15"], ["all next week", "2026-11-09..2026-11-15"],
  ["this month", "2026-11-06..2026-11-30"], ["all next month", "2026-12-01..2026-12-31"],
  ["the next 3 days", "2026-11-06..2026-11-08"], ["over the next 3 days", "2026-11-06..2026-11-08"], ["next 2 weeks", "2026-11-06..2026-11-20"],
  ["w/c 9 nov", "2026-11-09..2026-11-15"], ["week commencing 9 nov", "2026-11-09..2026-11-15"], ["the week of 9 nov", "2026-11-09..2026-11-15"],
  // Unchanged on purpose: one date, the start.
  ["next week", "2026-11-09"], ["next month", "2026-12-01"],
];

const TOGETHER: [string, string][] = [
  ["2026-11-06 every 2 weeks", "2026-11-06 | every 2 weeks"], ["tomorrow every week", "2026-11-07 | every week"], ["fri weekly", "2026-11-06 | every week"],
  ["mon 2pm every week", "2026-11-09 14:00 | every week"], ["tomorrow at 2 every day", "2026-11-07 14:00 | every day"],
  ["every 2 weeks from mon", "2026-11-09 | every 2 weeks"], ["every two weeks from tomorrow", "2026-11-07 | every 2 weeks"],
  ["every other week starting fri", "2026-11-06 | every other week"], ["every other week from 2026-11-10", "2026-11-10 | every other week"],
  ["every day at 2pm", "2026-11-06 14:00 | every day"], ["daily at 9am", "2026-11-06 09:00 | every day"],
  ["every monday at 9am", "2026-11-09 09:00 | every monday"], ["on mondays at 10am", "2026-11-09 10:00 | every monday"],
  ["every fri 3-4pm", "2026-11-06 15:00-16:00 | every friday"], ["every weekday at 9am", `2026-11-06 09:00 | ${EVERY_WEEKDAY}`],
  ["every month on the 15th", "2026-11-15 | every month"], ["monthly on the 1st", "2026-12-01 | every month"],
  ["the 1st of every month", "2026-12-01 | every month"], ["on the 15th of each month", "2026-11-15 | every month"],
  ["every year on 5 dec", "2026-12-05 | every year"],
];

/** 0.7.6: a repeat with a length or an end date, in any order. Lengths are counted exactly. */
const WITH_END: [string, string][] = [
  ["every day for 2 weeks", "2026-11-06 | every day until 2026-11-19"],
  ["every day for 2 weeks at 2-3", "2026-11-06 14:00-15:00 | every day until 2026-11-19"],
  ["for 2 weeks every day at 2-3", "2026-11-06 14:00-15:00 | every day until 2026-11-19"],
  ["every day at 2-3 for 2 weeks", "2026-11-06 14:00-15:00 | every day until 2026-11-19"],
  ["daily for 10 days", "2026-11-06 | every day until 2026-11-15"],
  ["every day for 3 days", "2026-11-06 | every day until 2026-11-08"],
  ["every day for a week", "2026-11-06 | every day until 2026-11-12"],
  ["every day for a fortnight", "2026-11-06 | every day until 2026-11-19"],
  ["every monday for a month", "2026-11-09 | every monday until 2026-12-08"],
  ["every monday for 4 weeks", "2026-11-09 | every monday until 2026-12-06"],
  ["weekly for 3 months", "2026-11-06 | every week until 2027-02-05"],
  ["every weekday for 2 weeks at 9am", `2026-11-06 09:00 | ${EVERY_WEEKDAY} until 2026-11-19`],
  ["tomorrow every day for 3 days", "2026-11-07 | every day until 2026-11-09"],
  ["every day for 3 days from mon", "2026-11-09 | every day until 2026-11-11"],
  ["for a week every day at 9am", "2026-11-06 09:00 | every day until 2026-11-12"],
  ["every day until 2026-11-19", "2026-11-06 | every day until 2026-11-19"],
  ["every day until fri", "2026-11-06 | every day until 2026-11-13"],
  ["every day at 2pm until 20 nov", "2026-11-06 14:00 | every day until 2026-11-20"],
  ["every monday at 9 until 2026-12-20", "2026-11-09 09:00 | every monday until 2026-12-20"],
];

describe("plain-word dates, spans and repeats (0.7.5)", () => {
  it.each(REPEATS)("repeat: %s", (phrase, repeat) => {
    expect(parseRepeatWords(phrase), `Repeats field: ${phrase}`).toBe(repeat);
    // On a task line and in Quick add, a repeat on named days brings its first one (0.8.21).
    everywhere(phrase, `- | ${repeat}`, `${repeatStart(repeat, T) ?? "-"} | ${repeat}`);
  });
  it.each(SPANS)("span: %s", (phrase, span) => everywhere(phrase, `${span} | -`));
  it.each(TOGETHER)("date and repeat: %s", (phrase, expected) => everywhere(phrase, expected));
  it.each(WITH_END)("repeat with an end: %s", (phrase, expected) => everywhere(phrase, expected));
});
