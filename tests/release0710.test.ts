import { describe, expect, it } from "vitest";
import { rangeFor, switchAnchor } from "../src/calendar/layout";

describe("0.7.10: switching calendar views starts from now", () => {
  const today = "2026-11-13"; // a Friday

  it("Day and Agenda start on today", () => {
    expect(switchAnchor("day", today)).toBe(today);
    expect(switchAnchor("agenda", today)).toBe(today);
    expect(rangeFor("agenda", switchAnchor("agenda", today), 14).start).toBe(today);
  });

  it("Week shows this week", () => {
    const r = rangeFor("week", switchAnchor("week", today));
    expect(r.start).toBe("2026-11-09");
    expect(r.days).toContain(today);
  });

  it("Month starts on the 1st of this month", () => {
    expect(switchAnchor("month", today)).toBe("2026-11-01");
    expect(switchAnchor("month", "2026-12-31")).toBe("2026-12-01");
  });
});
