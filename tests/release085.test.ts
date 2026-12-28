import { describe, expect, it } from "vitest";
import { parseTaskLine } from "../src/task/parse";
import { checkQueue, collectReminders, emptyQueueState, QueueTask, snooze, stillDue } from "../src/task/reminderQueue";

const opts = { defaultTime: "09:00" };
const task = (line: string, path = "Work.md", lineNo = 3): QueueTask => ({ ...parseTaskLine(line)!, path, lineNo });

describe("0.8.5: done tasks never remind", () => {
  const open = task("- [ ] Call the bank 2026-11-20 14:00 remind 15m before");
  const done = task("- [x] Call the bank 2026-11-20 14:00 remind 15m before ✓2026-11-20");
  const item = collectReminders([open], "2026-11-20 00:00", "2026-11-20 23:59", opts)[0];

  it("a reminder stands while its task is open and unchanged", () => {
    expect(stillDue(item, [open], opts)).toBe(true);
    expect(stillDue(item, [done], opts)).toBe(false);
    expect(stillDue(item, [], opts)).toBe(false);
    expect(stillDue(item, [task("- [ ] Call the bank 2026-11-21 14:00 remind 15m before")], opts)).toBe(false);
    expect(stillDue(item, [task("- [ ] Call the bank 2026-11-20 14:00")], opts)).toBe(false);
    expect(stillDue({ ...item, path: "" }, [], opts)).toBe(true);
  });

  it("a snoozed reminder is dropped once its task is done", () => {
    const state = snooze({ ...emptyQueueState(), lastCheck: "2026-11-20 13:50" }, item, "2026-11-20 13:55");
    const live = (tasks: QueueTask[]) => (i: typeof item) => stillDue(i, tasks, opts);
    const collect = (tasks: QueueTask[]) => (from: string, to: string) => collectReminders(tasks, from, to, opts);
    const r = checkQueue(state, collect([done]), "2026-11-20 13:56", live([done]));
    expect(r.fire).toEqual([]);
    expect(r.state.snoozed).toEqual([]);
    // Still open: it fires.
    expect(checkQueue(state, collect([open]), "2026-11-20 13:56", live([open])).fire.map((i) => i.title)).toEqual(["Call the bank"]);
  });

  it("an occurrence ticked off or skipped no longer stands", () => {
    const gym = task("- [ ] Gym 2026-11-16 07:00 every day remind 30m before", "Home.md");
    const occ = collectReminders([gym], "2026-11-20 00:00", "2026-11-20 23:59", opts)[0];
    expect(occ.occurrence).toBe("2026-11-20");
    expect(stillDue(occ, [gym], opts)).toBe(true);
    expect(stillDue(occ, [task("- [ ] Gym 2026-11-16 07:00 every day skip 2026-11-20 remind 30m before", "Home.md")], opts)).toBe(false);
    expect(stillDue(occ, [task("- [ ] Gym 2026-11-21 07:00 every day remind 30m before", "Home.md")], opts)).toBe(false);
  });
});

import { afterEach } from "vitest";
import { formatReminders } from "../src/task/remind";
import { parseRemindWords, setRemindClock } from "../src/nl/remindWords";
import { convertOnLeave, parseQuickAdd, suggestAt } from "../src/nl/suggest";
import { formatTaskLine } from "../src/task/format";
import { buildGuide, guideTrigger, slotPreview } from "../src/nl/guide";

const TODAY = "2026-11-23";
const at = (h: number, m: number, d = 23) => () => new Date(2026, 10, d, h, m, 40);

describe("0.8.5: reminders counted from now", () => {
  afterEach(() => setRemindClock());
  const words = (s: string) => {
    const l = parseRemindWords(s, TODAY);
    return l && formatReminders(l);
  };
  it("reads 'in …' and '… from now'", () => {
    setRemindClock(at(12, 34));
    expect(words("remind me in 3 hours")).toBe("remind 2026-11-23 15:34");
    expect(words("remind in 30 minutes")).toBe("remind 2026-11-23 13:04");
    expect(words("remind me in an hour and a half")).toBe("remind 2026-11-23 14:04");
    expect(words("remind me in 2 days")).toBe("remind 2026-11-25 12:34");
    expect(words("remind me 3 hours from now")).toBe("remind 2026-11-23 15:34");
    expect(words("remind me in 15 mins and 1 day before")).toBe("remind 2026-11-23 12:49, 1d before");
    setRemindClock(at(23, 0));
    expect(words("remind me in 2 hours")).toBe("remind 2026-11-24 01:00");
    expect(words("remind me in a bit")).toBeUndefined();
  });

  it("works on the example line, in the hint and on leaving it", () => {
    setRemindClock(at(12, 34));
    const line = "- [ ] Call Tim at 5 today remind me in 3 hours";
    const s = suggestAt(line, line.length, TODAY)!;
    expect(s).toMatchObject({ kind: "remind", insert: "remind 2026-11-23 15:34", label: "Reminder · Today 15:34" });
    // Leaving the line writes out the reminder and the date before it in one change.
    const c = convertOnLeave(line, TODAY)!;
    expect(line.slice(0, c.from) + c.insert + line.slice(c.to)).toBe("- [ ] Call Tim 2026-11-23 17:00 remind 2026-11-23 15:34");
    // With the reminder already written out, the date before it is still converted.
    const half = "- [ ] Call Tim at 5 today remind 2026-11-23 15:34";
    const c2 = convertOnLeave(half, TODAY)!;
    expect(half.slice(0, c2.from) + c2.insert + half.slice(c2.to)).toBe("- [ ] Call Tim 2026-11-23 17:00 remind 2026-11-23 15:34");
    expect(convertOnLeave("- [ ] Call Tim 2026-11-23 17:00 remind 2026-11-23 15:34", TODAY)).toBeUndefined();
    const q = parseQuickAdd("Call Tim at 5 today remind me in 3 hours", TODAY)!;
    expect(formatTaskLine(q)).toBe("- [ ] Call Tim 2026-11-23 17:00 remind 2026-11-23 15:34");
    // Works on a task with no date too.
    expect(suggestAt("- [ ] Call Tim remind me in 3 hours", 35, TODAY)).toMatchObject({ kind: "remind" });
  });

  it("gives a repeating task the usual notice", () => {
    setRemindClock(at(12, 34));
    const line = "- [ ] Gym 2026-11-23 07:00 every day remind me in 3 hours";
    expect(suggestAt(line, line.length, TODAY)).toMatchObject({ kind: "notice" });
  });

  it("the strip's before box takes 'in 3 hours'", () => {
    setRemindClock(at(12, 34));
    const t = guideTrigger("Call remind", 11, () => ({ scheduled: { date: "2026-11-20", start: "14:00" } }))!;
    expect(slotPreview("before", "in 3 hours", TODAY)).toEqual({ ok: true, text: "Today 15:34" });
    expect(buildGuide(t, { before: "in 3 hours" }, TODAY)).toEqual({ insert: "remind 2026-11-23 15:34" });
    expect(buildGuide(t, { before: "in 3 hours", at: "9" }, TODAY)).toMatchObject({ bad: "at" });
  });
});
