import { describe, expect, it } from "vitest";
import { ShortTracker } from "../src/model/shortRename";
import { buildModel } from "../src/model/build";
import { parseTaskLine } from "../src/task/parse";
import { daysBefore, doneTasksBefore, planCleanup } from "../src/task/cleanup";
import { tasksRecurrence, toTasksLine, toTasksNote } from "../src/migrate/toTasks";
import { convertTasksLine } from "../src/migrate/tasks";
import { readNoteBlock } from "../src/task/note";

const P = (shorts: string[]): [string, string[]][] => [["p.md", shorts]];

describe("0.8: a short renamed in the note's properties", () => {
  it("is seen as a plain rename", () => {
    const t = new ShortTracker();
    expect(t.seen(P(["Old"]))).toBe(false);
    expect(t.seen(P(["New"]))).toBe(true);
    expect(t.settle(P(["New"]))).toEqual([{ path: "p.md", old: "Old", now: "New" }]);
    expect(t.settle(P(["New"]))).toEqual([]);
  });

  it("survives the note not being a project for a moment (half-typed properties)", () => {
    const t = new ShortTracker();
    t.seen(P(["Old"]));
    expect(t.seen([])).toBe(false);
    expect(t.settle([])).toEqual([]);
    expect(t.seen(P(["New"]))).toBe(true);
    expect(t.settle(P(["New"]))).toEqual([{ path: "p.md", old: "Old", now: "New" }]);
  });

  it("survives the short being empty for a while", () => {
    const t = new ShortTracker();
    t.seen(P(["Old"]));
    expect(t.seen(P([]))).toBe(true);
    expect(t.settle(P([]))).toEqual([]);
    t.seen(P(["New"]));
    expect(t.settle(P(["New"]))).toEqual([{ path: "p.md", old: "Old", now: "New" }]);
  });

  it("leaves our own changes, added shorts and renamed notes alone", () => {
    const t = new ShortTracker();
    t.seen(P(["Old"]));
    t.set("p.md", ["New"]);
    expect(t.seen(P(["New"]))).toBe(false);
    t.seen(P(["New", "Extra"]));
    expect(t.settle(P(["New", "Extra"]))).toEqual([]);
    t.renamed("p.md", "q.md");
    expect(t.seen([["q.md", ["New", "Extra"]]])).toBe(false);
    expect(t.settle([["q.md", ["Newer"]]])).toEqual([{ path: "q.md", old: "New", now: "Newer" }]);
  });
});

function model(text: string) {
  const lines = text.split("\n");
  const tasks = lines
    .map((l, line) => ({ l, line }))
    .filter(({ l }) => parseTaskLine(l))
    .map(({ l, line }) => {
      const parsed = parseTaskLine(l)!;
      let parentLine = -1;
      for (let i = line - 1; i >= 0; i--) {
        const p = parseTaskLine(lines[i]);
        if (p && p.indentWidth < parsed.indentWidth) {
          parentLine = i;
          break;
        }
      }
      return { line, parentLine, parsed, noteBlock: readNoteBlock(lines, line) };
    });
  return buildModel([{ path: "a.md", basename: "a", frontmatter: undefined, tags: [], headings: [], tasks }], { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined });
}

describe("0.8: delete old done tasks", () => {
  const text = [
    "- [x] Old one ✓2026-09-01",
    "\tnote: with a note",
    "- [x] Recent ✓2026-11-10",
    "- [x] No date",
    "- [-] Dropped ✓2026-08-01",
    "- [ ] Open",
    "- [x] Parent ✓2026-09-02",
    "\t- [x] Child ✓2026-09-02",
    "- [x] Parent with open child ✓2026-09-02",
    "\t- [ ] Still open",
    "- [ ] Open parent",
    "\t- [x] Done child ✓2026-09-03",
    "Last",
  ].join("\n");
  const m = model(text);
  const items = doneTasksBefore(m, "2026-10-15");

  it("lists finished tasks before the day, ticked; undated ones unticked; later ones not at all", () => {
    expect(items.map((i) => [i.title, i.ticked])).toEqual([
      ["Old one", true],
      ["No date", false],
      ["Dropped", true],
      ["Parent", true],
      ["Done child", true],
    ]);
    expect(items.find((i) => i.title === "Parent")!.subtasks).toBe(1);
    expect(items.find((i) => i.title === "Dropped")!.status).toBe("cancelled");
  });

  it("removes the ticked ones with their notes and subtasks, and nothing else", () => {
    const [c] = planCleanup(new Map([["a.md", text]]), items.filter((i) => i.ticked));
    expect(c.text).toBe(["- [x] Recent ✓2026-11-10", "- [x] No date", "- [ ] Open", "- [x] Parent with open child ✓2026-09-02", "\t- [ ] Still open", "- [ ] Open parent", "Last"].join("\n"));
    expect(c.lines).toHaveLength(4);
  });

  it("leaves a task that moved meanwhile", () => {
    expect(planCleanup(new Map([["a.md", "New first line\n" + text]]), items)).toEqual([]);
  });

  it("counts days back", () => {
    expect(daysBefore("2026-11-15", 30)).toBe("2026-10-16");
  });
});

