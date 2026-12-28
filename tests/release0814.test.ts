import { describe, expect, it } from "vitest";
import { applyQuickFields, isMarker, readQuickField, removeWords, takeFromLine } from "../src/nl/quickFields";
import { parseQuickAdd, QuickField, quickAddTask } from "../src/nl/suggest";

const T = "2026-12-16"; // a Wednesday
const skip = (...f: QuickField[]) => ({ skip: new Set(f) });

describe("0.8.14 Quick add: a field cleared or set by hand leaves its words in the title", () => {
  it("reads 'next week' as a date unless When is skipped", () => {
    expect(parseQuickAdd("Organise cover for next week", T)!.scheduled?.date).toBe("2026-12-21");
    const q = parseQuickAdd("Organise cover for next week", T, false, undefined, skip("when"))!;
    expect(q.title).toBe("Organise cover for next week");
    expect(q.scheduled).toBeUndefined();
  });

  it("skips each kind of field on its own", () => {
    const line = "Email the team +Survey fri 10am {mon} weekly remind me 1 hour before p1 #admin";
    const all = parseQuickAdd(line, T)!;
    expect(all).toMatchObject({ title: "Email the team", projects: ["Survey"], priority: 1, tags: ["admin"], repeat: "every week" });
    expect(parseQuickAdd(line, T, false, undefined, skip("priority"))!.priority).toBeUndefined();
    expect(parseQuickAdd(line, T, false, undefined, skip("deadline"))!.deadline).toBeUndefined();
    const noRemind = parseQuickAdd("Call Tim tomorrow 5pm remind me 1 hour before", T, false, undefined, skip("remind"))!;
    expect(noRemind.reminders).toBeUndefined();
    expect(noRemind.title).toBe("Call Tim tomorrow 5pm remind me 1 hour before");
  });

  it("a repeat is read with When skipped, and When without Repeats", () => {
    const r = parseQuickAdd("Water plants tomorrow every week", T, false, undefined, skip("when"))!;
    expect(r.repeat).toBe("every week");
    expect(r.scheduled).toBeUndefined();
    expect(r.title).toBe("Water plants tomorrow");
  });

  it("records the words each field came from", () => {
    const phrases: Partial<Record<QuickField, string[]>> = {};
    parseQuickAdd("Peer review due 11 Dec +Survey p2 remind me next Monday", T, false, undefined, { phrases });
    expect(phrases.project).toEqual(["+Survey"]);
    expect(phrases.priority).toEqual(["p2"]);
    expect(phrases.deadline?.[0]).toMatch(/due 11 Dec/);
    expect(phrases.remind?.[0]).toBe("remind me next Monday");
  });

  it("the calendar's slot isn't used once When is set or cleared by hand", () => {
    const slot = { date: "2026-12-18", start: "14:00", end: "15:00" };
    expect(quickAddTask("Sorting", T, false, slot)!.scheduled?.date).toBe("2026-12-18");
    expect(quickAddTask("Sorting", T, false, slot, skip("when"))!.scheduled).toBeUndefined();
  });
});

describe("0.8.14 Quick add: reading past a reminder it can't read", () => {
  it("still reads the deadline before 'remind me sometime'", () => {
    const q = parseQuickAdd("Peer review due 11 Dec p2 remind me sometime", T)!;
    expect(q.deadline?.date).toBe("2027-12-11"); // 11 Dec has passed this year
    expect(q.priority).toBe(2);
    expect(q.title).toBe("Peer review remind me sometime");
  });
  it("reads a date before it too, and leaves an ordinary title alone", () => {
    const q = parseQuickAdd("Call the bank fri remind me whenever", T)!;
    expect(q.scheduled?.date).toBe("2026-12-18");
    expect(q.title).toBe("Call the bank remind me whenever");
    expect(parseQuickAdd("Remind me to call", T)!.title).toBe("Remind me to call");
  });
});

