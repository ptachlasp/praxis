import { describe, expect, it } from "vitest";
import { buildModel } from "../src/model/build";
import {
  dayIndexAt,
  moveBar,
  newSpan,
  projectRow,
  labelRoom,
  rangeBetween,
  resizeBarEnd,
  resizeBarStart,
  timelineHeader,
  timelineRange,
} from "../src/timeline/model";
import { note } from "./helpers/notes";

const model = buildModel(
  [
    note(
      "P/Book.md",
      [
        "---",
        "tags: [project]",
        "short: Book",
        "deadline: 2026-12-15",
        "---",
        "## Plan",
        "- [ ] Draft 2026-11-02..2026-11-06",
        "- [ ] Edit 2026-11-04",
        "- [ ] Call 2026-11-05 10:00-11:00",
        "- [ ] Submit {2026-11-20}",
        "- [ ] Water plants 2026-11-03 every week",
        "- [ ] Think about the title",
        "- [x] Old thing 2026-10-01 ✓2026-10-01",
      ].join("\n"),
    ),
    note("P/Empty.md", "---\ntags: [project]\nshort: Empty\nstart: 2026-11-10\nend: 2026-11-30\n---\n"),
  ],
  { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined },
);
const book = model.projects.get("P/Book.md")!;

describe("ranges and headings", () => {
  it("covers a little history and the weeks or months ahead", () => {
    const d = timelineRange("day", "2026-10-30");
    expect([d.start, d.days, d.dayWidth]).toEqual(["2026-10-19", 56, 40]);
    const w = timelineRange("week", "2026-10-30");
    expect([w.start, w.days]).toEqual(["2026-09-28", 210]);
    const m = timelineRange("month", "2026-10-30");
    expect([m.start, m.end]).toEqual(["2026-08-01", "2027-10-31"]);
  });

  it("labels days, weeks and months, marking today", () => {
    const r = timelineRange("day", "2026-10-30");
    const h = timelineHeader("day", r, "2026-10-30");
    expect(h.top.map((c) => c.label)).toEqual(["October 2026", "November 2026", "December 2026"]);
    expect(h.top[0]).toMatchObject({ from: 0, length: 13 });
    expect(h.bottom.find((c) => c.today)!.label).toBe("F 30");
    expect(h.bottom.filter((c) => c.weekend)).toHaveLength(16);
    const wk = timelineHeader("week", timelineRange("week", "2026-10-30"), "2026-10-30");
    expect(wk.bottom.find((c) => c.today)!.label).toBe("26 Oct");
    const mo = timelineHeader("month", timelineRange("month", "2026-10-30"), "2026-10-30");
    expect(mo.top.map((c) => c.label)).toEqual(["2026", "2027"]);
    expect(mo.bottom.find((c) => c.today)!.label).toBe("Oct");
  });
});

describe("a project's row", () => {
  const range = timelineRange("day", "2026-10-30");
  const row = projectRow(model, book, range, { showDone: false });
  const bar = (title: string) => row.bars.find((b) => b.task.title.startsWith(title) && !b.ghost)!;

  it("draws spans, days, timed tasks and deadlines", () => {
    expect(bar("Draft")).toMatchObject({ kind: "span", from: 14, length: 5 });
    expect(bar("Edit")).toMatchObject({ kind: "day", length: 1 });
    expect(bar("Call")).toMatchObject({ kind: "timed", length: 1 });
    expect(bar("Submit")).toMatchObject({ kind: "deadline", from: 32 });
    expect(row.bars.some((b) => b.task.title.startsWith("Old"))).toBe(false);
  });

  it("shows a recurring task's later dates as ghosts", () => {
    const ghosts = row.bars.filter((b) => b.ghost && b.task.title.startsWith("Water"));
    expect(ghosts.map((b) => b.from)).toEqual([22, 29, 36, 43, 50]);
  });

  it("keeps overlapping bars and labels on separate lanes", () => {
    expect(bar("Edit").lane).not.toBe(bar("Draft").lane);
    for (const a of row.bars)
      for (const b of row.bars) {
        if (a === b || a.lane !== b.lane) continue;
        expect(a.from + a.length <= b.from || b.from + b.length <= a.from).toBe(true);
      }
    expect(row.lanes).toBeGreaterThan(1);
  });

  it("lists undated open tasks and the project's extent and deadline", () => {
    expect(row.undated.map((t) => t.title)).toEqual(["Think about the title"]);
    expect(row.open).toBe(6);
    expect(row.deadline).toBeUndefined(); // 15 Dec is outside the day range
    const wide = projectRow(model, book, timelineRange("month", "2026-10-30"), { showDone: false });
    expect(wide.deadline).toBe(136);
    // Extent runs from the first dated task to the project's deadline.
    expect(wide.extent).toMatchObject({ from: 93, length: 44 });
    const empty = projectRow(model, model.projects.get("P/Empty.md")!, range, { showDone: false });
    expect(empty.extent).toMatchObject({ from: 22, length: 21 });
    expect(empty.bars).toEqual([]);
  });

  it("shows completed tasks when asked", () => {
    const r = projectRow(model, book, timelineRange("month", "2026-10-30"), { showDone: true });
    expect(r.bars.find((b) => b.task.title.startsWith("Old"))).toMatchObject({ closed: true });
  });

  it("applies a filter", () => {
    const r = projectRow(model, book, range, { showDone: false, filter: (t) => t.title.startsWith("Draft") });
    expect(r.bars.map((b) => b.task.title)).toEqual(["Draft"]);
  });
});

