import { describe, expect, it } from "vitest";
import { parseTaskLine } from "../src/task/parse";
import { suggestAt } from "../src/nl/suggest";
import { parseRepeatWords, parseWhen } from "../src/nl/when";
import { formatTaskLine } from "../src/task/format";
import { updateTaskLine } from "../src/task/update";
import {
  completeOccurrence,
  deleteOccurrence,
  editOccurrence,
  nextOccurrence,
  occurrencesAfter,
  toggleTaskLine,
} from "../src/task/recurrence";

// 2026-11-02 is a Monday.
const weekly = "- [ ] Team meeting +Lab 2026-11-02 10:00-11:00 every week";

describe("until and skip", () => {
  it("reads them after a repeat", () => {
    const t = parseTaskLine(`${weekly} until 2026-12-21 skip 2026-11-16, 2026-11-09 #work`)!;
    expect(t.title).toBe("Team meeting");
    expect(t.repeat).toBe("every week");
    expect(t.until).toBe("2026-12-21");
    expect(t.skip).toEqual(["2026-11-09", "2026-11-16"]);
    expect(t.tags).toEqual(["work"]);
  });

  it("leaves them in the title without a repeat", () => {
    const t = parseTaskLine("- [ ] Wait until 2026-11-20")!;
    expect(t.until).toBeUndefined();
    expect(t.title).toBe("Wait until");
    expect(t.scheduled?.date).toBe("2026-11-20");
    expect(parseTaskLine("- [ ] Ask Sam to skip 2026-11-20")!.skip).toBeUndefined();
  });

  it("writes them in order after the repeat", () => {
    expect(updateTaskLine(`${weekly} p2`, { skip: ["2026-11-16", "2026-11-09"], until: "2026-12-21" })).toBe(
      `${weekly} until 2026-12-21 skip 2026-11-09, 2026-11-16 p2`,
    );
    expect(updateTaskLine(`${weekly} skip 2026-11-09`, { skip: [] })).toBe(weekly);
    expect(updateTaskLine(`${weekly} until 2026-12-21 skip 2026-11-09`, { repeat: null })).toBe(
      "- [ ] Team meeting +Lab 2026-11-02 10:00-11:00",
    );
    expect(formatTaskLine({ title: "a", repeat: "every day", until: "2026-12-01", skip: ["2026-11-03"] })).toBe(
      "- [ ] a every day until 2026-12-01 skip 2026-11-03",
    );
  });

  it("leaves skipped dates out and stops at until", () => {
    const limits = { until: "2026-11-30", skip: ["2026-11-09"] };
    expect(nextOccurrence("every week", "2026-11-02", limits)).toBe("2026-11-16");
    expect(occurrencesAfter("every week", "2026-11-02", "2026-12-31", limits)).toEqual(["2026-11-16", "2026-11-23", "2026-11-30"]);
    expect(nextOccurrence("every week", "2026-11-30", limits)).toBeUndefined();
  });

  it("ticking jumps over skipped dates, drops old skips and stops at until", () => {
    const opts = { today: "2026-11-02", linkDates: false };
    expect(toggleTaskLine(`${weekly} skip 2026-11-09, 2026-11-23`, opts)).toEqual([
      `- [x] Team meeting +Lab 2026-11-02 10:00-11:00 every week skip 2026-11-09, 2026-11-23 ✓2026-11-02`,
      `- [ ] Team meeting +Lab 2026-11-16 10:00-11:00 every week skip 2026-11-23`,
    ]);
    expect(toggleTaskLine(`${weekly} until 2026-11-08`, opts)).toEqual([
      `- [x] Team meeting +Lab 2026-11-02 10:00-11:00 every week until 2026-11-08 ✓2026-11-02`,
    ]);
  });
});

