import { describe, expect, it } from "vitest";
import { parseTaskLine } from "../src/task/parse";
import { formatTaskLine } from "../src/task/format";
import { updateTaskLine } from "../src/task/update";
import {
  formatLength,
  formatReminders,
  parseLength,
  parseReminderList,
  reminderMoment,
  reminderProblem,
  remindersBetween,
} from "../src/task/remind";

const opts = { defaultTime: "09:00" };

describe("0.8.4 remind: reading and writing the line", () => {
  it("reads every stored form", () => {
    const t = parseTaskLine("- [ ] Call the bank 2026-11-20 14:00 remind 1d before at 09:00, 15m before p1 #home")!;
    expect(t.title).toBe("Call the bank");
    expect(t.priority).toBe(1);
    expect(t.scheduled).toEqual({ date: "2026-11-20", start: "14:00" });
    expect(t.reminders).toEqual([
      { kind: "before", minutes: 1440, from: "start", at: "09:00" },
      { kind: "before", minutes: 15, from: "start" },
    ]);
    expect(parseTaskLine("- [ ] Story {2026-12-01} remind 2d before deadline")!.reminders).toEqual([
      { kind: "before", minutes: 2880, from: "deadline" },
    ]);
    expect(parseTaskLine("- [ ] Pills 2026-11-20 every day remind at 08:30")!.reminders).toEqual([{ kind: "at", time: "08:30" }]);
    expect(parseTaskLine("- [ ] Ring Sam remind 2026-11-20 09:00")!.reminders).toEqual([{ kind: "fixed", date: "2026-11-20", time: "09:00" }]);
    expect(parseTaskLine("- [ ] Stand-up 2026-11-20 10:00 remind at start")!.reminders).toEqual([{ kind: "start" }]);
  });

  it("keeps titles that only look like reminders", () => {
    for (const line of [
      "- [ ] Remind Ana about the rota",
      "- [ ] remind at 09:00",
      "- [ ] Ask them to remind me later 2026-11-20",
      "- [ ] Remind 15m early",
      "- [ ] Thing remind 1h before at 09:00",
    ]) {
      expect(parseTaskLine(line)!.reminders).toBeUndefined();
    }
    expect(parseTaskLine("- [ ] Remind Ana about the rota")!.title).toBe("Remind Ana about the rota");
  });

  it("reads remind after a repeat with until and skip", () => {
    const t = parseTaskLine("- [ ] Gym 2026-11-16 07:00 every monday until 2026-12-21 skip 2026-11-30 remind 30m before")!;
    expect(t.repeat).toBe("every monday");
    expect(t.until).toBe("2026-12-21");
    expect(t.skip).toEqual(["2026-11-30"]);
    expect(t.reminders).toEqual([{ kind: "before", minutes: 30, from: "start" }]);
    expect(t.title).toBe("Gym");
  });

  it("writes in canonical order and patches the line", () => {
    expect(
      formatTaskLine({
        title: "Gym",
        scheduled: { date: "2026-11-16", start: "07:00" },
        repeat: "every monday",
        reminders: [{ kind: "before", minutes: 30, from: "start" }],
        priority: 2,
      }),
    ).toBe("- [ ] Gym 2026-11-16 07:00 every monday remind 30m before p2");
    const line = "- [ ] Gym 2026-11-16 07:00 every monday p2";
    const added = updateTaskLine(line, { reminders: [{ kind: "at", time: "06:45" }] });
    expect(added).toBe("- [ ] Gym 2026-11-16 07:00 every monday remind at 06:45 p2");
    expect(updateTaskLine(added, { reminders: [{ kind: "before", minutes: 60, from: "start" }] })).toBe(
      "- [ ] Gym 2026-11-16 07:00 every monday remind 1h before p2",
    );
    expect(updateTaskLine(added, { reminders: null })).toBe(line);
    expect(updateTaskLine(added, { repeat: null })).toBe("- [ ] Gym 2026-11-16 07:00 remind at 06:45 p2");
  });

  it("lengths round-trip", () => {
    expect([15, 90, 1440, 2880, 10080, 1560].map(formatLength)).toEqual(["15m", "1h30m", "1d", "2d", "1w", "1d2h"]);
    expect(parseLength("1w")).toBe(10080);
    expect(parseLength("1d2h")).toBe(1560);
    expect(formatReminders(parseReminderList("15m before, 15m before, at 9:00")!)).toBe("remind 15m before, at 09:00");
  });
});

