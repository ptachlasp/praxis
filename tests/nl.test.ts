import { describe, expect, it } from "vitest";
import { parseQuickAdd, suggestAt } from "../src/nl/suggest";
import { parseDurationWords, parseRepeatWords, parseWhen } from "../src/nl/when";

// Thursday 29 October 2026.
const TODAY = "2026-10-29";
const w = (s: string) => parseWhen(s, TODAY);

describe("dates", () => {
  it("reads day words", () => {
    expect(w("today")).toEqual({ date: "2026-10-29" });
    expect(w("tomorrow")).toEqual({ date: "2026-10-30" });
    expect(w("tmrw")).toEqual({ date: "2026-10-30" });
    expect(w("tue")).toEqual({ date: "2026-11-03" });
    expect(w("Tue")).toEqual({ date: "2026-11-03" });
    expect(w("tuesday")).toEqual({ date: "2026-11-03" });
    expect(w("thursday")).toEqual({ date: "2026-10-29" });
    expect(w("next fri")).toEqual({ date: "2026-11-06" });
    expect(w("this fri")).toEqual({ date: "2026-10-30" });
    expect(w("in 3 days")).toEqual({ date: "2026-11-01" });
    expect(w("in two weeks")).toEqual({ date: "2026-11-12" });
    expect(w("next week")).toEqual({ date: "2026-11-02" });
  });

  it("reads calendar dates, rolling into next year when needed", () => {
    expect(w("3 nov")).toEqual({ date: "2026-11-03" });
    expect(w("3rd November")).toEqual({ date: "2026-11-03" });
    expect(w("nov 3")).toEqual({ date: "2026-11-03" });
    expect(w("3/11")).toEqual({ date: "2026-11-03" });
    expect(w("5 jan")).toEqual({ date: "2027-01-05" });
    expect(w("3 nov 2027")).toEqual({ date: "2027-11-03" });
    expect(w("2026-11-03")).toEqual({ date: "2026-11-03" });
    expect(w("31 feb")).toBeUndefined();
  });

  it("ignores ambiguous short words unless a time or 'next' makes them clear", () => {
    expect(w("sat")).toBeUndefined();
    expect(w("sun")).toBeUndefined();
    expect(w("sat 10am")).toEqual({ date: "2026-10-31", start: "10:00" });
    // "wed" is always Wednesday; "sat" and "sun" alone only where nothing changes without asking.
    expect(w("wed")).toEqual({ date: "2026-11-04" });
    expect(parseWhen("sun", TODAY, true)).toEqual({ date: "2026-11-01" });
    expect(suggestAt("- [ ] Call Sam wed", 18, TODAY)!.insert).toBe("2026-11-04");
    expect(suggestAt("- [ ] Call Sam sat", 18, TODAY)!.insert).toBe("2026-10-31");
    expect(parseQuickAdd("Call Sam wed", TODAY)!.scheduled?.date).toBe("2026-11-04");
    expect(parseQuickAdd("Sit in the sun", TODAY)!.title).toBe("Sit in the sun");
    expect(w("next sun")).toEqual({ date: "2026-11-08" });
    expect(w("saturday")).toEqual({ date: "2026-10-31" });
  });
});

describe("times", () => {
  it("reads times, defaulting to today", () => {
    expect(w("2pm")).toEqual({ date: TODAY, start: "14:00" });
    expect(w("at 9:30am")).toEqual({ date: TODAY, start: "09:30" });
    expect(w("14:30")).toEqual({ date: TODAY, start: "14:30" });
    expect(w("noon")).toEqual({ date: TODAY, start: "12:00" });
    expect(w("12am")).toEqual({ date: TODAY, start: "00:00" });
  });

  it("reads ranges and durations", () => {
    expect(w("tue 2pm +2h")).toEqual({ date: "2026-11-03", start: "14:00", end: "16:00" });
    expect(w("tue 2-4pm")).toEqual({ date: "2026-11-03", start: "14:00", end: "16:00" });
    expect(w("tue 11-1pm")).toEqual({ date: "2026-11-03", start: "11:00", end: "13:00" });
    expect(w("tue 9-10:30am")).toEqual({ date: "2026-11-03", start: "09:00", end: "10:30" });
    expect(w("tue 14:00-16:00")).toEqual({ date: "2026-11-03", start: "14:00", end: "16:00" });
    expect(w("tue 2pm to 4:30pm")).toEqual({ date: "2026-11-03", start: "14:00", end: "16:30" });
    expect(w("tomorrow at 10am for 90 min")).toEqual({ date: "2026-10-30", start: "10:00", end: "11:30" });
    expect(w("fri 9am +1h30m")).toEqual({ date: "2026-10-30", start: "09:00", end: "10:30" });
    expect(w("2pm tue")).toEqual({ date: "2026-11-03", start: "14:00" });
    expect(w("2026-11-03 14:00")).toEqual({ date: "2026-11-03", start: "14:00" });
  });

  it("rejects bare numbers", () => {
    expect(w("3")).toBeUndefined();
    expect(w("2-4")).toBeUndefined();
    expect(w("tue 3")).toBeUndefined();
  });

  it("reads durations", () => {
    expect(parseDurationWords("+2h")).toBe(120);
    expect(parseDurationWords("+90m")).toBe(90);
    expect(parseDurationWords("+1.5h")).toBe(90);
    expect(parseDurationWords("for an hour")).toBe(60);
    expect(parseDurationWords("for 45 minutes")).toBe(45);
  });
});