describe("0.8.14 Quick add's field boxes", () => {
  it("reads each box, and says why it can't", () => {
    expect(readQuickField("when", "fri 10am", T)).toMatchObject({ ok: true, patch: { scheduled: { date: "2026-12-18", start: "10:00" } } });
    expect(readQuickField("when", "2026-12-28 09:30", T)).toMatchObject({ ok: true, patch: { scheduled: { date: "2026-12-28", start: "09:30" } } });
    expect(readQuickField("when", "tomorrow every week", T)).toMatchObject({ ok: true, patch: { repeat: "every week", scheduled: { date: "2026-12-17" } } });
    expect(readQuickField("when", "blue", T).ok).toBe(false);
    expect(readQuickField("deadline", "15 dec 5pm", T)).toMatchObject({ ok: true, patch: { deadline: { date: "2027-12-15", time: "17:00" } } });
    expect(readQuickField("deadline", "mon..fri", T).ok).toBe(false);
    expect(readQuickField("repeat", "every monday", T)).toMatchObject({ ok: true, patch: { repeat: "every monday" } });
    expect(readQuickField("priority", "Medium", T)).toMatchObject({ ok: true, patch: { priority: 2 } });
    expect(readQuickField("priority", "p3", T)).toMatchObject({ ok: true, patch: { priority: 3 } });
    expect(readQuickField("project", "+Survey admin", T)).toMatchObject({ ok: true, patch: { projects: ["Survey", "admin"] } });
    expect(readQuickField("project", "+1x", T).ok).toBe(false);
    expect(readQuickField("tags", "#admin home", T)).toMatchObject({ ok: true, patch: { tags: ["admin", "home"] } });
    expect(readQuickField("remind", "2026-12-28 09:00", T)).toMatchObject({ ok: true, patch: { reminders: [{ kind: "fixed", date: "2026-12-28", time: "09:00" }] } });
    expect(readQuickField("remind", "whenever", T).ok).toBe(false);
  });

  it("an empty box clears the field", () => {
    const parsed = parseQuickAdd("Organise cover for next week", T, false, undefined, skip("when"))!;
    const { task } = applyQuickFields({ ...parsed, scheduled: { date: "2026-12-21" } }, { when: "" }, T);
    expect(task.scheduled).toBeUndefined();
    expect(task.title).toBe("Organise cover for next week");
  });

  it("puts the boxes on the task, the reminder counted from the dates set by hand", () => {
    const parsed = parseQuickAdd("Organise cover", T, false, undefined, skip("when", "remind"))!;
    const { task, errors } = applyQuickFields(parsed, { when: "fri 10am", remind: "15 min before" }, T);
    expect(errors).toEqual({});
    expect(task.scheduled).toMatchObject({ date: "2026-12-18", start: "10:00" });
    expect(task.reminders?.[0]).toMatchObject({ kind: "before", minutes: 15 });
  });

  it("a repeat typed in When counts unless Repeats was set too", () => {
    const parsed = { title: "Water plants" };
    expect(applyQuickFields(parsed, { when: "tomorrow every week" }, T).task.repeat).toBe("every week");
    expect(applyQuickFields(parsed, { when: "tomorrow every week", repeat: "every day" }, T).task.repeat).toBe("every day");
    expect(applyQuickFields(parsed, { when: "tomorrow every week", repeat: "" }, T).task.repeat).toBeUndefined();
  });

  it("reports a box it can't read", () => {
    expect(applyQuickFields({ title: "x" }, { deadline: "someday" }, T).errors.deadline).toBeTruthy();
  });
});

describe("0.8.14 moving words between the line and a box", () => {
  it("takes the last whole-word match out of the line", () => {
    expect(removeWords("Call Bob tomorrow", "tomorrow")).toBe("Call Bob");
    expect(removeWords("Plan next week's next week", "next week")).toBe("Plan next week's");
    expect(removeWords("Email +Survey team +Survey", "+Survey")).toBe("Email +Survey team");
    expect(removeWords("Call Bob", "fri")).toBe("Call Bob");
    expect(removeWords("Fix bug  due   11 Dec p2", "due 11 Dec")).toBe("Fix bug p2");
  });
  it("moves a field's words into its box", () => {
    expect(takeFromLine("Call Bob tomorrow p1", ["tomorrow"])).toEqual({ input: "Call Bob p1", text: "tomorrow" });
  });
  it("knows a marker from words", () => {
    expect(["+Survey", "#admin", "p2", "{mon}"].every(isMarker)).toBe(true);
    expect(["next week", "due fri", "every week", "plan"].some(isMarker)).toBe(false);
  });
});
