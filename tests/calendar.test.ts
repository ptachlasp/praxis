import { describe, expect, it } from "vitest";
import {
  allDayToTimed,
  moveAllDay,
  moveDeadline,
  moveTimed,
  newTimed,
  resizeSpan,
  resizeTimed,
  snap,
  timedToAllDay,
} from "../src/calendar/drag";
import { buildEvents, CalEvent } from "../src/calendar/events";
import { eventsByDay, layoutDay, packLanes, rangeFor, stepAnchor, titleFor } from "../src/calendar/layout";
import { buildModel } from "../src/model/build";
import { note } from "./helpers/notes";

const model = buildModel(
  [
    note(
      "Daily/2026-11-03.md",
      `- [ ] Meeting 2026-11-03 10:00-11:00
- [ ] Overlap A 2026-11-03 10:30-12:00
- [ ] Overlap B 2026-11-03 11:00-11:30
- [ ] Later 2026-11-03 14:00
- [ ] ITM style 2026-11-04 09:00 1h30m
- [ ] Errand 2026-11-04
- [ ] Sorting 2026-10-30..2026-11-06
- [ ] Report {2026-11-05}
- [ ] Both 2026-11-02 {2026-11-06}
- [ ] Reading group 2026-11-04 17:00-18:00 every 2 weeks
- [x] Done thing 2026-11-03 ✓2026-11-03
- [ ] Late night 2026-11-05 23:00-01:00
- [ ] No date`,
    ),
  ],
  { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined },
);
const t = (title: string) => model.tasks.find((x) => x.title === title)!;
const ev = (title: string, kind = "timed") =>
  buildEvents([t(title)], "2026-01-01", "2026-12-31", { showDone: true }).find((e) => e.kind === kind && !e.ghost)!;

describe("calendar events", () => {
  const week = buildEvents(model.tasks, "2026-11-02", "2026-11-08", { showDone: false });
  const of = (title: string) => week.filter((e) => e.task.title === title).map((e) => [e.kind, e.date, e.endDate, e.start, e.end, e.ghost]);

  it("turns times, spans and deadlines into events", () => {
    expect(of("Meeting")).toEqual([["timed", "2026-11-03", "2026-11-03", 600, 660, false]]);
    expect(of("ITM style")).toEqual([["timed", "2026-11-04", "2026-11-04", 540, 630, false]]);
    expect(of("Later")).toEqual([["timed", "2026-11-03", "2026-11-03", 840, 870, false]]);
    expect(of("Errand")).toEqual([["allday", "2026-11-04", "2026-11-04", undefined, undefined, false]]);
    expect(of("Sorting")).toEqual([["allday", "2026-10-30", "2026-11-06", undefined, undefined, false]]);
    expect(of("Report")).toEqual([["deadline", "2026-11-05", "2026-11-05", undefined, undefined, false]]);
    expect(of("Both").map((e) => e[0])).toEqual(["allday", "deadline"]);
    expect(of("Late night")).toEqual([["timed", "2026-11-05", "2026-11-05", 1380, 1440, false]]);
    expect(of("No date")).toEqual([]);
  });

  it("hides done tasks unless asked", () => {
    expect(of("Done thing")).toEqual([]);
    const all = buildEvents(model.tasks, "2026-11-02", "2026-11-08", { showDone: true });
    expect(all.find((e) => e.task.title === "Done thing")!.closed).toBe(true);
  });

  it("shows future occurrences of recurring tasks as ghosts", () => {
    const month = buildEvents([t("Reading group")], "2026-11-01", "2026-12-31", { showDone: false });
    expect(month.map((e) => [e.date, e.ghost, e.start])).toEqual([
      ["2026-11-04", false, 1020],
      ["2026-11-18", true, 1020],
      ["2026-12-02", true, 1020],
      ["2026-12-16", true, 1020],
      ["2026-12-30", true, 1020],
    ]);
    expect(new Set(month.map((e) => e.key)).size).toBe(5);
  });
});

