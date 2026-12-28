import { describe, expect, it } from "vitest";
import { parseTaskLine } from "../src/task/parse";

const p = (line: string) => {
  const t = parseTaskLine(line);
  if (!t) throw new Error(`not a task: ${line}`);
  return t;
};

describe("task line recognition", () => {
  it("accepts the usual bullets and statuses", () => {
    expect(p("- [ ] a").status).toBe("todo");
    expect(p("- [x] a").status).toBe("done");
    expect(p("- [X] a").status).toBe("done");
    expect(p("- [/] a").status).toBe("doing");
    expect(p("- [?] a").status).toBe("waiting");
    expect(p("- [-] a").status).toBe("cancelled");
    expect(p("* [ ] a").bullet).toBe("*");
    expect(p("1. [ ] a").bullet).toBe("1.");
  });

  it("treats unknown status characters as to do but keeps them", () => {
    const t = p("- [>] a");
    expect(t.status).toBe("todo");
    expect(t.statusChar).toBe(">");
  });

  it("rejects non-tasks", () => {
    expect(parseTaskLine("- a")).toBeUndefined();
    expect(parseTaskLine("- [ ]")).toBeUndefined();
    expect(parseTaskLine("[ ] a")).toBeUndefined();
    expect(parseTaskLine("text - [ ] a")).toBeUndefined();
  });

  it("handles indentation and callouts", () => {
    expect(p("\t- [ ] a").indentWidth).toBe(4);
    expect(p("    - [ ] a").indentWidth).toBe(4);
    const q = p("> - [ ] quoted 2026-11-03");
    expect(q.quote).toBe("> ");
    expect(q.scheduled?.date).toBe("2026-11-03");
  });
});

describe("ITM metadata", () => {
  it("reads a fully specified ITM task", () => {
    const t = p("- [ ] Draft methods 2026-11-03 14:00 1h30m {2026-11-07} every week p2 #writing ✓2026-11-03");
    expect(t.title).toBe("Draft methods");
    expect(t.scheduled).toEqual({ date: "2026-11-03", start: "14:00" });
    expect(t.durationMinutes).toBe(90);
    expect(t.deadline).toEqual({ date: "2026-11-07" });
    expect(t.repeat).toBe("every week");
    expect(t.priority).toBe(2);
    expect(t.tags).toEqual(["writing"]);
    expect(t.completion).toEqual({ date: "2026-11-03", style: "check" });
  });

  it("reads linked dates", () => {
    const t = p("- [x] Call [[2026-11-03]] 09:30 {[[2026-11-07]] 17:00} ✓[[2026-11-03]]");
    expect(t.scheduled).toEqual({ date: "2026-11-03", start: "09:30", linked: true });
    expect(t.deadline).toEqual({ date: "2026-11-07", time: "17:00", linked: true });
    expect(t.completion).toEqual({ date: "2026-11-03", linked: true, style: "check" });
  });

  it("reads Tasks-style completion", () => {
    expect(p("- [x] a ✅ 2026-11-03").completion).toEqual({ date: "2026-11-03", style: "emoji" });
  });

  it("reads tokens in any order", () => {
    const t = p("- [ ] a #x p1 {2026-11-07} 2026-11-03");
    expect(t.title).toBe("a");
    expect(t.priority).toBe(1);
    expect(t.deadline?.date).toBe("2026-11-07");
    expect(t.scheduled?.date).toBe("2026-11-03");
    expect(t.tags).toEqual(["x"]);
  });

  it("reads several repeat clauses", () => {
    expect(p("- [ ] gym every monday every thursday").repeat).toBe("every monday every thursday");
    expect(p("- [ ] pay every 2 months").repeat).toBe("every 2 months");
    expect(p("- [ ] water every other day").repeat).toBe("every other day");
  });

  it("keeps the legacy ITM destination and block ids", () => {
    const t = p("- [ ] a ~[[Projects/Paper#Plan]] ^abc-123");
    expect(t.destination).toBe("Projects/Paper#Plan");
    expect(t.blockId).toBe("abc-123");
    expect(t.title).toBe("a");
  });

  it("leaves invalid dates and times in the title", () => {
    expect(p("- [ ] a 2026-02-30").scheduled).toBeUndefined();
    expect(p("- [ ] a 2026-02-30").title).toBe("a 2026-02-30");
    expect(p("- [ ] a {soon}").deadline).toBeUndefined();
    expect(p("- [ ] a {soon}").title).toBe("a {soon}");
  });

  it("only takes trailing metadata", () => {
    const t = p("- [ ] Book 2026-11-03 room for #meeting p1");
    expect(t.title).toBe("Book 2026-11-03 room for");
    expect(t.scheduled).toBeUndefined();
    expect(t.tags).toEqual(["meeting"]);
    expect(t.priority).toBe(1);
  });

  it("collects every tag, including mid-title ones", () => {
    expect(p("- [ ] Email #admin about rooms #urgent").allTags).toEqual(["admin", "urgent"]);
  });
});

