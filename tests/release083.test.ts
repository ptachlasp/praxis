import { afterEach, describe, expect, it } from "vitest";
import { agendaBand, agendaColumns } from "../src/calendar/agenda";
import { firstShownWeek, rangeFor } from "../src/calendar/layout";
import { setLocale, showHour, showTime, startOfWeek, weekOrder } from "../src/task/datetime";
import { parseDateWords, parseWhen } from "../src/nl/when";

const reset = () => setLocale({ weekStart: 1, clock12: false, monthFirst: false });
afterEach(reset);

describe("0.8.3 narrow agenda", () => {
  it("is one column below 760px, sides off unless switched on there", () => {
    expect(agendaColumns(600, true, true)).toEqual({ picker: false, side: false, column: false, stacked: true });
    expect(agendaColumns(600, true, true, false, { picker: false, side: true })).toMatchObject({ side: true, column: true, stacked: true });
    expect(agendaColumns(600, null, null, true).column).toBe(true);
  });
  it("keeps the wide choices from 760px", () => {
    expect(agendaColumns(800, true, null)).toMatchObject({ picker: true, side: false, stacked: false });
    expect(agendaColumns(1200, null, null)).toMatchObject({ picker: true, side: true, stacked: false });
    expect([agendaBand(500), agendaBand(800), agendaBand(1100)]).toEqual(["narrow", "mid", "wide"]);
  });
});

describe("0.8.3 locale", () => {
  it("starts weeks on Monday by default and on Sunday when set", () => {
    expect(startOfWeek("2026-11-18")).toBe("2026-11-16");
    setLocale({ weekStart: 0 });
    expect(startOfWeek("2026-11-18")).toBe("2026-11-15");
    expect(startOfWeek("2026-11-15")).toBe("2026-11-15");
    expect(rangeFor("week", "2026-11-18").days[0]).toBe("2026-11-15");
    expect(weekOrder(["S", "M", "T", "W", "T", "F", "S"]).join("")).toBe("SMTWTFS");
    reset();
    expect(weekOrder(["S", "M", "T", "W", "T", "F", "S"]).join("")).toBe("MTWTFSS");
  });
  it("skips a 1st in the last two columns on phones, whichever day starts the week", () => {
    // 1 Nov 2026 is a Sunday: last column with Monday start, first with Sunday start.
    expect(firstShownWeek("2026-11-01", true)).toBe("2026-11-02");
    setLocale({ weekStart: 0 });
    expect(firstShownWeek("2026-11-01", true)).toBe("2026-11-01");
  });
  it("reads week words by the week start", () => {
    setLocale({ weekStart: 0 });
    expect(parseDateWords("next week", "2026-11-18")).toBe("2026-11-22");
    expect(parseDateWords("next monday", "2026-11-18")).toBe("2026-11-23");
    expect(parseWhen("this weekend", "2026-11-18")).toMatchObject({ date: "2026-11-21", endDate: "2026-11-22" });
    expect(parseWhen("next weekend", "2026-11-18")).toMatchObject({ date: "2026-11-28", endDate: "2026-11-29" });
  });
  it("shows 12-hour times only when asked", () => {
    expect(showTime("14:30")).toBe("14:30");
    expect(showHour(9)).toBe("09:00");
    setLocale({ clock12: true });
    expect(showTime("14:30")).toBe("2:30 pm");
    expect(showTime(0)).toBe("12 am");
    expect(showTime("12:05")).toBe("12:05 pm");
    expect(showHour(9)).toBe("9 am");
  });
  it("reads 11/12 day first, or month first when set", () => {
    expect(parseDateWords("11/12/2026", "2026-11-18")).toBe("2026-12-11");
    setLocale({ monthFirst: true });
    expect(parseDateWords("11/12/2026", "2026-11-18")).toBe("2026-11-12");
  });
});