describe("editing one occurrence", () => {
  const moveTo = (date: string) => ({ scheduled: { date, start: "14:00", end: "15:00" } });

  it("this task only: a one-off line below and a skip", () => {
    expect(editOccurrence(weekly, "2026-11-09", moveTo("2026-11-10"), "this")).toEqual([
      `${weekly} skip 2026-11-09`,
      "- [ ] Team meeting +Lab 2026-11-10 14:00-15:00",
    ]);
  });

  it("this task only, on the line's own date: the series moves on", () => {
    expect(editOccurrence(`${weekly} skip 2026-11-09 ^abc`, "2026-11-02", { title: "Team meeting (online)" }, "this")).toEqual([
      "- [ ] Team meeting +Lab 2026-11-16 10:00-11:00 every week ^abc",
      "- [ ] Team meeting (online) +Lab 2026-11-02 10:00-11:00",
    ]);
  });

  it("this and following: until on the original, a new repeating line from the new date", () => {
    expect(editOccurrence(`${weekly} skip 2026-11-09, 2026-11-30`, "2026-11-16", moveTo("2026-11-17"), "following")).toEqual([
      `${weekly} until 2026-11-15 skip 2026-11-09`,
      "- [ ] Team meeting +Lab 2026-11-17 14:00-15:00 every week skip 2026-11-30",
    ]);
  });

  it("this and following from the first one changes everything", () => {
    expect(editOccurrence(weekly, "2026-11-02", { title: "Lab meeting" }, "following")).toEqual([
      "- [ ] Lab meeting +Lab 2026-11-02 10:00-11:00 every week",
    ]);
  });

  it("all: the original moves by the same amount, skips too", () => {
    expect(editOccurrence(`${weekly} skip 2026-11-23`, "2026-11-16", moveTo("2026-11-17"), "all")).toEqual([
      "- [ ] Team meeting +Lab 2026-11-03 14:00-15:00 every week skip 2026-11-24",
    ]);
    expect(editOccurrence(weekly, "2026-11-16", { priority: 1 }, "all")).toEqual([`${weekly} p1`]);
  });

  it("deleting", () => {
    expect(deleteOccurrence(weekly, "2026-11-09", "this")).toEqual([`${weekly} skip 2026-11-09`]);
    expect(deleteOccurrence(weekly, "2026-11-09", "following")).toEqual([`${weekly} until 2026-11-08`]);
    expect(deleteOccurrence(weekly, "2026-11-02", "following")).toEqual([]);
    expect(deleteOccurrence(weekly, "2026-11-09", "all")).toEqual([]);
    expect(deleteOccurrence(`${weekly} until 2026-11-02`, "2026-11-02", "this")).toEqual([]);
  });

  it("ticking a later occurrence", () => {
    expect(completeOccurrence(weekly, "2026-11-09", { today: "2026-11-06", linkDates: false })).toEqual([
      `${weekly} skip 2026-11-09`,
      "- [x] Team meeting +Lab 2026-11-09 10:00-11:00 ✓2026-11-06",
    ]);
  });

  it("works for spans and deadlines", () => {
    const span = "- [ ] Field trip 2026-11-02..2026-11-04 {2026-11-05} every 2 weeks";
    expect(editOccurrence(span, "2026-11-16", { scheduled: { date: "2026-11-17", endDate: "2026-11-19" }, deadline: { date: "2026-11-20" } }, "this")).toEqual([
      `${span} skip 2026-11-16`,
      "- [ ] Field trip 2026-11-17..2026-11-19 {2026-11-20}",
    ]);
  });
});

describe("lengths and hints (0.7.5)", () => {
  const T = "2026-11-06";
  const at = (line: string, cursor = line.length) => suggestAt(line, cursor, T);

  it("counts days inclusively, weeks to the same weekday", () => {
    expect(parseWhen("mon for 3 days", T)).toEqual({ date: "2026-11-09", endDate: "2026-11-11" });
    expect(parseWhen("mon for 1 day", T)).toEqual({ date: "2026-11-09" });
    expect(parseWhen("mon for a week", T)).toEqual({ date: "2026-11-09", endDate: "2026-11-16" });
  });

  it("offers a span for a length wherever the date is", () => {
    expect(at("- [ ] Trip [[2026-11-09]] for a week")).toMatchObject({ from: 11, insert: "[[2026-11-09]]..[[2026-11-16]]" });
    expect(at("- [ ] Trip 2026-11-09 +Lab for a week")).toMatchObject({ from: 11, insert: "2026-11-09..2026-11-16 +Lab" });
    expect(at("- [ ] Trip 2026-11-09 #x for 14 days")).toMatchObject({ insert: "2026-11-09..2026-11-22 #x" });
    expect(at("- [ ] Trip for 2 weeks")).toMatchObject({ from: 11, insert: "2026-11-06..2026-11-20" });
  });

  it("offers hints before trailing metadata, not inside the title", () => {
    const line = "- [ ] Trip tue +Lab #x";
    expect(at(line, line.indexOf("tue") + 3)).toMatchObject({ from: 11, to: 14, insert: "2026-11-10" });
    const deadline = "- [ ] Trip 2026-11-09 +Lab {fri}";
    expect(at(deadline, deadline.indexOf("09") + 2)).toBeUndefined();
    expect(at("- [ ] Call tomorrow about it", "- [ ] Call tomorrow".length)).toBeUndefined();
    expect(at("- [ ] Trip fr +Lab", "- [ ] Trip fr".length)).toBeUndefined();
  });
});

import { monthInView, monthWindow, topWeekFor } from "../src/calendar/layout";

