import { describe, expect, it } from "vitest";
import { customSnooze, snoozeChoices } from "../src/task/snoozeChoices";

// Local times: these Dates are built from parts, so they hold in any time zone.
const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m - 1, d, h, min);
const MON_1407 = at(2026, 12, 7, 14, 7); // a Monday
const FRI_1830 = at(2026, 12, 11, 18, 30);
const SUN_0900 = at(2026, 12, 13, 9, 0);

describe("0.8.13 Snooze menu choices", () => {
  it("offers the usual choices on a Monday afternoon", () => {
    expect(snoozeChoices(MON_1407, "09:00")).toEqual([
      { label: "10 minutes", until: "2026-12-07 14:17" },
      { label: "30 minutes", until: "2026-12-07 14:37" },
      { label: "1 hour", until: "2026-12-07 15:07" },
      { label: "3 hours", until: "2026-12-07 17:07" },
      { label: "This evening, 18:00", until: "2026-12-07 18:00" },
      { label: "Tomorrow, 09:00", until: "2026-12-08 09:00" },
      { label: "Monday, 09:00", until: "2026-12-14 09:00" },
    ]);
  });
  it("leaves out This evening from 17:00", () => {
    const labels = snoozeChoices(FRI_1830, "09:00").map((c) => c.label);
    expect(labels).not.toContain("This evening, 18:00");
    expect(snoozeChoices(at(2026, 12, 7, 16, 59), "09:00").some((c) => c.label.startsWith("This evening"))).toBe(true);
    expect(snoozeChoices(at(2026, 12, 7, 17, 0), "09:00").some((c) => c.label.startsWith("This evening"))).toBe(false);
  });
  it("on Friday, Monday is three days on", () => {
    expect(snoozeChoices(FRI_1830, "08:30").at(-1)).toEqual({ label: "Monday, 08:30", until: "2026-12-14 08:30" });
  });
  it("on Sunday, Monday is tomorrow, so it isn't listed twice", () => {
    const c = snoozeChoices(SUN_0900, "09:00");
    expect(c.filter((x) => x.until === "2026-12-14 09:00")).toEqual([{ label: "Tomorrow, 09:00", until: "2026-12-14 09:00" }]);
  });
  it("crosses midnight", () => {
    const late = snoozeChoices(at(2026, 12, 31, 23, 55), "09:00");
    expect(late[0]).toEqual({ label: "10 minutes", until: "2027-01-01 00:05" });
    expect(late.find((c) => c.label.startsWith("Tomorrow"))?.until).toBe("2027-01-01 09:00");
  });
  it("uses the time for date-only tasks", () => {
    expect(snoozeChoices(MON_1407, "07:45").find((c) => c.label.startsWith("Tomorrow"))).toEqual({ label: "Tomorrow, 07:45", until: "2026-12-08 07:45" });
  });
});

describe("0.8.13 Snooze → Custom…", () => {
  it("takes a day and time still to come", () => {
    expect(customSnooze("2026-12-09", "13:30", MON_1407)).toEqual({ until: "2026-12-09 13:30" });
    expect(customSnooze("2026-12-07", "14:08", MON_1407)).toEqual({ until: "2026-12-07 14:08" });
  });
  it("refuses a time that has passed", () => {
    expect(customSnooze("2026-12-07", "14:07", MON_1407)).toEqual({ error: "That time has passed." });
    expect(customSnooze("2026-12-01", "10:00", MON_1407)).toEqual({ error: "That time has passed." });
  });
  it("asks for what's missing", () => {
    expect(customSnooze("", "10:00", MON_1407)).toEqual({ error: "Pick a day." });
    expect(customSnooze("2026-12-09", "", MON_1407)).toEqual({ error: "Pick a time." });
  });
});