describe("0.8.4 remind: when it's due", () => {
  it("counts from the start time, else the deadline", () => {
    const timed = parseTaskLine("- [ ] A 2026-11-20 14:00 remind 15m before")!;
    expect(reminderMoment(timed, timed.reminders![0], opts)).toBe("2026-11-20 13:45");
    const overMidnight = parseTaskLine("- [ ] A 2026-11-20 00:10 remind 30m before")!;
    expect(reminderMoment(overMidnight, overMidnight.reminders![0], opts)).toBe("2026-11-19 23:40");
    const dl = parseTaskLine("- [ ] A {2026-11-20 17:00} remind 1h before")!;
    expect(reminderMoment(dl, dl.reminders![0], opts)).toBe("2026-11-20 16:00");
    const both = parseTaskLine("- [ ] A 2026-11-18 {2026-11-25} remind 2d before deadline, at 08:30")!;
    expect(reminderMoment(both, both.reminders![0], opts)).toBe("2026-11-23 09:00");
    expect(reminderMoment(both, both.reminders![1], opts)).toBe("2026-11-18 08:30");
  });

  it("uses the default time for date-only tasks", () => {
    const t = parseTaskLine("- [ ] A 2026-11-20 remind 1d before, at start")!;
    expect(reminderMoment(t, t.reminders![0], opts)).toBe("2026-11-19 09:00");
    expect(reminderMoment(t, t.reminders![1], { defaultTime: "08:00" })).toBe("2026-11-20 08:00");
  });

  it("explains reminders that can't work", () => {
    const dateOnly = parseTaskLine("- [ ] A 2026-11-20")!;
    expect(reminderProblem(dateOnly, { kind: "before", minutes: 15, from: "start" })).toMatch(/need a time/);
    expect(reminderProblem(dateOnly, { kind: "before", minutes: 1440, from: "start" })).toBeUndefined();
    expect(reminderProblem(dateOnly, { kind: "before", minutes: 1440, from: "deadline" })).toMatch(/no deadline/);
    expect(reminderProblem(parseTaskLine("- [ ] A")!, { kind: "at", time: "09:00" })).toMatch(/date first/);
    expect(reminderProblem(parseTaskLine("- [ ] A")!, { kind: "fixed", date: "2026-11-20", time: "09:00" })).toBeUndefined();
    expect(reminderProblem(parseTaskLine("- [ ] A 2026-11-20 every day")!, { kind: "fixed", date: "2026-11-20", time: "09:00" })).toMatch(/repeating/);
  });

  it("gives each occurrence of a repeat its own reminder, leaving skips out", () => {
    const t = parseTaskLine("- [ ] Gym 2026-11-16 07:00 every monday skip 2026-11-23 remind 30m before")!;
    const due = remindersBetween(t, "2026-11-16 00:00", "2026-12-08 00:00", opts);
    expect(due.map((d) => d.when)).toEqual(["2026-11-16 06:30", "2026-11-30 06:30", "2026-12-07 06:30"]);
    expect(due[1].occurrence).toBe("2026-11-30");
  });

  it("finds a reminder days before an occurrence just past the window", () => {
    const t = parseTaskLine("- [ ] Rent 2026-11-01 every month remind 3d before at 10:00")!;
    expect(remindersBetween(t, "2026-11-27 00:00", "2026-11-29 00:00", opts).map((d) => d.when)).toEqual(["2026-11-28 10:00"]);
  });

  it("never reminds about done or cancelled tasks", () => {
    const t = parseTaskLine("- [x] A 2026-11-20 14:00 remind 15m before ✓2026-11-19")!;
    expect(remindersBetween(t, "2026-11-01 00:00", "2026-12-01 00:00", opts)).toEqual([]);
  });

  it("adds an automatic reminder to timed tasks only when set", () => {
    const t = parseTaskLine("- [ ] A 2026-11-20 14:00")!;
    expect(remindersBetween(t, "2026-11-20 00:00", "2026-11-21 00:00", opts)).toEqual([]);
    const auto = remindersBetween(t, "2026-11-20 00:00", "2026-11-21 00:00", { ...opts, autoMinutes: 10 });
    expect(auto).toMatchObject([{ when: "2026-11-20 13:50", automatic: true }]);
    expect(remindersBetween(parseTaskLine("- [ ] A 2026-11-20")!, "2026-11-20 00:00", "2026-11-21 00:00", { ...opts, autoMinutes: 10 })).toEqual([]);
    const own = parseTaskLine("- [ ] A 2026-11-20 14:00 remind at 08:00")!;
    expect(remindersBetween(own, "2026-11-20 00:00", "2026-11-21 00:00", { ...opts, autoMinutes: 10 }).map((d) => d.when)).toEqual(["2026-11-20 08:00"]);
  });
});

