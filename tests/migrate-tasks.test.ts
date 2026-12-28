import { describe, expect, it } from "vitest";
import { convertRecurrence, convertTasksLine, convertTasksNote, isTasksStyle, switchQueryBlocks } from "../src/migrate/tasks";
import { parseTaskLine } from "../src/task/parse";

const conv = (l: string) => convertTasksLine(l);

describe("Tasks lines", () => {
  it("converts due, scheduled, priority and done", () => {
    expect(conv("- [ ] Email the team 📅 2026-11-10").after).toBe("- [ ] Email the team {2026-11-10}");
    expect(conv("- [ ] Draft ⏳ 2026-11-03 📅 2026-11-10 ⏫").after).toBe("- [ ] Draft 2026-11-03 {2026-11-10} p1");
    expect(conv("- [x] Old 🔼 📅 2026-10-01 ✅ 2026-10-02").after).toBe("- [x] Old {2026-10-01} p2 ✅ 2026-10-02");
    expect(conv("- [ ] Low one 🔽").after).toBe("- [ ] Low one p3");
  });

  it("makes a start date the start of a span, or the scheduled date", () => {
    expect(conv("- [ ] Write 🛫 2026-11-03 ⏳ 2026-11-07").after).toBe("- [ ] Write 2026-11-03..2026-11-07");
    expect(conv("- [ ] Write 🛫 2026-11-03 📅 2026-11-10").after).toBe("- [ ] Write 2026-11-03..2026-11-10 {2026-11-10}");
    expect(conv("- [ ] Write 🛫 2026-11-03").after).toBe("- [ ] Write 2026-11-03");
    expect(conv("- [ ] Odd 🛫 2026-11-09 ⏳ 2026-11-03").after).toBe("- [ ] Odd 2026-11-03");
  });

  it("keeps created dates and things Praxis lacks as text", () => {
    const c = conv("- [ ] Thing ➕ 2026-10-01 🆔 abc123 ⛔ xyz 📅 2026-11-10");
    expect(c.after).toBe("- [ ] Thing ➕2026-10-01 🆔 abc123 ⛔ xyz {2026-11-10}");
    expect(c.notes.join(" | ")).toMatch(/created date.*kept as text.*task id.*dependency/);
    // The created date is never read as a scheduled date.
    const t = parseTaskLine(conv("- [ ] Thing ➕ 2026-10-01 📅 2026-11-10").after)!;
    expect(t.scheduled).toBeUndefined();
    expect(t.deadline?.date).toBe("2026-11-10");
    expect(t.title).toContain("➕2026-10-01");
  });

  it("converts repeats, and cancelled tasks", () => {
    expect(conv("- [ ] Water 🔁 every week ⏳ 2026-11-03").after).toBe("- [ ] Water 2026-11-03 every week");
    const wd = conv("- [ ] Bins 🔁 every week on Monday when done 📅 2026-11-02");
    expect(wd.after).toBe("- [ ] Bins {2026-11-02} every monday");
    expect(wd.notes.join()).toMatch(/when done/);
    const odd = conv("- [ ] Odd 🔁 every 3rd Tuesday of the month");
    expect(odd.after).toContain("🔁 every 3rd Tuesday of the month");
    expect(odd.notes.join()).toMatch(/kept as text/);
    expect(conv("- [ ] Dropped ❌ 2026-10-20").after).toBe("- [-] Dropped ✓2026-10-20");
  });

  it("reads Dataview-style fields", () => {
    expect(conv("- [ ] Field style [due:: 2026-11-10] [priority:: high] [created:: 2026-10-01]").after).toBe(
      "- [ ] Field style [created:: 2026-10-01] {2026-11-10} p1",
    );
    expect(conv("- [ ] Paren (scheduled:: 2026-11-03)").after).toBe("- [ ] Paren 2026-11-03");
  });

  it("keeps indentation, quotes, tags, block ids and the result readable by Praxis", () => {
    const c = conv("> \t- [ ] Nested #work 📅 2026-11-10 ^abc");
    expect(c.after).toBe("> \t- [ ] Nested #work {2026-11-10} ^abc");
    const t = parseTaskLine(c.after)!;
    expect(t.tags).toContain("work");
    expect(t.deadline?.date).toBe("2026-11-10");
  });

  it("leaves other lines alone", () => {
    expect(isTasksStyle("- [ ] Praxis line 2026-11-03 {2026-11-10}")).toBe(false);
    expect(isTasksStyle("- [x] Done ✅ 2026-10-01")).toBe(false);
    expect(conv("Just text 📅 2026-11-10").after).toBe("Just text 📅 2026-11-10");
  });

  it("converts a note, skipping code, and finds tasks query blocks", () => {
    const note = ["# Note", "- [ ] A 📅 2026-11-10", "```", "- [ ] In code 📅 2026-11-10", "```", "```tasks", "not done", "due before tomorrow", "```"].join("\n");
    const r = convertTasksNote(note);
    expect(r.changes.map((c) => c.line)).toEqual([1]);
    expect(r.text.split("\n")[3]).toBe("- [ ] In code 📅 2026-11-10");
    expect(r.queries).toEqual([{ line: 5, source: ["not done", "due before tomorrow"] }]);
    expect(switchQueryBlocks(r.text, r.queries).split("\n")[5]).toBe("```praxis");
  });

  it("knows which repeats it can express", () => {
    expect(convertRecurrence("every 2 weeks").repeat).toBe("every 2 weeks");
    expect(convertRecurrence("every weekday").repeat).toMatch(/^every monday/);
    expect(convertRecurrence("every month on the last Friday").repeat).toBeUndefined();
  });
});