describe("dragging", () => {
  const range = timelineRange("day", "2026-10-30");
  const row = projectRow(model, book, range, { showDone: false });
  const bar = (title: string) => row.bars.find((b) => b.task.title.startsWith(title) && !b.ghost)!;

  it("finds the day under the pointer", () => {
    expect(dayIndexAt(0, range)).toBe(0);
    expect(dayIndexAt(39, range)).toBe(0);
    expect(dayIndexAt(40, range)).toBe(1);
    expect(dayIndexAt(-50, range)).toBe(0);
    expect(dayIndexAt(1e6, range)).toBe(55);
  });

  it("moves spans, days, timed tasks and deadlines by whole days", () => {
    expect(moveBar(bar("Draft"), 3).scheduled).toMatchObject({ date: "2026-11-05", endDate: "2026-11-09" });
    expect(moveBar(bar("Call"), -1).scheduled).toMatchObject({ date: "2026-11-04", start: "10:00", end: "11:00" });
    expect(moveBar(bar("Submit"), 2).deadline).toMatchObject({ date: "2026-11-22" });
  });

  it("stretches either end, never past the other", () => {
    expect(resizeBarEnd(bar("Edit"), "2026-11-07")).toEqual({ date: "2026-11-04", endDate: "2026-11-07", linked: undefined });
    expect(resizeBarEnd(bar("Draft"), "2026-11-01")).toEqual({ date: "2026-11-02", endDate: undefined, linked: undefined });
    expect(resizeBarStart(bar("Draft"), "2026-10-30")).toMatchObject({ date: "2026-10-30", endDate: "2026-11-06" });
    expect(resizeBarStart(bar("Draft"), "2026-11-09")).toMatchObject({ date: "2026-11-06", endDate: undefined });
  });

  it("creates a day or a span", () => {
    expect(newSpan("2026-11-03", "2026-11-03")).toEqual({ date: "2026-11-03", endDate: undefined });
    expect(newSpan("2026-11-05", "2026-11-03")).toEqual({ date: "2026-11-03", endDate: "2026-11-05" });
  });
});