import { convertOnLeave, parseQuickAdd, suggestAt } from "../src/nl/suggest";
import { parseLengthWords, parseRemindWords } from "../src/nl/remindWords";

const TODAY = "2026-11-18"; // a Wednesday

describe("0.8.4 remind: typed words", () => {
  const words = (s: string) => {
    const l = parseRemindWords(s, TODAY);
    return l && formatReminders(l);
  };
  it("reads the common phrasings", () => {
    expect(words("remind me 15 minutes before")).toBe("remind 15m before");
    expect(words("remind 15 mins before")).toBe("remind 15m before");
    expect(words("remind me an hour before")).toBe("remind 1h before");
    expect(words("remind me an hour and a half before")).toBe("remind 1h30m before");
    expect(words("remind 1 hour and 30 mins before")).toBe("remind 1h30m before");
    expect(words("remind me 2 days before")).toBe("remind 2d before");
    expect(words("remind me the day before at 9")).toBe("remind 1d before at 09:00");
    expect(words("remind me a week before the deadline")).toBe("remind 1w before deadline");
    expect(words("remind 2 days before deadline at 5pm")).toBe("remind 2d before deadline at 17:00");
    expect(words("remind 8:30")).toBe("remind at 08:30");
    expect(words("remind me at 3")).toBe("remind at 15:00");
    expect(words("remind me when it starts")).toBe("remind at start");
    expect(words("remind tomorrow 8am")).toBe("remind 2026-11-19 08:00");
    expect(words("remind me fri at 9")).toBe("remind 2026-11-20 09:00");
    expect(words("remind me the day before at 9 and 15 minutes before")).toBe("remind 1d before at 09:00, 15m before");
    expect(words("remind 1d before at 09:00, 15m before")).toBe("remind 1d before at 09:00, 15m before");
  });
  it("leaves what isn't a reminder", () => {
    for (const s of ["remind me", "remind Ana about the rota", "remind me later", "remind 9", "remind me 2 hours before at 9"]) {
      expect(parseRemindWords(s, TODAY)).toBeUndefined();
    }
    expect(parseLengthWords("half an hour")).toBe(30);
  });
});

