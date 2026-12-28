import { afterEach, describe, expect, it } from "vitest";
import { convertOnLeave, parseQuickAdd, suggestAt, unreadSettings } from "../src/nl/suggest";
import { parseRemindWords, setRemindDefaultTime } from "../src/nl/remindWords";

const TODAY = "2026-12-02"; // a Wednesday

describe("0.8.12 Quick add: the reported line", () => {
  it("reads every part of 'Peer review due 11 Dec +admin p2 remind me next Monday'", () => {
    expect(parseQuickAdd("Peer review due 11 Dec +admin p2 remind me next Monday", TODAY)).toEqual({
      title: "Peer review",
      projects: ["admin"],
      tags: [],
      priority: 2,
      deadline: { date: "2026-12-11" },
      reminders: [{ kind: "fixed", date: "2026-12-07", time: "09:00" }],
    });
  });
  it("reads the same parts in another order", () => {
    const t = parseQuickAdd("Peer review +admin p2 remind me next Monday 10am due 11 Dec", TODAY)!;
    expect(t.title).toBe("Peer review");
    expect(t.priority).toBe(2);
    expect(t.deadline).toEqual({ date: "2026-12-11" });
    expect(t.reminders).toEqual([{ kind: "fixed", date: "2026-12-07", time: "10:00" }]);
  });
});

describe("0.8.12 reminders with a day and no time", () => {
  afterEach(() => setRemindDefaultTime());
  it("go off at the default time", () => {
    expect(parseRemindWords("remind me next monday", TODAY)).toEqual([{ kind: "fixed", date: "2026-12-07", time: "09:00" }]);
    expect(parseRemindWords("remind me on 7 dec", TODAY)).toEqual([{ kind: "fixed", date: "2026-12-07", time: "09:00" }]);
    expect(parseRemindWords("remind me tomorrow", TODAY)).toEqual([{ kind: "fixed", date: "2026-12-03", time: "09:00" }]);
  });
  it("use the setting's time", () => {
    setRemindDefaultTime("08:15");
    expect(parseRemindWords("remind me friday", TODAY)).toEqual([{ kind: "fixed", date: "2026-12-04", time: "08:15" }]);
  });
  it("still leave what isn't a reminder", () => {
    for (const s of ["remind me", "remind me later", "remind Ana about the rota", "remind me yesterday", "remind me next week for 3 days"]) {
      expect(parseRemindWords(s, TODAY)).toBeUndefined();
    }
  });
});

describe("0.8.12 markers anywhere in Quick add", () => {
  it("reads p1–p3 and {deadline} mid-line", () => {
    expect(parseQuickAdd("Email p1 the team about it", TODAY)).toMatchObject({ title: "Email the team about it", priority: 1 });
    expect(parseQuickAdd("Email {fri} the team", TODAY)).toMatchObject({ title: "Email the team", deadline: { date: "2026-12-04" } });
  });
  it("never takes the first word, and keeps mid-title +Short and #tags", () => {
    expect(parseQuickAdd("p1 review", TODAY)).toMatchObject({ title: "p1 review" });
    expect(parseQuickAdd("Ask +Survey team about rooms p2", TODAY)).toMatchObject({ title: "Ask +Survey team about rooms", priority: 2 });
    expect(parseQuickAdd("Read #book club p3", TODAY)).toMatchObject({ title: "Read #book club", priority: 3 });
  });
  it("leaves a {…} that isn't one day", () => {
    expect(parseQuickAdd("Plan {big idea} p2", TODAY)).toMatchObject({ title: "Plan {big idea}", priority: 2 });
  });
});

describe("0.8.12 'due' deadlines", () => {
  it("in Quick add", () => {
    expect(parseQuickAdd("Pay rent due fri", TODAY)).toMatchObject({ title: "Pay rent", deadline: { date: "2026-12-04" } });
    expect(parseQuickAdd("Pay rent due on 11 dec", TODAY)).toMatchObject({ title: "Pay rent", deadline: { date: "2026-12-11" } });
    expect(parseQuickAdd("Pay rent due by 5pm fri", TODAY)).toMatchObject({ title: "Pay rent", deadline: { date: "2026-12-04", time: "17:00" } });
  });
  it("in the hint and on leaving the line", () => {
    const line = "- [ ] Pay rent due fri";
    expect(suggestAt(line, line.length, TODAY)).toMatchObject({ kind: "deadline", insert: "{2026-12-04}" });
    expect(convertOnLeave(line, TODAY)).toMatchObject({ kind: "deadline", insert: "{2026-12-04}" });
  });
  it("leaves titles that only start with Due", () => {
    expect(parseQuickAdd("Due diligence review tomorrow", TODAY)).toMatchObject({ title: "Due diligence review", scheduled: { date: "2026-12-03" } });
    expect(parseQuickAdd("Check what's due", TODAY)).toMatchObject({ title: "Check what's due" });
  });
});