describe("spans", () => {
  it("reads multi-day spans", () => {
    expect(w("3 nov..7 nov")).toEqual({ date: "2026-11-03", endDate: "2026-11-07" });
    expect(w("3 Nov..7 Nov")).toEqual({ date: "2026-11-03", endDate: "2026-11-07" });
    expect(w("3-7 nov")).toEqual({ date: "2026-11-03", endDate: "2026-11-07" });
    expect(w("mon to fri")).toEqual({ date: "2026-11-02", endDate: "2026-11-06" });
    expect(w("tomorrow until tue")).toEqual({ date: "2026-10-30", endDate: "2026-11-03" });
    expect(w("2026-11-03..2026-11-07")).toEqual({ date: "2026-11-03", endDate: "2026-11-07" });
  });
});

describe("repeat words", () => {
  it("maps aliases to ITM's rules", () => {
    expect(parseRepeatWords("weekly")).toBe("every week");
    expect(parseRepeatWords("fortnightly")).toBe("every 2 weeks");
    expect(parseRepeatWords("every monday and thursday")).toBe("every monday every thursday");
    expect(parseRepeatWords("every 3rd year")).toBe("every 3rd year");
    expect(parseRepeatWords("every so often")).toBeUndefined();
  });
});

describe("suggestions at the cursor", () => {
  const at = (line: string, cursor = line.length) => suggestAt(line, cursor, TODAY);

  it("offers a schedule for the words before the cursor", () => {
    const line = "- [ ] Draft methods +Paper tue 2pm +2h";
    expect(at(line)).toEqual({
      kind: "when",
      from: line.indexOf("tue"),
      to: line.length,
      insert: "2026-11-03 14:00-16:00",
      label: "Tue 3 Nov · 14:00–16:00",
    });
    expect(at("- [ ] Call the office tomorrow")!.insert).toBe("2026-10-30");
    expect(at("- [ ] Plan 3 Nov..7 Nov")!.insert).toBe("2026-11-03..2026-11-07");
  });

  it("offers deadlines in braces, with or without the closing brace", () => {
    const line = "- [ ] Report {fri}";
    expect(at(line)).toMatchObject({ kind: "deadline", insert: "{2026-10-30}", label: "Due Fri 30 Oct" });
    const open = "- [ ] Report {fri";
    const s = suggestAt(`${open}}`, open.length, TODAY)!;
    expect(s).toMatchObject({ insert: "{2026-10-30}", from: open.indexOf("{"), to: open.length + 1 });
  });

  it("offers repeat rules", () => {
    expect(at("- [ ] Gym weekly")).toMatchObject({ kind: "repeat", insert: "every week" });
    // On its own it brings the nearest Monday (0.8.21).
    expect(at("- [ ] Gym every monday")).toMatchObject({ kind: "when", insert: "2026-11-02 every monday" });
    // Already written the Praxis way: a ✓ pill to show it was understood (0.7.5).
    expect(at("- [ ] Gym {2026-11-02} every monday")).toMatchObject({ insert: "every monday", label: "✓ every monday" });
  });

  it("stays quiet when there is nothing to offer", () => {
    expect(at("- [ ] Call the office about the forms")).toBeUndefined();
    expect(at("- [ ] Call the office tomorrow  ")).toBeUndefined();
    expect(at("- [ ] Report 2026-11-03")).toMatchObject({ insert: "2026-11-03", label: "✓ Tue 3 Nov" });
    expect(at("Not a task tomorrow")).toBeUndefined();
    expect(at("- [ ] Read [[Notes from tomorrow")).toBeUndefined();
    expect(at("- [ ] Call tomorrow about it", "- [ ] Call tomorrow".length)).toBeUndefined();
  });

  it("writes linked dates when asked", () => {
    expect(suggestAt("- [ ] Call tomorrow", 19, TODAY, true)!.insert).toBe("[[2026-10-30]]");
  });
});

describe("quick add", () => {
  const q = (s: string) => parseQuickAdd(s, TODAY);
  it("reads a full entry", () => {
    expect(q("Email the team about consent forms +Focus fri 10am {mon} weekly p1 #admin")).toEqual({
      title: "Email the team about consent forms",
      projects: ["Focus"],
      scheduled: { date: "2026-10-30", start: "10:00" },
      deadline: { date: "2026-11-02", time: undefined, linked: undefined },
      repeat: "every week",
      priority: 1,
      tags: ["admin"],
    });
  });
  it("keeps mid-title markers and plain titles", () => {
    expect(q("Ask +Survey team about rooms tomorrow")).toMatchObject({
      title: "Ask +Survey team about rooms",
      scheduled: { date: "2026-10-30" },
    });
    expect(q("Phone the bank")).toEqual({ title: "Phone the bank", projects: [], tags: [] });
    expect(q("tomorrow")).toEqual({ title: "tomorrow", projects: [], tags: [] });
    expect(q("   ")).toBeUndefined();
  });
});
