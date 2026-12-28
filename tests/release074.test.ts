import { describe, expect, it } from "vitest";
import { parseQuickAdd, quickAddTask, suggestAt } from "../src/nl/suggest";
import { parseWhen } from "../src/nl/when";

// Tuesday 3 November 2026.
const TODAY = "2026-11-03";
const w = (s: string) => parseWhen(s, TODAY, true);
const hint = (line: string) => suggestAt(line, line.length, TODAY);

describe("lengths in plain words", () => {
  it("makes a span that ends that long after it starts", () => {
    expect(w("next wed for a week")).toEqual({ date: "2026-11-11", endDate: "2026-11-18" });
    expect(w("mon for 2 weeks")).toEqual({ date: "2026-11-09", endDate: "2026-11-23" });
    expect(w("3 dec for 2 months")).toEqual({ date: "2026-12-03", endDate: "2027-02-03" });
    // Days count inclusively (0.7.5): Wednesday for 3 days ends Friday.
    expect(w("tomorrow for 3 days")).toEqual({ date: "2026-11-04", endDate: "2026-11-06" });
    expect(w("fri for a fortnight")).toEqual({ date: "2026-11-06", endDate: "2026-11-20" });
    expect(w("nonsense for a week")).toBeUndefined();
  });

  it("still reads day ranges within a month", () => {
    expect(w("11-15 nov")).toEqual({ date: "2026-11-11", endDate: "2026-11-15" });
  });

  it("gives a time an end, or keeps a length when there's no time", () => {
    expect(w("9am for an hour")).toEqual({ date: TODAY, start: "09:00", end: "10:00" });
    expect(w("tue 2pm for 90 min")).toEqual({ date: TODAY, start: "14:00", end: "15:30" });
    expect(w("tomorrow for an hour")).toEqual({ date: "2026-11-04", durationMinutes: 60 });
    expect(w("for an hour")).toBeUndefined();
  });

  it("offers them while typing", () => {
    expect(hint("- [ ] Conference next wed for a week")).toMatchObject({ insert: "2026-11-11..2026-11-18" });
    expect(hint("- [ ] Call the office 2026-11-05 09:00 for an hour")).toMatchObject({ insert: "2026-11-05 09:00-10:00" });
    expect(hint("- [ ] Call the office tomorrow for an hour")).toMatchObject({ insert: "2026-11-04 1h", label: "Wed 4 Nov · 1 hour" });
    expect(hint("- [ ] Call the office for an hour")).toMatchObject({ insert: "1h", label: "1 hour" });
    expect(hint("- [ ] Read for 2 hours")).toMatchObject({ insert: "2h", label: "2 hours" });
  });

  it("reads them in Quick add", () => {
    expect(parseQuickAdd("Conference next wed for a week", TODAY)!.scheduled).toEqual({ date: "2026-11-11", endDate: "2026-11-18" });
    const t = parseQuickAdd("Call the bank tomorrow for an hour p2", TODAY)!;
    expect(t).toMatchObject({ title: "Call the bank", scheduled: { date: "2026-11-04" }, durationMinutes: 60, priority: 2 });
    expect(parseQuickAdd("Read for 2 hours", TODAY)).toMatchObject({ title: "Read", durationMinutes: 120 });
  });
});

describe("new task from a calendar slot", () => {
  const slot = { date: "2026-11-12", start: "14:00", end: "15:00" };
  it("keeps the slot's day for a time typed without a date", () => {
    expect(quickAddTask("Meeting 9am for 3h", TODAY, false, slot)!.scheduled).toEqual({ date: "2026-11-12", start: "09:00", end: "12:00" });
    expect(quickAddTask("Meeting 4pm", TODAY, false, slot)!.scheduled).toEqual({ date: "2026-11-12", start: "16:00" });
  });
  it("uses a typed date instead", () => {
    expect(quickAddTask("Meeting fri 9am", TODAY, false, slot)!.scheduled).toEqual({ date: "2026-11-06", start: "09:00" });
  });
  it("uses the whole slot when nothing is typed, or stretches it by a length", () => {
    expect(quickAddTask("Meeting", TODAY, false, slot)!.scheduled).toEqual({ ...slot, linked: undefined });
    const t = quickAddTask("Meeting for 2 hours", TODAY, false, slot)!;
    expect(t.scheduled).toMatchObject({ date: "2026-11-12", start: "14:00", end: "16:00" });
    expect(t.durationMinutes).toBeUndefined();
  });
  it("defaults to today without a slot", () => {
    expect(quickAddTask("Meeting 9am for 3h", TODAY, false)!.scheduled).toEqual({ date: TODAY, start: "09:00", end: "12:00" });
  });
});

import { buildModel } from "../src/model/build";
import { changedRegion, editNote, readNoteBlock, rewriteTask } from "../src/task/note";
import { parseTaskLine } from "../src/task/parse";
import { updateTaskLine } from "../src/task/update";
import { note as noteInput } from "./helpers/notes";