describe("0.8.12 by sat / by sun on leaving the line", () => {
  it("are written out; the words alone are not", () => {
    expect(convertOnLeave("- [ ] Finish report by sun", TODAY)).toMatchObject({ insert: "{2026-12-06}" });
    expect(convertOnLeave("- [ ] Report due sat", TODAY)).toMatchObject({ insert: "{2026-12-05}" });
    expect(convertOnLeave("- [ ] Watch the sun", TODAY)).toBeUndefined();
    expect(convertOnLeave("- [ ] Draft the weekly", TODAY)).toBeUndefined();
  });
});

describe("0.8.12 what Quick add didn't read", () => {
  it("names reminder phrases, p1–p3 and {…} left in the title", () => {
    expect(unreadSettings("Peer review remind me sometime")).toEqual(["remind me sometime"]);
    expect(unreadSettings("Plan {big idea}")).toEqual(["{big idea}"]);
    expect(unreadSettings("p1 review")).toEqual([]);
    expect(unreadSettings("Remind Ana about the rota")).toEqual([]);
    expect(unreadSettings("Ask +Survey team")).toEqual([]);
  });
  it("is empty for the reported line once read", () => {
    expect(unreadSettings(parseQuickAdd("Peer review due 11 Dec +admin p2 remind me next Monday", TODAY)!.title)).toEqual([]);
  });
});

import { duplicateLine, insertDuplicate } from "../src/task/duplicate";

describe("0.8.12 Duplicate", () => {
  it("copies the line open, without its done date or block id", () => {
    expect(duplicateLine("- [x] Send slides +Train 2026-12-03 p1 ✓2026-12-02 ^abc123")).toBe("- [ ] Send slides +Train 2026-12-03 p1");
    expect(duplicateLine("Just text")).toBeUndefined();
  });
  it("goes after the task and its subtasks, at the task's indent", () => {
    const lines = ["# Plan", "- [ ] Parent 2026-12-03", "    - [ ] Child", "    note: x", "- [ ] Next"];
    expect(insertDuplicate(lines, 1)).toEqual({
      lines: ["# Plan", "- [ ] Parent 2026-12-03", "    - [ ] Child", "    note: x", "- [ ] Parent 2026-12-03", "- [ ] Next"],
      at: 4,
    });
    expect(insertDuplicate(["\t- [ ] Sub"], 0)!.lines).toEqual(["\t- [ ] Sub", "\t- [ ] Sub"]);
  });
  it("keeps a repeat", () => {
    expect(duplicateLine("- [ ] Water plants 2026-12-03 every week")).toBe("- [ ] Water plants 2026-12-03 every week");
  });
});

import { chipSpecs, noteLineChip } from "../src/editor/chipSpecs";

describe("0.8.12 task notes in Live Preview", () => {
  const model = { tasks: [], byId: new Map(), projects: new Map(), byShort: new Map(), projectTasks: new Map(), projectOrder: new Map(), statuses: [] } as never;
  it("a note on the line is a chip with the whole note as its tooltip", () => {
    const line = "- [ ] Call the bank 2026-12-03 note: ask about the fee on the joint account and the overdraft";
    const note = chipSpecs(line, model, TODAY, () => undefined).find((c) => c.kind === "note")!;
    expect(line.slice(note.from, note.to)).toMatch(/^note: ask/);
    expect(note.label.endsWith("…")).toBe(true);
    expect(note.title).toBe("ask about the fee on the joint account and the overdraft");
  });
  it("a note under its task gets a Note label in place of 'note:'", () => {
    const doc = ["- [ ] Call the bank", "    - [ ] Find the letter", "    - note: ask about the fee", "        and the overdraft", "", "    note: not a task's"];
    const at = (n: number) => doc[n];
    const c = noteLineChip(at, 2)!;
    expect(c).toMatchObject({ kind: "notelabel", label: "Note" });
    expect(doc[2].slice(c.from, c.to)).toBe("- note: ");
    expect(noteLineChip(at, 3)).toBeUndefined();
    expect(noteLineChip(at, 5)).toBeUndefined();
    expect(noteLineChip((n) => ["Some text", "    note: x"][n], 1)).toBeUndefined();
  });
});

import { edgeScrollStep } from "../src/calendar/layout";

describe("0.8.12 the month scrolls by itself while dragging", () => {
  it("only near the edges, faster deeper in, and not past what's drawn", () => {
    expect(edgeScrollStep(300, 26, 600, 100, 1000)).toBe(0);
    expect(edgeScrollStep(40, 26, 600, 100, 1000)).toBeLessThan(0);
    expect(edgeScrollStep(590, 26, 600, 100, 1000)).toBeGreaterThan(0);
    expect(edgeScrollStep(599, 26, 600, 100, 1000)).toBeGreaterThan(edgeScrollStep(560, 26, 600, 100, 1000));
    expect(edgeScrollStep(40, 26, 600, 0, 1000)).toBe(0);
    expect(edgeScrollStep(590, 26, 600, 1000, 1000)).toBe(0);
  });
});