describe("0.8.4 remind: the hint, leaving the line and Quick add", () => {
  const hint = (line: string) => suggestAt(line, line.length, TODAY);
  it("offers the stored form with when it goes off", () => {
    const s = hint("- [ ] Call the bank 2026-11-20 14:00 remind me 15 minutes before")!;
    expect(s.kind).toBe("remind");
    expect(s.insert).toBe("remind 15m before");
    expect(s.label).toBe("Reminder · Fri 20 Nov 13:45");
  });
  it("counts from a date still in words", () => {
    const s = hint("- [ ] Call the bank fri 2pm remind me 1 hour before")!;
    expect(s.insert).toBe("remind 1h before");
    expect(s.label).toBe("Reminder · Fri 20 Nov 13:00");
  });
  it("explains a reminder the task can't have", () => {
    expect(hint("- [ ] Call the bank 2026-11-20 remind me 15 minutes before")).toMatchObject({ kind: "notice" });
    expect(hint("- [ ] Call the bank remind 8:30")).toMatchObject({ kind: "notice" });
  });
  it("confirms a stored reminder with ✓", () => {
    expect(hint("- [ ] A 2026-11-20 14:00 remind 15m before")!.label).toMatch(/^✓ /);
  });
  it("doesn't read the reminder's day as the task's date while it's typed", () => {
    // Since 0.8.12 a day with no time is a reminder at the default time, never the task's date.
    expect(hint("- [ ] Call the bank remind me tomorrow")!.kind).toBe("remind");
    expect(convertOnLeave("- [ ] Call the bank remind me tomorrow", TODAY)!.kind).toBe("remind");
    // A title starting with Remind still gets its date.
    expect(hint("- [ ] Remind Ana about the rota tomorrow")!.kind).toBe("when");
  });
  it("is written out on leaving the line", () => {
    const line = "- [ ] Call the bank 2026-11-20 14:00 remind me 15 minutes before";
    const s = convertOnLeave(line, TODAY)!;
    expect(line.slice(0, s.from) + s.insert + line.slice(s.to)).toBe("- [ ] Call the bank 2026-11-20 14:00 remind 15m before");
  });
  it("Quick add reads it with the rest", () => {
    const t = parseQuickAdd("Call the bank fri 2pm remind me 15 minutes before p1 +Home", TODAY)!;
    expect(t.title).toBe("Call the bank");
    expect(t.scheduled).toMatchObject({ date: "2026-11-20", start: "14:00" });
    expect(t.reminders).toEqual([{ kind: "before", minutes: 15, from: "start" }]);
    expect(formatTaskLine(t)).toBe("- [ ] Call the bank +Home 2026-11-20 14:00 remind 15m before p1");
    expect(parseQuickAdd("Remind Ana about the rota", TODAY)!.reminders).toBeUndefined();
  });
});

import { buildGuide, guideSlots, guideTrigger, guideTriggerInLine, offerLabel } from "../src/nl/guide";
import { fieldHint } from "../src/nl/fieldSuggest";

describe("0.8.4 remind: the fill-in strip", () => {
  it("opens on a dated task, only offers on an undated one, never on a bare 'remind'", () => {
    const line = "- [ ] Call the bank 2026-11-20 14:00 remind";
    const t = guideTriggerInLine(line, line.length)!;
    expect(t).toMatchObject({ kind: "remind", offer: false });
    expect(line.slice(t.from, t.to)).toBe("remind");
    expect(guideTriggerInLine("- [ ] Call the bank remind me", 29)).toMatchObject({ kind: "remind", offer: true });
    expect(guideTriggerInLine("- [ ] remind", 12)).toBeUndefined();
    expect(guideTrigger("Remind", 6)).toBeUndefined();
    expect(offerLabel(guideTrigger("Call the bank remind", 20)!)).toBe("→ Reminder: before … at …");
    expect(guideSlots(t).map((s) => s.slot)).toEqual(["before", "at", "on"]);
  });
  it("builds the stored form from the boxes", () => {
    const t = guideTrigger("Call remind", 11, () => ({ scheduled: { date: "2026-11-20", start: "14:00" } }))!;
    expect(buildGuide(t, { before: "15 min" }, TODAY)).toEqual({ insert: "remind 15m before" });
    expect(buildGuide(t, { before: "1 day", at: "9" }, TODAY)).toEqual({ insert: "remind 1d before at 09:00" });
    expect(buildGuide(t, { at: "8:30" }, TODAY)).toEqual({ insert: "remind at 08:30" });
    expect(buildGuide(t, { on: "tomorrow", at: "8am" }, TODAY)).toEqual({ insert: "remind 2026-11-19 08:00" });
    expect(buildGuide(t, { on: "tomorrow" }, TODAY)).toMatchObject({ bad: "at" });
    expect(buildGuide(t, { before: "2 hours", at: "9" }, TODAY)).toMatchObject({ bad: "at" });
    expect(buildGuide(t, {}, TODAY)).toMatchObject({ bad: "before" });
  });
});

describe("0.8.4 remind: text boxes", () => {
  it("counts from the edit window's own date fields", () => {
    const text = "Call the bank remind me 15 minutes before";
    expect(fieldHint(text, text.length, TODAY)).toMatchObject({ kind: "notice" });
    const s = fieldHint(text, text.length, TODAY, false, { scheduled: { date: "2026-11-20", start: "14:00" } })!;
    expect(s).toMatchObject({ kind: "remind", insert: "remind 15m before", label: "Reminder · Fri 20 Nov 13:45" });
    expect(text.slice(s.from, s.to)).toBe("remind me 15 minutes before");
  });
});