describe("task notes on the line", () => {
  it("keeps the note out of the title", () => {
    const t = parseTaskLine("- [ ] Call the bank 2026-11-05 p2 note: ask about the fees ^b1")!;
    expect(t).toMatchObject({ title: "Call the bank", note: "ask about the fees", priority: 2, blockId: "b1" });
    expect(t.scheduled?.date).toBe("2026-11-05");
    expect(t.tokens.map((x) => x.kind)).toEqual(["scheduled", "priority", "note", "blockId"]);
    const line = "- [ ] Call the bank Note: fees";
    const u = parseTaskLine(line)!;
    expect(u).toMatchObject({ title: "Call the bank", note: "fees" });
    for (const tok of u.tokens) expect(line.slice(tok.from, tok.to)).toBe(tok.text);
  });
  it("needs a title before it", () => {
    expect(parseTaskLine("- [ ] note: buy milk")!.title).toBe("note: buy milk");
    expect(parseTaskLine("- [ ] note: buy milk")!.note).toBeUndefined();
    expect(parseTaskLine("- [ ] Write the footnote:s")!.note).toBeUndefined();
  });
  it("is changed, added and removed in place", () => {
    expect(updateTaskLine("- [ ] Call 2026-11-05 Note: fees ^b1", { note: "fees and card" })).toBe("- [ ] Call 2026-11-05 Note: fees and card ^b1");
    expect(updateTaskLine("- [ ] Call 2026-11-05 ^b1", { note: "fees" })).toBe("- [ ] Call 2026-11-05 note: fees ^b1");
    expect(updateTaskLine("- [ ] Call 2026-11-05 note: fees", { note: null })).toBe("- [ ] Call 2026-11-05");
    expect(updateTaskLine("- [ ] Call note: fees", { scheduled: { date: "2026-11-06" } })).toBe("- [ ] Call 2026-11-06 note: fees");
  });
});

describe("task notes under the task", () => {
  const lines = [
    "- [ ] Call the bank",
    "\t- [ ] Find the account number",
    "\t\tnote: in the blue folder",
    "\tnote: ask about the fees",
    "\t\tand the new card",
    "\t- [ ] Later subtask",
    "- [ ] Next",
  ];
  it("reads the note, not a subtask's", () => {
    expect(readNoteBlock(lines, 0)).toMatchObject({ text: "ask about the fees\nand the new card", from: 3, to: 4, indent: "\t", bullet: "" });
    expect(readNoteBlock(lines, 1)).toMatchObject({ text: "in the blue folder", from: 2, to: 2 });
    expect(readNoteBlock(lines, 5)).toBeUndefined();
    expect(readNoteBlock(["- [ ] A", "    - note: plain bullet"], 0)).toMatchObject({ text: "plain bullet", bullet: "- " });
    expect(readNoteBlock(["- [ ] A", "", "\tnote: too far"], 0)).toBeUndefined();
  });
  it("shows in the index, out of the title", () => {
    const m = buildModel([noteInput("a.md", lines.join("\n"))], { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined });
    const t = m.tasks.find((x) => x.title === "Call the bank")!;
    expect(t.note).toBe("ask about the fees\nand the new card");
    expect(m.tasks.find((x) => x.title === "Later subtask")!.parentId).toBe(t.id);
    const both = buildModel([noteInput("b.md", "- [ ] A note: first\n\tnote: second")], { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined });
    expect(both.tasks[0]).toMatchObject({ title: "A", note: "first\nsecond" });
  });
  const set = (ls: string[], at: number, text: string) => editNote(ls, at, text, (l, n) => updateTaskLine(l, { note: n }));
  it("is written by the editor", () => {
    // A one-line note on the line stays there.
    expect(set(["- [ ] A note: x", "- [ ] B"], 0, "y")).toEqual(["- [ ] A note: y", "- [ ] B"]);
    // Several lines go under the task, and the line's note moves down.
    expect(set(["- [ ] A note: x", "- [ ] B"], 0, "y\nz")).toEqual(["- [ ] A", "\tnote: y", "\t\tz", "- [ ] B"]);
    // A new note goes under the task, indented to match.
    expect(set(["    - [ ] A", "- [ ] B"], 0, "new")).toEqual(["    - [ ] A", "        note: new", "- [ ] B"]);
    // An existing block keeps its style.
    expect(set(["- [ ] A", "  - note: old", "    more", "- [ ] B"], 0, "fresh")).toEqual(["- [ ] A", "  - note: fresh", "- [ ] B"]);
    // Empty removes it, wherever it is.
    expect(set(["- [ ] A note: x", "\tnote: y", "- [ ] B"], 0, "")).toEqual(["- [ ] A", "- [ ] B"]);
  });
  it("keeps a repeating task's next occurrence below the note, and records only what changed", () => {
    const before = ["# Day", "- [ ] Water every week", "\tnote: the big plant too", "Text"];
    const after = rewriteTask(before, 1, () => ["- [x] Water every week ✓2026-11-03", "- [ ] Water 2026-11-10 every week"]);
    expect(after).toEqual(["# Day", "- [x] Water every week ✓2026-11-03", "\tnote: the big plant too", "- [ ] Water 2026-11-10 every week", "Text"]);
    expect(changedRegion(before, after)).toEqual({ at: 1, before: ["- [ ] Water every week", "\tnote: the big plant too"], after: ["- [x] Water every week ✓2026-11-03", "\tnote: the big plant too", "- [ ] Water 2026-11-10 every week"] });
  });
});
