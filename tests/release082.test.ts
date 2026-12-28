import { describe, expect, it } from "vitest";
import { firstShownDay, firstShownWeek, topWeekFor } from "../src/calendar/layout";
import { addDays, endOfMonth } from "../src/task/datetime";

// 0.8.2: on phones a month starts on the week holding its 1st, or the week after when the 1st is a
// Saturday or Sunday, and five weeks from there always reach the month's last day.
describe("phone month: five weeks from the first week shown", () => {
  it("starts on the week holding the 1st on a weekday", () => {
    expect(firstShownWeek("2026-12-15", true)).toBe("2026-11-30"); // 1 Dec 2026 is a Tuesday
    expect(firstShownWeek("2026-06-03", true)).toBe("2026-06-01"); // a Monday 1st
    expect(firstShownWeek("2026-05-20", true)).toBe("2026-04-27"); // a Friday 1st
  });

  it("starts the week after when the 1st is a Saturday or Sunday", () => {
    expect(firstShownWeek("2026-08-10", true)).toBe("2026-08-03"); // Saturday 1st
    expect(firstShownWeek("2026-11-20", true)).toBe("2026-11-02"); // Sunday 1st
    expect(firstShownWeek("2026-11-20")).toBe("2026-10-26"); // desktop keeps the week holding the 1st
  });

  it("five weeks always reach the month's last day", () => {
    for (let y = 2024; y <= 2032; y++) {
      for (let m = 1; m <= 12; m++) {
        const date = `${y}-${String(m).padStart(2, "0")}-01`;
        const lastShown = addDays(firstShownWeek(date, true), 34);
        expect(lastShown >= endOfMonth(date), `${date}: ${lastShown}`).toBe(true);
      }
    }
  });

  it("covers the awkward ones: February, and 31 days from a Friday", () => {
    expect(firstShownWeek("2027-02-01", true)).toBe("2027-02-01"); // a 28-day February on a Monday
    expect(addDays(firstShownWeek("2026-05-01", true), 34) >= "2026-05-31").toBe(true); // Fri 1 May
    expect(firstShownWeek("2025-02-01", true)).toBe("2025-02-03"); // Saturday 1 Feb 2025
  });

  it("paging to a month picks its 1st, or the Monday after a weekend 1st", () => {
    expect(firstShownDay("2026-12-01")).toBe("2026-12-01");
    expect(firstShownDay("2026-08-01")).toBe("2026-08-03");
    expect(firstShownDay("2026-11-01")).toBe("2026-11-02");
  });

  it("puts the month's first shown week at the top, but keeps a weekend 1st asked for in view", () => {
    const start = "2026-09-28";
    expect(topWeekFor(start, "2026-11-16", 5, true)).toBe(5); // Mon 2 Nov is five weeks after 28 Sep
    expect(topWeekFor(start, "2026-11-16", 5)).toBe(4); // desktop: the week of Sun 1 Nov
    expect(topWeekFor(start, "2026-11-01", 5, true)).toBe(4); // the 1st itself stays on screen
  });
});
