import { describe, expect, it } from "vitest";
import { readToken, tokenJustTyped, trailingTokens } from "../src/nl/titleTokens";
import { finishWord, suggestAt, suggestTyping, convertOnLeave } from "../src/nl/suggest";
import { fieldHint } from "../src/nl/fieldSuggest";
import { dayOn, postponeDayPatch } from "../src/task/postpone";
import { shiftMonth } from "../src/ui/datePicker";

const TODAY = "2026-11-15"; // a Sunday

describe("0.8.1: markers typed in the edit window's title", () => {
  it("reads p1–p3, +Short and a one-day {deadline}", () => {
    expect(readToken("p1", TODAY)).toEqual({ kind: "priority", value: 1 });
    expect(readToken("P3", TODAY)).toEqual({ kind: "priority", value: 3 });
    expect(readToken("+HQ", TODAY)).toEqual({ kind: "project", value: "HQ" });
    expect(readToken("{fri}", TODAY)).toEqual({ kind: "deadline", value: "fri" });
    expect(readToken("{15 dec 5pm}", TODAY)).toEqual({ kind: "deadline", value: "15 dec 5pm" });
    for (const w of ["p4", "p12", "+", "+1x", "{mon to fri}", "{nonsense}", "emails"]) expect(readToken(w, TODAY)).toBeUndefined();
  });

  it("takes a marker once the space after it is typed at the end", () => {
    expect(tokenJustTyped("Check HQ emails p1 ", 19, TODAY)).toEqual({ token: { kind: "priority", value: 1 }, text: "Check HQ emails ", cursor: 16 });
    expect(tokenJustTyped("Check +HQ ", 10, TODAY)?.token).toEqual({ kind: "project", value: "HQ" });
    expect(tokenJustTyped("Report {15 dec} ", 16, TODAY)).toMatchObject({ token: { kind: "deadline", value: "15 dec" }, text: "Report " });
  });

  it("leaves markers alone before the space, mid-title, or on their own", () => {
    expect(tokenJustTyped("Check emails p1", 15, TODAY)).toBeUndefined();
    expect(tokenJustTyped("Check +HQ emails", 10, TODAY)).toBeUndefined();
    expect(tokenJustTyped("p1 ", 3, TODAY)).toBeUndefined();
    expect(tokenJustTyped("Read chapter ", 13, TODAY)).toBeUndefined();
  });

  it("reads markers left at the end when saving, keeping a title", () => {
    expect(trailingTokens("Check HQ emails +HQ p2", TODAY)).toEqual({
      title: "Check HQ emails",
      tokens: [{ kind: "project", value: "HQ" }, { kind: "priority", value: 2 }],
    });
    expect(trailingTokens("Ask +HQ about the forms", TODAY)).toEqual({ title: "Ask +HQ about the forms", tokens: [] });
    expect(trailingTokens("p1", TODAY)).toEqual({ title: "p1", tokens: [] });
  });
});

describe("0.8.1: postpone a day", () => {
  it("today or overdue goes to tomorrow, later days move one on", () => {
    expect(dayOn("2026-11-10", TODAY)).toBe("2026-11-16");
    expect(dayOn(TODAY, TODAY)).toBe("2026-11-16");
    expect(dayOn("2026-11-16", TODAY)).toBe("2026-11-17");
    expect(dayOn("2026-11-20", TODAY)).toBe("2026-11-21");
  });

  it("moves the date, keeping times and a span's length", () => {
    expect(postponeDayPatch({ scheduled: { date: "2026-11-16", start: "08:00", end: "08:30" } }, TODAY)).toEqual({
      scheduled: { date: "2026-11-17", start: "08:00", end: "08:30" },
    });
    expect(postponeDayPatch({ scheduled: { date: "2026-11-17", endDate: "2026-11-19" } }, TODAY)).toEqual({
      scheduled: { date: "2026-11-18", endDate: "2026-11-20" },
    });
  });

  it("moves the deadline for a deadline-only task or a deadline row", () => {
    expect(postponeDayPatch({ deadline: { date: "2026-11-18" } }, TODAY)).toEqual({ deadline: { date: "2026-11-19" } });
    expect(postponeDayPatch({ deadline: { date: "2026-11-01", time: "17:00" } }, TODAY)).toEqual({ deadline: { date: "2026-11-16", time: "17:00" } });
    expect(postponeDayPatch({ scheduled: { date: "2026-11-16" }, deadline: { date: "2026-11-18" } }, TODAY, { deadline: true })).toEqual({ deadline: { date: "2026-11-19" } });
    expect(postponeDayPatch({ scheduled: { date: "2026-11-16" }, deadline: { date: "2026-11-18" } }, TODAY)).toEqual({ scheduled: { date: "2026-11-17" } });
  });

  it("counts from a later occurrence, and gives an undated task tomorrow", () => {
    expect(postponeDayPatch({ scheduled: { date: "2026-11-10", start: "08:00" } }, TODAY, { occurrence: "2026-11-18" })).toEqual({
      scheduled: { date: "2026-11-19", start: "08:00" },
    });
    expect(postponeDayPatch({}, TODAY)).toEqual({ scheduled: { date: "2026-11-16" } });
  });
});