describe("0.8: back to the Tasks format", () => {
  it("writes repeats the Tasks way", () => {
    expect(tasksRecurrence("every week")).toBe("every week");
    expect(tasksRecurrence("every other week")).toBe("every 2 weeks");
    expect(tasksRecurrence("every 3 days")).toBe("every 3 days");
    expect(tasksRecurrence("every monday every friday")).toBe("every week on Monday, Friday");
    expect(tasksRecurrence("every other tuesday")).toBe("every 2 weeks on Tuesday");
    expect(tasksRecurrence("every monday every other friday")).toBeUndefined();
  });

  it("converts dates, deadlines, priority and completion", () => {
    expect(toTasksLine("- [ ] Write report +Survey 2026-11-20 {2026-11-27} p1 #work").after).toBe("- [ ] Write report +Survey #work ⏫ ⏳ 2026-11-20 📅 2026-11-27");
    expect(toTasksLine("- [x] Done thing 2026-11-01 ✓2026-11-02").after).toBe("- [x] Done thing ⏳ 2026-11-01 ✅ 2026-11-02");
    expect(toTasksLine("\t- [ ] Linked [[2026-11-20]] p3 ^abc").after).toBe("\t- [ ] Linked 🔽 ⏳ 2026-11-20 ^abc");
  });

  it("a span's last day is the due date; times and until are kept as text", () => {
    expect(toTasksLine("- [ ] Trip 2026-11-20..2026-11-24").after).toBe("- [ ] Trip 🛫 2026-11-20 📅 2026-11-24");
    const timed = toTasksLine("- [ ] Class 2026-11-20 14:00-15:30 every week until 2026-12-18 skip 2026-11-27");
    expect(timed.after).toBe("- [ ] Class 14:00-15:30 until 2026-12-18 skip 2026-11-27 🔁 every week ⏳ 2026-11-20");
    expect(timed.notes.length).toBe(3);
    expect(toTasksLine("- [ ] Both 2026-11-20..2026-11-24 {2026-11-30}").after).toBe("- [ ] Both (until 2026-11-24) 🛫 2026-11-20 📅 2026-11-30");
  });

  it("leaves plain tasks, other lines and code blocks alone", () => {
    expect(toTasksLine("- [ ] Just a task +Survey #tag").after).toBe("- [ ] Just a task +Survey #tag");
    expect(toTasksLine("Some text 2026-11-20").after).toBe("Some text 2026-11-20");
    const note = ["- [ ] A 2026-11-20", "```js", "- [ ] B 2026-11-20", "```"].join("\r\n");
    const r = toTasksNote(note);
    expect(r.changes).toHaveLength(1);
    expect(r.text).toBe(["- [ ] A ⏳ 2026-11-20", "```js", "- [ ] B 2026-11-20", "```"].join("\r\n"));
    // 0.8.11: a praxis query block becomes a tasks block; what's inside isn't read as tasks.
    const q = toTasksNote(["```praxis", "- [ ] B 2026-11-20", "```"].join("\n"));
    expect(q.text).toBe(["```tasks", "- [ ] B 2026-11-20", "```"].join("\n"));
  });

  it("round-trips the plain cases through the From Tasks converter", () => {
    for (const line of ["- [ ] Write report 2026-11-20 {2026-11-27} p1", "- [ ] Weekly 2026-11-20 every week p2", "- [x] Done 2026-11-01 ✓2026-11-02"]) {
      const back = convertTasksLine(toTasksLine(line).after).after;
      const a = parseTaskLine(back)!;
      const b = parseTaskLine(line)!;
      expect([a.title, a.scheduled?.date, a.deadline?.date, a.repeat, a.priority, a.completion?.date]).toEqual([b.title, b.scheduled?.date, b.deadline?.date, b.repeat, b.priority, b.completion?.date]);
    }
  });
});

import { buildGuide, guideSlots, guideStart, guideTrigger, guideTriggerInLine, slotPreview } from "../src/nl/guide";