describe("new Praxis syntax", () => {
  it("reads time ranges", () => {
    expect(p("- [ ] a 2026-11-03 14:00-16:00").scheduled).toEqual({ date: "2026-11-03", start: "14:00", end: "16:00" });
    expect(p("- [ ] a 2026-11-03 9:00–10:30").scheduled).toEqual({ date: "2026-11-03", start: "09:00", end: "10:30" });
  });

  it("reads multi-day spans", () => {
    expect(p("- [ ] a 2026-11-03..2026-11-07").scheduled).toEqual({ date: "2026-11-03", endDate: "2026-11-07" });
    expect(p("- [ ] a [[2026-11-03]]..[[2026-11-07]]").scheduled).toEqual({
      date: "2026-11-03",
      endDate: "2026-11-07",
      linked: true,
    });
  });

  it("rejects spans that end before they start", () => {
    expect(p("- [ ] a 2026-11-07..2026-11-03").scheduled).toBeUndefined();
  });

  it("reads trailing project markers", () => {
    const t = p("- [ ] Send consent forms +Focus +Paper 2026-11-03 14:00-15:00");
    expect(t.title).toBe("Send consent forms");
    expect(t.projects.map((x) => [x.name, x.trailing])).toEqual([
      ["Focus", true],
      ["Paper", true],
    ]);
  });

  it("finds mid-title project markers without removing them from the title", () => {
    const t = p("- [ ] Ask +Focus about rooms 2026-11-03");
    expect(t.title).toBe("Ask +Focus about rooms");
    expect(t.projects).toEqual([{ name: "Focus", from: 10, to: 16, trailing: false }]);
  });

  it("does not mistake sums or C++ for projects", () => {
    expect(p("- [ ] check 2+2 in C++").projects).toEqual([]);
    expect(p("- [ ] give a +1").projects).toEqual([]);
  });

  it("allows hyphens in short names", () => {
    expect(p("- [ ] a +Focus-K").projects[0].name).toBe("Focus-K");
  });

  it("leaves links alone", () => {
    const t = p("- [ ] Read [[Reading notes]] for +Paper 2026-11-03");
    expect(t.title).toBe("Read [[Reading notes]] for");
    expect(t.projects[0].name).toBe("Paper");
  });
});

describe("token positions", () => {
  it("records exact offsets for every token", () => {
    const line = "- [ ] Draft +Paper 2026-11-03 14:00-16:00 {2026-11-07} p2 #w ^id1";
    const t = p(line);
    for (const tok of t.tokens) expect(line.slice(tok.from, tok.to)).toBe(tok.text);
    expect(t.tokens.map((x) => x.kind)).toEqual(["project", "scheduled", "deadline", "priority", "tag", "blockId"]);
    expect(line.slice(t.titleFrom, t.titleTo)).toBe("Draft");
  });
});