import { checkQueue, collectReminders, emptyQueueState, phoneFileText, readPhoneFile, readQueueState, snooze, QueueTask } from "../src/task/reminderQueue";

describe("0.8.4 reminders: what to show now", () => {
  const task = (line: string, path = "Work.md", lineNo = 3): QueueTask => ({ ...parseTaskLine(line)!, path, lineNo });
  const tasks = [
    task("- [ ] Call the bank 2026-11-20 14:00 remind 15m before"),
    task("- [ ] Gym 2026-11-16 07:00 every day remind 30m before", "Home.md", 1),
  ];
  const collect = (from: string, to: string) => collectReminders(tasks, from, to, opts);

  it("starts from now on a new device, then fires what falls due", () => {
    let r = checkQueue(emptyQueueState(), collect, "2026-11-20 06:20");
    expect(r.fire).toEqual([]);
    r = checkQueue(r.state, collect, "2026-11-20 06:30");
    expect(r.fire.map((i) => i.title)).toEqual(["Gym"]);
    expect(r.fire[0]).toMatchObject({ occurrence: "2026-11-20", start: { date: "2026-11-20", time: "07:00" } });
    // Not again.
    expect(checkQueue(r.state, collect, "2026-11-20 06:31").fire).toEqual([]);
  });

  it("lists reminders missed while closed, up to 12 hours back", () => {
    const state = { ...emptyQueueState(), lastCheck: "2026-11-19 18:00" };
    const r = checkQueue(state, collect, "2026-11-20 14:00");
    // Both went off while closed (13:45 is 15 minutes late after a gap): listed, not fired.
    expect(r.missed.map((i) => i.when)).toEqual(["2026-11-20 06:30", "2026-11-20 13:45"]);
    expect(r.fire).toEqual([]);
    // Just past, with no gap in checking: fired.
    expect(checkQueue({ ...emptyQueueState(), lastCheck: "2026-11-20 13:44" }, collect, "2026-11-20 13:47").fire.length).toBe(1);
    const old = checkQueue({ ...emptyQueueState(), lastCheck: "2026-11-18 06:00" }, collect, "2026-11-20 07:00");
    expect(old.missed.map((i) => i.when)).toEqual(["2026-11-20 06:30"]);
  });

  it("fires a snoozed reminder when its time comes", () => {
    const first = checkQueue({ ...emptyQueueState(), lastCheck: "2026-11-20 13:44" }, collect, "2026-11-20 13:45");
    expect(first.fire.map((i) => i.title)).toEqual(["Call the bank"]);
    const later = snooze(first.state, first.fire[0], "2026-11-20 13:55");
    expect(checkQueue(later, collect, "2026-11-20 13:50").fire).toEqual([]);
    const due = checkQueue(checkQueue(later, collect, "2026-11-20 13:50").state, collect, "2026-11-20 13:55");
    expect(due.fire.map((i) => i.title)).toEqual(["Call the bank"]);
    expect(due.state.snoozed).toEqual([]);
  });

  it("mends saved state", () => {
    expect(readQueueState(null)).toEqual({ lastCheck: undefined, fired: {}, snoozed: [] });
    expect(readQueueState({ lastCheck: "2026-11-20 10:00", snoozed: [{ bad: 1 }] }).snoozed).toEqual([]);
  });

  it("writes the phone app's note and reads it back", () => {
    const items = collect("2026-11-20 00:00", "2026-11-21 23:59");
    const text = phoneFileText(items);
    expect(text).toMatch(/^---\npraxis: reminders\n---/);
    const back = readPhoneFile(text)!;
    expect(back.map((r) => r.when)).toEqual(["2026-11-20 06:30", "2026-11-20 13:45", "2026-11-21 06:30"]);
    expect(back[1]).toMatchObject({ title: "Call the bank", path: "Work.md", line: 3 });
    expect(back[0].occurrence).toBe("2026-11-20");
    expect(parseTaskLine(text.split("\n").find((l) => l.startsWith("- [")) ?? "")).toBeUndefined();
  });
});
