import { describe, expect, it } from "vitest";
import { analyse } from "../src/check/analyse";

const src = (text: string, line = 0, path = "a.md") => ({ path, line, text });

describe("compatibility report", () => {
  it("counts task features", () => {
    const r = analyse([
      src("- [ ] a +P 2026-11-03 14:00-15:00 {2026-11-07} every week"),
      src("- [x] b 2026-11-03..2026-11-05 ✓2026-11-05", 1),
      src("- [ ] c 2026-11-03 09:00 1h", 2, "b.md"),
      src("not a task", 3),
    ]);
    expect(r.files).toBe(2);
    expect(r.tasks).toBe(3);
    expect(r.open).toBe(2);
    expect(r.closed).toBe(1);
    expect(r.scheduled).toBe(3);
    expect(r.timed).toBe(2);
    expect(r.ranges).toBe(1);
    expect(r.spans).toBe(1);
    expect(r.durations).toBe(1);
    expect(r.deadlines).toBe(1);
    expect(r.recurring).toBe(1);
    expect(r.withProjects).toBe(1);
    expect(r.issues).toEqual([]);
  });

  it("flags details that stayed in the title", () => {
    const r = analyse([
      src("- [ ] Book 2026-11-03 room #x"),
      src("- [ ] a {tomorrow}"),
      src("- [ ] water plants every week please"),
      src("- [ ] a ~[[Projects/X]]"),
    ]);
    expect(r.issues.map((i) => i.kind)).toEqual([
      "date-in-title",
      "braces-in-title",
      "repeat-in-title",
      "legacy-destination",
    ]);
  });

  it("does not flag dates inside links or ordinary words", () => {
    const r = analyse([src("- [ ] Read [[Meeting 2026-10-28]]"), src("- [ ] Revise every chapter")]);
    expect(r.issues).toEqual([]);
  });
});