describe("0.8.1: the hint while a day or month is being typed", () => {
  const hint = (w: string) => {
    const line = `- [ ] Check HQ emails ${w}`;
    return suggestTyping(line, line.length, TODAY);
  };

  it("finishes weekdays from three letters", () => {
    for (const w of ["Wed", "Wedn", "Wedne", "Wednes", "Wednesd", "Wednesda", "Wednesday"]) expect(hint(w)?.insert, w).toBe("2026-11-18");
    for (const w of ["Tues", "Tuesd", "Tuesda"]) expect(hint(w)?.insert, w).toBe("2026-11-17");
    for (const w of ["Frid", "Frida"]) expect(hint(w)?.insert, w).toBe("2026-11-20");
    for (const w of ["Mond", "Thursd"]) expect(hint(w)?.insert, w).toMatch(/^2026-11-1[69]$/);
  });

  it("replaces only what was typed", () => {
    const line = "- [ ] Check HQ emails Wedn";
    const s = suggestTyping(line, line.length, TODAY)!;
    expect(line.slice(s.from, s.to)).toBe("Wedn");
  });

  it("finishes tomorrow from four letters and months after a day number", () => {
    expect(hint("tomo")?.insert).toBe("2026-11-16");
    expect(hint("tom")).toBeUndefined();
    expect(hint("15 dece")?.insert).toBe("2026-12-15");
    expect(hint("next wedn")?.insert).toBe("2026-11-18");
  });

  it("works in the windows' text boxes too", () => {
    expect(fieldHint("Check emails Wedne", 18, TODAY, false)?.insert).toBe("2026-11-18");
  });

  it("is only for the live hint: suggestAt and leaving the line are unchanged", () => {
    expect(suggestAt("- [ ] Check HQ emails Wedn", 26, TODAY)).toBeUndefined();
    expect(convertOnLeave("- [ ] Call Tomo", TODAY, false)).toBeUndefined();
    expect(convertOnLeave("- [ ] Check emails Wedn", TODAY, false)).toBeUndefined();
  });

  it("needs one clear word", () => {
    expect(finishWord("ma")).toBeUndefined();
    expect(finishWord("mar")).toBe("march");
    expect(finishWord("Satu")).toBe("saturday");
    expect(finishWord("friday")).toBeUndefined();
    expect(finishWord("to")).toBeUndefined();
  });
});

describe("0.8.1: date picker months", () => {
  it("moves by whole months from the 1st", () => {
    expect(shiftMonth("2026-11-15", 1)).toBe("2026-12-01");
    expect(shiftMonth("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftMonth("2026-03-31", -1)).toBe("2026-02-01");
  });
});

import { phoneMonthChips } from "../src/calendar/layout";
import type { CalEvent } from "../src/calendar/events";

describe("0.8.1: the phone month with titles", () => {
  const task = (title: string) => ({ title }) as any;
  const ev = (t: any, date: string, endDate = date, kind: CalEvent["kind"] = "allday", start?: number): CalEvent =>
    ({ key: `${t.title}-${kind}-${date}`, task: t, kind, date, endDate, start, ghost: false, closed: false }) as CalEvent;
  const DAYS = Array.from({ length: 14 }, (_, i) => `2026-11-${String(i + 2).padStart(2, "0")}`);

  it("gives every task a chip, single days included", () => {
    const { chips } = phoneMonthChips(DAYS, [ev(task("a"), "2026-11-03"), ev(task("b"), "2026-11-03", "2026-11-04")]);
    expect(chips.map((c) => [c.event.task.title, c.col, c.span, c.lane])).toEqual([["b", 1, 2, 0], ["a", 1, 1, 1]]);
  });

  it("puts spans first, then all-day, then by time", () => {
    const evs = [ev(task("late"), "2026-11-04", undefined, "timed", 900), ev(task("early"), "2026-11-04", undefined, "timed", 480), ev(task("allday"), "2026-11-04"), ev(task("span"), "2026-11-03", "2026-11-05")];
    const { chips } = phoneMonthChips(DAYS, evs);
    expect(chips.filter((c) => c.col <= 2 && c.col + c.span > 2).sort((a, b) => a.lane - b.lane).map((c) => c.event.task.title)).toEqual(["span", "allday", "early", "late"]);
  });

  it("splits a span at the week's end", () => {
    const { chips } = phoneMonthChips(DAYS, [ev(task("long"), "2026-11-06", "2026-11-11")]);
    expect(chips.map(({ row, col, span, startsHere, endsHere }) => ({ row, col, span, startsHere, endsHere }))).toEqual([
      { row: 0, col: 4, span: 3, startsHere: true, endsHere: false },
      { row: 1, col: 0, span: 3, startsHere: false, endsHere: true },
    ]);
  });

  it("shows four a day and counts the rest", () => {
    const evs = [1, 2, 3, 4, 5, 6].map((n) => ev(task(`t${n}`), "2026-11-10", undefined, "timed", n * 60));
    const { chips, hidden } = phoneMonthChips(DAYS, evs, 4);
    expect(chips.map((c) => c.event.task.title)).toEqual(["t1", "t2", "t3", "t4"]);
    expect(hidden.get("2026-11-10")).toBe(2);
  });

  it("leaves out a deadline where the task already has a chip that day", () => {
    const t = task("story");
    const { chips } = phoneMonthChips(DAYS, [ev(t, "2026-11-05"), ev(t, "2026-11-05", undefined, "deadline"), ev(task("forms"), "2026-11-06", undefined, "deadline")]);
    expect(chips.map((c) => `${c.event.task.title}:${c.event.kind}`)).toEqual(["story:allday", "forms:deadline"]);
  });
});
