import { describe, expect, it } from "vitest";
import { nextOccurrence, parseRepeat, toggleTaskLine } from "../src/task/recurrence";

describe("repeat rules", () => {
  it("parses ITM rules", () => {
    expect(parseRepeat("every week")).toEqual([{ interval: 1, unit: "week" }]);
    expect(parseRepeat("every 2 weeks")).toEqual([{ interval: 2, unit: "week" }]);
    expect(parseRepeat("every other day")).toEqual([{ interval: 2, unit: "day" }]);
    expect(parseRepeat("every 3rd year")).toEqual([{ interval: 3, unit: "year" }]);
    expect(parseRepeat("every monday every thursday")).toEqual([
      { interval: 1, unit: 1 },
      { interval: 1, unit: 4 },
    ]);
  });

  it("finds the next occurrence after the base date", () => {
    expect(nextOccurrence("every day", "2026-10-31")).toBe("2026-11-01");
    expect(nextOccurrence("every week", "2026-11-03")).toBe("2026-11-10");
    expect(nextOccurrence("every 2 weeks", "2026-11-03")).toBe("2026-11-17");
    expect(nextOccurrence("every month", "2026-01-31")).toBe("2026-02-28");
    expect(nextOccurrence("every year", "2028-02-29")).toBe("2029-02-28");
    // 2026-11-03 is a Tuesday.
    expect(nextOccurrence("every monday", "2026-11-03")).toBe("2026-11-09");
    expect(nextOccurrence("every tuesday", "2026-11-03")).toBe("2026-11-10");
    expect(nextOccurrence("every other monday", "2026-11-03")).toBe("2026-11-16");
    expect(nextOccurrence("every monday every thursday", "2026-11-03")).toBe("2026-11-05");
    expect(nextOccurrence("whenever", "2026-11-03")).toBeUndefined();
  });
});

describe("ticking tasks", () => {
  const opts = { today: "2026-11-04", linkDates: false };

  it("completes a plain task with an ITM completion stamp", () => {
    expect(toggleTaskLine("- [ ] a #w", opts)).toEqual(["- [x] a #w ✓2026-11-04"]);
    expect(toggleTaskLine("- [/] a", opts)).toEqual(["- [x] a ✓2026-11-04"]);
  });

  it("unticks a done task", () => {
    expect(toggleTaskLine("- [x] a #w ✓2026-11-04", opts)).toEqual(["- [ ] a #w"]);
    expect(toggleTaskLine("- [-] a", opts)).toEqual(["- [ ] a"]);
  });

  it("adds the next occurrence of a recurring task below", () => {
    expect(toggleTaskLine("- [ ] Session +Reading 2026-11-04 17:00-18:00 every 2 weeks", opts)).toEqual([
      "- [x] Session +Reading 2026-11-04 17:00-18:00 every 2 weeks ✓2026-11-04",
      "- [ ] Session +Reading 2026-11-18 17:00-18:00 every 2 weeks",
    ]);
  });

  it("moves the deadline and span with the scheduled date and drops block ids", () => {
    expect(toggleTaskLine("\t- [ ] Report 2026-11-02..2026-11-04 {2026-11-06} every week ^r1", opts)).toEqual([
      "\t- [x] Report 2026-11-02..2026-11-04 {2026-11-06} every week ✓2026-11-04 ^r1",
      "\t- [ ] Report 2026-11-09..2026-11-11 {2026-11-13} every week",
    ]);
  });

  it("uses the deadline when there is no scheduled date", () => {
    expect(toggleTaskLine("- [ ] Rent {2026-11-01} every month", opts)[1]).toBe("- [ ] Rent {2026-12-01} every month");
  });

  it("schedules an undated recurring task from today", () => {
    expect(toggleTaskLine("- [ ] Water plants every week", opts)[1]).toBe("- [ ] Water plants 2026-11-11 every week");
  });
});