describe("0.8: guided repeats and spans", () => {
  const today = "2026-11-15"; // a Sunday

  it("opens on a repeat, a keyword or span; from is only offered", () => {
    expect(guideTrigger("Standup every day", 17)).toMatchObject({ kind: "repeat", from: 8, to: 17, repeat: "every day", offer: false });
    expect(guideTrigger("Standup every other week ", 25)).toMatchObject({ kind: "repeat", repeat: "every other week" });
    expect(guideTrigger("Water plants every 3 days", 25)).toMatchObject({ repeat: "every 3 days" });
    expect(guideTrigger("Standup recur", 13)).toMatchObject({ kind: "repeat", from: 8 });
    expect(guideTrigger("Standup recur", 13)!.repeat).toBeUndefined();
    expect(guideTrigger("Trip span", 9)).toMatchObject({ kind: "span", from: 5, offer: false });
    expect(guideTrigger("Email from", 10)).toMatchObject({ kind: "span", offer: true });
  });

  it("stays shut mid-text, inside words and for other repeats", () => {
    expect(guideTrigger("Standup every day now", 17)).toBeUndefined();
    expect(guideTrigger("Lifespan", 8)).toBeUndefined();
    expect(guideTrigger("Standup every monday", 20)).toBeUndefined();
    expect(guideTrigger("Standup every day until fri", 27)).toBeUndefined();
    expect(guideTriggerInLine("Not a task every day", 20)).toBeUndefined();
    expect(guideTriggerInLine("- [ ] Standup every day", 23)).toMatchObject({ from: 14, to: 23 });
  });

  it("takes a date just before the trigger as the start", () => {
    const t = guideTrigger("Standup 2026-11-16 09:00 every day", 34)!;
    expect(t).toMatchObject({ from: 8, date: "2026-11-16", time: "09:00" });
    expect(guideStart(t)).toEqual({ from: "2026-11-16", at: "09:00" });
  });

  it("has the slots in order", () => {
    expect(guideSlots(guideTrigger("x every day", 11)!).map((s) => s.slot)).toEqual(["from", "until", "at"]);
    expect(guideSlots(guideTrigger("x recur", 7)!).map((s) => s.slot)).toEqual(["repeat", "from", "until", "at"]);
    expect(guideSlots(guideTrigger("x span", 6)!).map((s) => s.slot)).toEqual(["from", "to"]);
  });

  it("reads each slot", () => {
    expect(slotPreview("from", "tomorrow", today)).toEqual({ ok: true, text: "Mon 16 Nov" });
    expect(slotPreview("at", "9", today)).toEqual({ ok: true, text: "09:00" });
    expect(slotPreview("at", "2-3pm", today).text).toBe("14:00–15:00");
    expect(slotPreview("repeat", "weekly", today)).toEqual({ ok: true, text: "every week" });
    expect(slotPreview("until", "blah", today).ok).toBe(false);
    expect(slotPreview("until", "", today)).toEqual({ ok: true, text: "" });
  });

  it("writes the result in the settled order", () => {
    const t = guideTrigger("x every day", 11)!;
    expect(buildGuide(t, {}, today)).toEqual({ insert: "every day" });
    expect(buildGuide(t, { from: "tomorrow", until: "fri" }, today)).toEqual({ insert: "2026-11-16 every day until 2026-11-20" });
    expect(buildGuide(t, { from: "tomorrow", until: "fri", at: "9" }, today)).toEqual({ insert: "2026-11-16 09:00 every day until 2026-11-20" });
    // With no start said, a plain interval starts today, as in the hint.
    expect(buildGuide(t, { until: "20 nov" }, today).insert).toBe("2026-11-15 every day until 2026-11-20");
    expect(buildGuide(t, { from: "tomorrow" }, today, true).insert).toBe("[[2026-11-16]] every day");
    expect(buildGuide(t, { until: "nonsense" }, today)).toMatchObject({ bad: "until" });
  });

  it("a keyword needs the repeat; a span needs both ends", () => {
    const k = guideTrigger("x recur", 7)!;
    expect(buildGuide(k, {}, today)).toMatchObject({ bad: "repeat" });
    expect(buildGuide(k, { repeat: "every 2 weeks", from: "mon" }, today).insert).toBe("2026-11-16 every 2 weeks");
    const s = guideTrigger("x span", 6)!;
    expect(buildGuide(s, { from: "mon" }, today)).toMatchObject({ bad: "to" });
    expect(buildGuide(s, { from: "mon", to: "fri" }, today)).toEqual({ insert: "2026-11-16..2026-11-20" });
    expect(buildGuide(s, { from: "fri", to: "mon" }, today).insert).toBe("2026-11-20..2026-11-23");
    expect(buildGuide(s, { from: "mon", to: "soonish" }, today)).toMatchObject({ bad: "to" });
  });
});