describe("layout", () => {
  it("puts overlapping blocks side by side", () => {
    const day = buildEvents(model.tasks, "2026-11-03", "2026-11-03", { showDone: false }).filter((e) => e.kind === "timed");
    const placed = layoutDay(day).map((p) => [p.event.task.title, p.column, p.columns]);
    expect(placed).toEqual([
      ["Meeting", 0, 2],
      ["Overlap A", 1, 2],
      ["Overlap B", 0, 2],
      ["Later", 0, 1],
    ]);
  });

  it("packs all-day items into lanes", () => {
    const days = rangeFor("week", "2026-11-04").days;
    const week = buildEvents(model.tasks, days[0], days[6], { showDone: false }).filter((e) => e.kind !== "timed");
    const lanes = packLanes(week, days).map((l) => [l.event.task.title, l.event.kind, l.lane, l.from, l.to, l.clippedStart]);
    expect(lanes).toEqual([
      ["Sorting", "allday", 0, 0, 4, true],
      ["Both", "allday", 1, 0, 0, false],
      ["Errand", "allday", 1, 2, 2, false],
      ["Report", "deadline", 1, 3, 3, false],
      ["Both", "deadline", 1, 4, 4, false],
    ]);
  });

  it("works out ranges and titles", () => {
    expect(rangeFor("week", "2026-10-29")).toMatchObject({ start: "2026-10-26", end: "2026-11-01" });
    expect(rangeFor("month", "2026-11-15")).toMatchObject({ start: "2026-10-26", end: "2026-12-06" });
    expect(rangeFor("month", "2026-11-15").days).toHaveLength(42);
    expect(rangeFor("agenda", "2026-10-29").end).toBe("2026-11-11");
    expect(stepAnchor("month", "2026-12-31", 1)).toBe("2027-01-01");
    expect(stepAnchor("week", "2026-10-29", -1)).toBe("2026-10-22");
    expect(titleFor("week", rangeFor("week", "2026-10-29"), "2026-10-29")).toBe("26 Oct – 1 Nov 2026");
    expect(titleFor("week", rangeFor("week", "2026-11-04"), "2026-11-04")).toBe("2–8 November 2026");
    expect(titleFor("month", rangeFor("month", "2026-11-04"), "2026-11-04")).toBe("November 2026");
    expect(titleFor("day", rangeFor("day", "2026-11-04"), "2026-11-04")).toBe("Wed 4 Nov 2026");
  });

  it("lists events per day for the month grid", () => {
    const days = rangeFor("week", "2026-11-04").days;
    const events = buildEvents(model.tasks, days[0], days[6], { showDone: false });
    const byDay = eventsByDay(events, days);
    expect(byDay.get("2026-11-04")!.map((e) => e.task.title)).toEqual(["Sorting", "Errand", "ITM style", "Reading group"]);
  });
});

describe("dragging", () => {
  it("snaps to 15 minutes", () => {
    expect(snap(607)).toBe(600);
    expect(snap(608)).toBe(615);
  });

  it("moves a timed block, keeping its length", () => {
    expect(moveTimed(ev("Meeting"), "2026-11-05", 14 * 60 + 7)).toEqual({ date: "2026-11-05", start: "14:00", end: "15:00", linked: undefined });
    expect(moveTimed(ev("ITM style"), "2026-11-04", 600)).toMatchObject({ start: "10:00", end: "11:30" });
    expect(moveTimed(ev("Meeting"), "2026-11-05", 23 * 60 + 30)).toMatchObject({ start: "23:00", end: "23:59" });
  });

  it("resizes, never below 15 minutes", () => {
    expect(resizeTimed(ev("Meeting"), 12 * 60 + 20)).toMatchObject({ start: "10:00", end: "12:15" });
    expect(resizeTimed(ev("Meeting"), 9 * 60)).toMatchObject({ start: "10:00", end: "10:15" });
  });

  it("moves and stretches all-day items and spans", () => {
    expect(moveAllDay(ev("Sorting", "allday"), "2026-11-02")).toEqual({ date: "2026-11-02", endDate: "2026-11-09", linked: undefined });
    expect(moveAllDay(ev("Errand", "allday"), "2026-11-06")).toEqual({ date: "2026-11-06", endDate: undefined, linked: undefined });
    expect(resizeSpan(ev("Sorting", "allday"), "2026-11-10")).toMatchObject({ date: "2026-10-30", endDate: "2026-11-10" });
    expect(resizeSpan(ev("Sorting", "allday"), "2026-10-01")).toMatchObject({ date: "2026-10-30", endDate: undefined });
  });

  it("converts between all-day and timed", () => {
    expect(allDayToTimed(ev("Errand", "allday"), "2026-11-04", 15 * 60 + 5)).toMatchObject({ start: "15:00", end: "16:00" });
    expect(timedToAllDay(ev("Meeting"), "2026-11-07")).toEqual({ date: "2026-11-07", linked: undefined });
  });

  it("moves deadlines and creates new blocks", () => {
    expect(moveDeadline(ev("Report", "deadline"), "2026-11-09")).toEqual({ date: "2026-11-09", time: undefined, linked: undefined });
    expect(newTimed("2026-11-04", 9 * 60 + 50, 11 * 60 + 10)).toEqual({ date: "2026-11-04", start: "09:45", end: "11:15" });
    expect(newTimed("2026-11-04", 14 * 60 + 3, 14 * 60 + 3)).toEqual({ date: "2026-11-04", start: "14:00", end: "15:00" });
  });
});

// Keep the type import used.
export type _E = CalEvent;