describe("parent tasks", () => {
  const m = buildModel(
    [
      note(
        "P/Garage.md",
        [
          "---",
          "tags: [project]",
          "short: Garage",
          "---",
          "## Plan",
          "- [ ] Write chapter 2",
          "    - [ ] Outline 2026-11-02",
          "    - [ ] Draft 2026-11-03..2026-11-10",
          "        - [ ] Section A 2026-11-04",
          "    - [ ] Not dated",
          "- [ ] Unrelated 2026-11-20",
        ].join("\n"),
      ),
    ],
    { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined },
  );
  const p = m.projects.get("P/Garage.md")!;
  const range = timelineRange("day", "2026-10-30");

  it("draws a parent as a bar over its subtasks, which sit in lanes below it", () => {
    const row = projectRow(m, p, range, { showDone: false });
    const by = (t: string) => row.bars.find((b) => b.task.title === t)!;
    const parent = by("Write chapter 2");
    expect(parent).toMatchObject({ kind: "parent", from: 14, length: 9, children: 2, depth: 0, ownDates: false });
    // Nested parent: "Draft" has a dated subtask, so it is a parent too. Its own span is its bar
    // (and can be dragged); Section A sits below it.
    const draftParent = row.bars.find((b) => b.task.title === "Draft" && b.kind === "parent")!;
    expect(draftParent).toMatchObject({ depth: 1, from: 15, length: 8, ownDates: true, boxFrom: 15, boxLength: 8 });
    expect(row.bars.filter((b) => b.task.title === "Draft")).toHaveLength(1);
    expect(by("Section A").lane).toBeGreaterThan(draftParent.lane);
    // Its own dates move like any bar.
    expect(moveBar(draftParent, 1).scheduled).toMatchObject({ date: "2026-11-04", endDate: "2026-11-11" });
    for (const t of ["Outline", "Section A"]) expect(by(t).lane).toBeGreaterThan(parent.lane);
    expect(parent.spanLanes).toBe(row.lanes - 1 - (by("Unrelated").lane > parent.lane + parent.spanLanes! ? 1 : 0));
    // Everything inside sits within the parent's lanes.
    for (const b of row.bars) if (b.task.title !== "Unrelated" && b !== parent) expect(b.lane).toBeLessThanOrEqual(parent.lane + parent.spanLanes!);
  });

  it("draws a parent with its own dates as that bar, its box covering its subtasks too", () => {
    const m2 = buildModel(
      [note("P/X.md", "---\ntags: [project]\nshort: X\n---\n- [ ] Big 2026-11-02..2026-11-04\n    - [ ] Later bit 2026-11-09")],
      { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined },
    );
    const row = projectRow(m2, m2.projects.get("P/X.md")!, range, { showDone: false });
    const big = row.bars.find((b) => b.kind === "parent")!;
    expect(big).toMatchObject({ from: 14, length: 3, boxFrom: 14, boxLength: 8, ownDates: true });
  });

  it("folds a parent's subtasks away", () => {
    const parentId = m.tasks.find((t) => t.title === "Write chapter 2")!.id;
    const row = projectRow(m, p, range, { showDone: false, collapsed: new Set([parentId]) });
    expect(row.bars.map((b) => b.task.title).sort()).toEqual(["Unrelated", "Write chapter 2"]);
    expect(row.bars.find((b) => b.kind === "parent")).toMatchObject({ collapsed: true, children: 2 });
    expect(row.lanes).toBe(1);
  });
});

describe("growing the range", () => {
  it("measures any start and end", () => {
    expect(rangeBetween("week", "2026-10-01", "2026-10-31")).toEqual({ start: "2026-10-01", end: "2026-10-31", days: 31, dayWidth: 16 });
  });
});

describe("titles on bars", () => {
  it("run past a short bar by at most one column of the scale", () => {
    const long = "A fairly long task title that will not fit";
    // Days: 40px a day, so a one-day bar's title gets three days (120px).
    expect(labelRoom(40, long, 40, false)).toBe(120);
    // A long span keeps its title inside.
    expect(labelRoom(40, long, 400, false)).toBe(400);
    // Weeks: a week's column (112px). Months: a month's (about 152px).
    expect(labelRoom(16, long, 16, false)).toBe(112);
    expect(labelRoom(5, long, 5, false)).toBe(152);
    // A short title only takes what it needs.
    expect(labelRoom(16, "Go", 16, false)).toBeLessThan(112);
  });

  it("packs lanes so a title's room never meets the next bar", () => {
    const m = buildModel(
      [note("P/Y.md", "---\ntags: [project]\nshort: Y\n---\n- [ ] A long enough title for two days 2026-11-02\n- [ ] Next day 2026-11-03\n- [ ] Three days later 2026-11-05")],
      { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined },
    );
    const row = projectRow(m, m.projects.get("P/Y.md")!, timelineRange("day", "2026-10-30"), { showDone: false });
    const lane = (t: string) => row.bars.find((b) => b.task.title.startsWith(t))!.lane;
    // The first title takes 2–4 Nov, so "Next day" goes on another lane; 5 Nov is free again.
    expect(lane("Next day")).not.toBe(lane("A long"));
    expect(lane("Three days later")).toBe(lane("A long"));
  });
});

describe("week headings", () => {
  it("line up with Mondays even when the range starts mid-week", () => {
    const h = timelineHeader("week", rangeBetween("week", "2026-10-29", "2026-12-31"), "2026-10-30");
    expect(h.bottom[0]).toMatchObject({ from: 0, length: 4, label: "26 Oct", today: true });
    expect(h.bottom[1]).toMatchObject({ from: 4, length: 7, label: "2 Nov" });
  });
});
