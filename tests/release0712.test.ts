import { describe, expect, it } from "vitest";
import { agendaColumns } from "../src/calendar/agenda";

describe("0.7.12 agenda columns", () => {
  it("shows both side columns from 1000px until a pill is clicked", () => {
    expect(agendaColumns(1200, null, null)).toMatchObject({ picker: true, side: true, column: true });
    expect(agendaColumns(1000, null, null)).toMatchObject({ picker: true, side: true, column: true });
    expect(agendaColumns(999, null, null)).toMatchObject({ picker: false, side: false, column: false });
  });
  it("keeps a pill's choice at any width", () => {
    expect(agendaColumns(800, true, true)).toMatchObject({ picker: true, side: true, column: true }); // 0.8.3: below 760px the agenda is one column
    expect(agendaColumns(1600, false, false)).toMatchObject({ picker: false, side: false, column: false });
    expect(agendaColumns(1600, false, null)).toMatchObject({ picker: false, side: true, column: true });
  });
  it("opens the right-hand column for the filter, without the overdue lists", () => {
    expect(agendaColumns(600, null, null, true)).toMatchObject({ picker: false, side: false, column: true });
    expect(agendaColumns(1600, true, false, true)).toMatchObject({ picker: true, side: false, column: true });
  });
});

import { isMultiDay } from "../src/calendar/layout";
import type { CalEvent } from "../src/calendar/events";

const ev = (title: string, date: string, endDate = date, kind: CalEvent["kind"] = "allday"): CalEvent =>
  ({ key: title, task: { title } as any, kind, date, endDate, ghost: false, closed: false }) as CalEvent;

describe("0.7.12 phone month bars", () => {
  it("knows which tasks cover several days", () => {
    expect(isMultiDay(ev("a", "2026-11-03"))).toBe(false);
    expect(isMultiDay(ev("b", "2026-11-03", "2026-11-04"))).toBe(true);
    expect(isMultiDay(ev("c", "2026-11-03", "2026-11-05", "deadline"))).toBe(false);
  });
});