describe("endless month", () => {
  it("draws the month's weeks with some either side", () => {
    // November 2026: Mon 26 Oct to Sun 6 Dec is 6 weeks.
    expect(monthWindow("2026-11-15")).toEqual({ start: "2026-09-14", weeks: 18 });
  });

  it("puts the month's first week at the top, unless the date would be out of sight", () => {
    const start = "2026-09-14";
    expect(topWeekFor(start, "2026-11-15", 5)).toBe(6);
    // Mon 30 Nov is in the sixth week of November: it goes on the last visible row.
    expect(topWeekFor(start, "2026-11-30", 5)).toBe(7);
  });

  it("names the month with the most days in view", () => {
    expect(monthInView("2026-09-14", 6, 10)).toBe("2026-11");
    expect(monthInView("2026-09-14", 9, 13)).toBe("2026-12");
  });
});

import { swipeStep } from "../src/ui/swipe";

describe("phone pickers", () => {
  it("steps with a vertical swipe, not a tap or a sideways drag", () => {
    expect(swipeStep(0, -30, 0, 3)).toBe(1);
    expect(swipeStep(2, 40, 2, 3)).toBe(1);
    expect(swipeStep(0, -10, 0, 3)).toBeUndefined();
    expect(swipeStep(50, -30, 0, 3)).toBeUndefined();
    expect(swipeStep(0, -30, 2, 3)).toBeUndefined();
    expect(swipeStep(0, 30, 0, 3)).toBeUndefined();
  });
});

describe("hints and bare hours (0.7.5, second round)", () => {
  const T = "2026-11-06";
  const at = (line: string, cursor = line.length) => suggestAt(line, cursor, T);

  it("reads hours without am/pm as the working day: 8–11 morning, 12–7 afternoon", () => {
    expect(parseWhen("at 9", T)).toEqual({ date: T, start: "09:00" });
    expect(parseWhen("at 2", T)).toEqual({ date: T, start: "14:00" });
    expect(parseWhen("at 12", T)).toEqual({ date: T, start: "12:00" });
    expect(parseWhen("at 2-3", T)).toEqual({ date: T, start: "14:00", end: "15:00" });
    expect(parseWhen("fri 11-1", T)).toEqual({ date: T, start: "11:00", end: "13:00" });
    expect(parseWhen("fri at 7-9", T)).toEqual({ date: T, start: "19:00", end: "21:00" });
    expect(parseWhen("fri 9-5", T)).toEqual({ date: T, start: "09:00", end: "17:00" });
    expect(parseWhen("at 2:30", T)).toEqual({ date: T, start: "14:30" });
    expect(parseWhen("at 02:30", T)).toEqual({ date: T, start: "02:30" });
    expect(parseWhen("at 9am", T)).toEqual({ date: T, start: "09:00" });
    // Without "at" or a date, numbers stay text ("chapters 2-3").
    expect(parseWhen("2-3", T)).toBeUndefined();
    expect(at("- [ ] Read chapters 2-3")).toBeUndefined();
  });

  it("puts a time on the date already on the line, and offers nothing after a span", () => {
    expect(at("- [ ] Workshop 2026-11-07 +Lab at 2-3pm")).toMatchObject({ from: 15, insert: "2026-11-07 14:00-15:00 +Lab" });
    expect(at("- [ ] Workshop 2026-11-07..2026-11-09 at 2-3pm")).toMatchObject({ kind: "notice", label: 'Spans can\'t have a time. For timed recurring tasks, try "every day at [time]"' });
  });

  it("still offers the hint after one space", () => {
    const line = "- [ ] Call the office tomorrow ";
    expect(at(line)).toMatchObject({ insert: "2026-11-07", to: line.length - 1 });
  });

  it("works mid-line when what follows is left of the old date", () => {
    const line = "- [ ] Meeting fri 14:00-15:00 +Lab";
    expect(at(line, line.indexOf("fri") + 3)).toMatchObject({ insert: "2026-11-06" });
    const two = "- [ ] Meeting tue 2026-11-03 #x";
    expect(at(two, two.indexOf("tue") + 3)).toMatchObject({ insert: "2026-11-10" });
    expect(at("- [ ] Call tomorrow about it", "- [ ] Call tomorrow".length)).toBeUndefined();
  });
});

describe("short day names in repeats (0.7.5)", () => {
  it("spells them out", () => {
    expect(parseRepeatWords("every sat")).toBe("every saturday");
    expect(parseRepeatWords("every sat and sun")).toBe("every saturday every sunday");
    expect(parseRepeatWords("every tues, thurs")).toBe("every tuesday every thursday");
    expect(parseRepeatWords("every other fri")).toBe("every other friday");
    expect(suggestAt("- [ ] Clean every sat", 21, "2026-11-06")).toMatchObject({ kind: "when", insert: "2026-11-07 every saturday" });
  });

  it("a timed daily task, as the span message suggests", () => {
    const line = "- [ ] Stretch every day at 2pm";
    const s = suggestAt(line, line.length, "2026-11-06")!;
    const done = line.slice(0, s.from) + s.insert;
    expect(parseTaskLine(done)).toMatchObject({ title: "Stretch", repeat: "every day", scheduled: { date: "2026-11-06", start: "14:00" } });
  });
});
