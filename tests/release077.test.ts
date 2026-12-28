// 0.7.7: a repeat, a time and dates are read in any order. Every order of the same parts gives the
// same task, in the edit window (parseWhenRepeat), the typing hint and Quick add.
// Today is Friday 6 November 2026.
import { describe, expect, it } from "vitest";
import { parseQuickAdd, suggestAt } from "../src/nl/suggest";
import { parseWhenRepeat } from "../src/nl/when";
import { parseTaskLine } from "../src/task/parse";

const T = "2026-11-06";
const WEEKDAYS = "every monday every tuesday every wednesday every thursday every friday";

const show = (s?: { date: string; endDate?: string; start?: string; end?: string }, repeat?: string, until?: string) =>
  `${s ? s.date + (s.endDate ? ".." + s.endDate : "") + (s.start ? " " + s.start + (s.end ? "-" + s.end : "") : "") : "-"} | ${repeat ?? "-"}${until ? ` until ${until}` : ""}`;

function everywhere(phrase: string, expected: string) {
  const w = parseWhenRepeat(phrase, T);
  expect(w ? show(w.when, w.repeat, w.until) : "✗", `edit window: ${phrase}`).toBe(expected);
  const line = `- [ ] Task ${phrase}`;
  const s = suggestAt(line, line.length, T);
  const t = parseTaskLine(s && s.kind !== "notice" ? line.slice(0, s.from) + s.insert : line)!;
  expect(t.title, `hint leaves a clean title: ${phrase}`).toBe("Task");
  expect(show(t.scheduled, t.repeat, t.until), `hint: ${phrase}`).toBe(expected);
  const q = parseQuickAdd(`Task ${phrase}`, T)!;
  expect(q.title, `quick add title: ${phrase}`).toBe("Task");
  expect(show(q.scheduled, q.repeat, q.until), `quick add: ${phrase}`).toBe(expected);
}

function orders<X>(xs: X[]): X[][] {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map((rest) => [x, ...rest]));
}

/** Parts, and what every order of them should come to. */
const CASES: [string[], string][] = [
  // A range.
  [["every day", "at 3", "from 9 nov to 20 nov"], "2026-11-09 15:00 | every day until 2026-11-20"],
  [["every other day", "at 3", "from 9 nov to 20 nov"], "2026-11-09 15:00 | every other day until 2026-11-20"],
  [["every day", "at 2-3", "from mon to fri"], "2026-11-09 14:00-15:00 | every day until 2026-11-13"],
  [["every day", "at 9am", "9-20 nov"], "2026-11-09 09:00 | every day until 2026-11-20"],
  [["every other day", "9 nov to 20 nov"], "2026-11-09 | every other day until 2026-11-20"],
  // A start and an end, said apart.
  [["every day", "at 3", "from 9 nov", "until 20 nov"], "2026-11-09 15:00 | every day until 2026-11-20"],
  [["weekdays", "at 9am", "from mon", "until 27 nov"], `2026-11-09 09:00 | ${WEEKDAYS} until 2026-11-27`],
  // A start and a length (counted exactly).
  [["every day", "at 3", "from 9 nov", "for 2 weeks"], "2026-11-09 15:00 | every day until 2026-11-22"],
  // An end only: from today.
  [["every day", "14:00-15:00", "until 2026-11-10"], "2026-11-06 14:00-15:00 | every day until 2026-11-10"],
  [["every day", "at 2-3", "until 10 nov"], "2026-11-06 14:00-15:00 | every day until 2026-11-10"],
  [["every other day", "until 20 nov"], "2026-11-06 | every other day until 2026-11-20"],
];

describe("a repeat, a time and dates in any order (0.7.7)", () => {
  for (const [parts, expected] of CASES) {
    it.each(orders(parts).map((o) => [o.join(" ")]))(`%s`, (phrase) => everywhere(phrase, expected));
  }

  it("a bare hour next to the dates", () => {
    for (const phrase of ["every day from mon to fri 2-3", "every day 2-3 from mon to fri", "from mon to fri 2-3 every day", "2-3 from mon to fri every day"]) {
      everywhere(phrase, "2026-11-09 14:00-15:00 | every day until 2026-11-13");
    }
  });

  it("the line from the bug report: the hint rewrites it", () => {
    const line = "- [ ] Testing task +Admin every day until 2026-11-10 14:00-15:00";
    const s = suggestAt(line, line.length, T)!;
    expect(line.slice(0, s.from) + s.insert).toBe("- [ ] Testing task +Admin 2026-11-06 14:00-15:00 every day until 2026-11-10");
  });

  it("the rewritten line only gets a ✓", () => {
    const line = "- [ ] Testing task +Admin 2026-11-06 14:00-15:00 every day until 2026-11-10";
    expect(suggestAt(line, line.length, T)?.label.startsWith("✓")).toBe(true);
  });

  it("left alone: a bare hour with no date, two ends, two times, an end before the start", () => {
    for (const phrase of ["every day 3", "every day until fri for 2 weeks", "every day at 3 at 4", "every day from 2026-11-20 until 2026-11-09"]) {
      const w = parseWhenRepeat(phrase, T);
      expect(w?.repeat && w.when, phrase).toBeFalsy();
    }
  });

  it("title words stay in the title", () => {
    const q = parseQuickAdd("Read chapters 2-3 every day from mon to fri", T)!;
    expect(q.title).toBe("Read chapters 2-3");
    expect(show(q.scheduled, q.repeat, q.until)).toBe("2026-11-09 | every day until 2026-11-13");
  });
});
