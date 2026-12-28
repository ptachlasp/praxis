import { describe, expect, it } from "vitest";
import { formatTaskLine } from "../src/task/format";
import { parseTaskLine } from "../src/task/parse";
import { updateTaskLine } from "../src/task/update";

const ITM_LINES = [
  "- [ ] Draft methods 2026-11-03 14:00 1h30m {2026-11-07} every week p2 #writing",
  "- [x] Call [[2026-11-03]] 09:30 {[[2026-11-07]] 17:00} ✓[[2026-11-03]]",
  "\t- [/] Subtask with  double  spaces   2026-11-03",
  "- [?] Waiting on IT p1 #admin #email",
  "- [ ] Odd   spacing    {2026-11-07}   p3  ",
  "- [-] Cancelled thing ~[[Projects/Paper#Plan]] ^blk1",
];

describe("updating lines", () => {
  it("leaves lines untouched when nothing changes", () => {
    for (const line of ITM_LINES) {
      expect(updateTaskLine(line, {})).toBe(line);
      const t = parseTaskLine(line)!;
      expect(
        updateTaskLine(line, {
          status: t.status,
          title: t.title,
          scheduled: t.scheduled ?? undefined,
          deadline: t.deadline ?? undefined,
          priority: t.priority ?? undefined,
          tags: t.tags,
        }),
      ).toBe(line);
    }
  });

  it("changes the status character only", () => {
    expect(updateTaskLine("- [ ] a 2026-11-03", { status: "done" })).toBe("- [x] a 2026-11-03");
    expect(updateTaskLine("  * [x] a", { status: "doing" })).toBe("  * [/] a");
  });

  it("replaces a token in place", () => {
    expect(updateTaskLine("- [ ] a 2026-11-03 14:00 p2 #w", { scheduled: { date: "2026-11-04", start: "15:00" } })).toBe(
      "- [ ] a 2026-11-04 15:00 p2 #w",
    );
  });

  it("keeps the link style of an existing date", () => {
    expect(updateTaskLine("- [ ] a [[2026-11-03]]", { scheduled: { date: "2026-11-05" } })).toBe("- [ ] a [[2026-11-05]]");
  });

  it("swaps an ITM duration for a time range", () => {
    expect(
      updateTaskLine("- [ ] a 2026-11-03 14:00 2h {2026-11-07}", {
        scheduled: { date: "2026-11-03", start: "14:00", end: "16:30" },
      }),
    ).toBe("- [ ] a 2026-11-03 14:00-16:30 {2026-11-07}");
  });

  it("inserts new tokens in canonical position", () => {
    expect(updateTaskLine("- [ ] a p2 #w", { deadline: { date: "2026-11-07" } })).toBe("- [ ] a {2026-11-07} p2 #w");
    expect(updateTaskLine("- [ ] a p2 #w", { scheduled: { date: "2026-11-03" }, deadline: { date: "2026-11-07" } })).toBe(
      "- [ ] a 2026-11-03 {2026-11-07} p2 #w",
    );
    expect(updateTaskLine("- [ ] a 2026-11-03", { projects: ["Focus"] })).toBe("- [ ] a +Focus 2026-11-03");
    expect(updateTaskLine("- [ ] a ^id", { priority: 1 })).toBe("- [ ] a p1 ^id");
  });

  it("removes tokens with their spacing", () => {
    expect(updateTaskLine("- [ ] a 2026-11-03 {2026-11-07} p2", { deadline: null })).toBe("- [ ] a 2026-11-03 p2");
    expect(updateTaskLine("- [ ] a 2026-11-03", { scheduled: null })).toBe("- [ ] a");
    expect(updateTaskLine("- [ ] 2026-11-03 p1", { scheduled: null })).toBe("- [ ] p1");
  });

  it("rewrites trailing projects and tags as groups", () => {
    expect(updateTaskLine("- [ ] a +Focus 2026-11-03", { projects: ["Focus", "Paper"] })).toBe(
      "- [ ] a +Focus +Paper 2026-11-03",
    );
    expect(updateTaskLine("- [ ] a +Focus 2026-11-03", { projects: [] })).toBe("- [ ] a 2026-11-03");
    expect(updateTaskLine("- [ ] a #x #y", { tags: ["y"] })).toBe("- [ ] a #y");
  });

  it("does not duplicate a project already mentioned mid-title", () => {
    expect(updateTaskLine("- [ ] Ask +Focus about rooms", { projects: ["Focus"] })).toBe("- [ ] Ask +Focus about rooms");
  });

  it("changes the title without touching metadata", () => {
    expect(updateTaskLine("- [ ] old +P 2026-11-03 #w", { title: "new title" })).toBe("- [ ] new title +P 2026-11-03 #w");
  });

  it("replaces a group of repeat clauses", () => {
    expect(updateTaskLine("- [ ] gym every monday every thursday p1", { repeat: "every week" })).toBe(
      "- [ ] gym every week p1",
    );
    expect(updateTaskLine("- [ ] gym every week p1", { repeat: null })).toBe("- [ ] gym p1");
  });

  it("adds a completion stamp in ITM style", () => {
    expect(updateTaskLine("- [ ] a #w", { status: "done", completion: { date: "2026-11-03", style: "check" } })).toBe(
      "- [x] a #w ✓2026-11-03",
    );
  });

  it("writes spans", () => {
    expect(updateTaskLine("- [ ] a 2026-11-03 p1", { scheduled: { date: "2026-11-03", endDate: "2026-11-07" } })).toBe(
      "- [ ] a 2026-11-03..2026-11-07 p1",
    );
  });
});

describe("formatting new lines", () => {
  it("writes the canonical order", () => {
    expect(
      formatTaskLine({
        title: "Draft methods",
        projects: ["Paper"],
        scheduled: { date: "2026-11-03", start: "14:00", end: "16:00" },
        deadline: { date: "2026-11-07" },
        repeat: "every week",
        priority: 2,
        tags: ["writing"],
      }),
    ).toBe("- [ ] Draft methods +Paper 2026-11-03 14:00-16:00 {2026-11-07} every week p2 #writing");
  });

  it("round-trips what it writes", () => {
    const line = formatTaskLine({
      title: "x",
      projects: ["A", "B-c"],
      scheduled: { date: "2026-11-03", endDate: "2026-11-05" },
      priority: 3,
    });
    const t = parseTaskLine(line)!;
    expect(t.title).toBe("x");
    expect(t.projects.map((p) => p.name)).toEqual(["A", "B-c"]);
    expect(t.scheduled).toEqual({ date: "2026-11-03", endDate: "2026-11-05" });
  });
});
