import { describe, expect, it } from "vitest";
import { deleteLines, revertText, subtreeLength } from "../src/undo/lines";
import { moveAllDay, resizeSpan, resizeSpanStart } from "../src/calendar/drag";

const note = ["# Plan", "", "- [ ] Parent", "    - [ ] Child", "        - [ ] Grandchild", "", "    - [ ] Child 2", "- [ ] Next", "Last line"].join("\n");

describe("deleting tasks", () => {
  it("takes a task with everything indented under it", () => {
    const lines = note.split("\n");
    expect(subtreeLength(lines, 2)).toBe(5);
    expect(subtreeLength(lines, 3)).toBe(2);
    expect(subtreeLength(lines, 7)).toBe(1);
  });

  it("deletes and puts back exactly, even after lines above changed", () => {
    const r = deleteLines(note, "a.md", 2, "- [ ] Parent")!;
    expect(r.removed).toBe(5);
    expect(r.text).toBe(["# Plan", "", "- [ ] Next", "Last line"].join("\n"));
    expect(revertText(r.text, r.change)).toBe(note);
    const moved = "New line\n" + r.text;
    expect(revertText(moved, r.change)).toBe("New line\n" + note);
  });

  it("handles the first and only lines of a note", () => {
    const first = deleteLines("- [ ] A\nrest", "a.md", 0, "- [ ] A")!;
    expect(first.text).toBe("rest");
    expect(revertText(first.text, first.change)).toBe("- [ ] A\nrest");
    const only = deleteLines("- [ ] A", "a.md", 0, "- [ ] A")!;
    expect(only.text).toBe("");
    expect(revertText(only.text, only.change)).toBe("- [ ] A");
  });

  it("refuses when the line isn't there", () => {
    expect(deleteLines(note, "a.md", 2, "- [ ] Something else")).toBeNull();
  });
});

describe("calendar: dragging the start of an all-day item", () => {
  const ev = (date: string, endDate?: string) => ({ date, endDate: endDate ?? date, task: { scheduled: { date, endDate } } }) as never;
  it("moves the first day, never past the last", () => {
    expect(resizeSpanStart(ev("2026-11-04", "2026-11-06"), "2026-11-02")).toEqual({ date: "2026-11-02", endDate: "2026-11-06", linked: undefined });
    expect(resizeSpanStart(ev("2026-11-04"), "2026-11-01")).toEqual({ date: "2026-11-01", endDate: "2026-11-04", linked: undefined });
    expect(resizeSpanStart(ev("2026-11-04", "2026-11-06"), "2026-11-09")).toEqual({ date: "2026-11-06", endDate: undefined, linked: undefined });
  });
  it("uses the drawn dates for a later occurrence of a repeating task", () => {
    const later = { date: "2026-11-11", endDate: "2026-11-13", task: { scheduled: { date: "2026-11-04", endDate: "2026-11-06" } } } as never;
    expect(resizeSpanStart(later, "2026-11-10")).toEqual({ date: "2026-11-10", endDate: "2026-11-13", linked: undefined });
    expect(resizeSpan(later, "2026-11-14")).toEqual({ date: "2026-11-11", endDate: "2026-11-14", linked: undefined });
    expect(moveAllDay(later, "2026-11-12")).toEqual({ date: "2026-11-12", endDate: "2026-11-14", linked: undefined });
  });
});
