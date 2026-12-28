import { describe, expect, it } from "vitest";
import { shortTitleFor } from "../src/calendar/layout";
import { buildModel } from "../src/model/build";
import { looseRow, projectRow, timelineRange } from "../src/timeline/model";
import { swipeAcross } from "../src/ui/swipe";
import { note } from "./helpers/notes";

const range = timelineRange("day", "2026-12-08");
const model = (loose: string) =>
  buildModel([note("Kitchen.md", "---\ntags: [project]\n---\n## Plan\n- [ ] Fit units [[2026-12-09]]\n"), note("Daily.md", loose)], { planHeading: "Plan", excludeTag: "no-task", resolveLink: () => undefined });

describe("0.8.18: the timeline's row for tasks with no project", () => {
  it("has the tasks no project claims, and only those", () => {
    const m = model("- [ ] Buy stamps 2026-12-08\n- [ ] Someday\n");
    const row = looseRow(m, range, { showDone: true })!;
    expect(row.project).toBeNull();
    expect(row.bars.map((b) => b.task.title)).toEqual(["Buy stamps"]);
    expect(row.undated.map((t) => t.title)).toEqual(["Someday"]);
    expect(row.open).toBe(2);
    expect(row.extent).toBeUndefined();
    const kitchen = projectRow(m, [...m.projects.values()][0], range, { showDone: true });
    expect(kitchen.bars.every((b) => b.task.title.startsWith("Fit units"))).toBe(true);
  });
  it("goes when there are none, when they're done and hidden, or when the filter leaves none", () => {
    expect(looseRow(model("Nothing here\n"), range, { showDone: true })).toBeNull();
    expect(looseRow(model("- [x] Buy stamps 2026-12-08\n"), range, { showDone: false })).toBeNull();
    expect(looseRow(model("- [x] Buy stamps 2026-12-08\n"), range, { showDone: true })).not.toBeNull();
    expect(looseRow(model("- [ ] Buy stamps 2026-12-08\n"), range, { showDone: true, filter: () => false })).toBeNull();
  });
});

describe("0.8.18: phones", () => {
  it("names the date briefly, with the year only when it's another one", () => {
    const at = (d: string) => ({ start: d, end: d, days: [d] });
    expect(shortTitleFor("day", at("2026-12-08"), "2026-12-08", 2026)).toBe("8 Dec");
    expect(shortTitleFor("month", at("2026-11-30"), "2026-12-08", 2026)).toBe("Dec");
    expect(shortTitleFor("agenda", at("2027-01-04"), "2027-01-04", 2026)).toBe("Jan ’27");
  });
  it("takes a clear sideways swipe, not a scroll or a nudge", () => {
    expect(swipeAcross(-90, 10)).toBe(1);
    expect(swipeAcross(90, -20)).toBe(-1);
    expect(swipeAcross(-30, 0)).toBe(0);
    expect(swipeAcross(-90, 80)).toBe(0);
  });
});
