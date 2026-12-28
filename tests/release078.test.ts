// 0.7.8: plain-word dates are written the Praxis way when the cursor leaves the line.
// convertOnLeave says what to rewrite; the editor extension applies it (checked in phase078).
// Today is Friday 6 November 2026.
import { describe, expect, it } from "vitest";
import { convertOnLeave } from "../src/nl/suggest";
import { parseTaskLine } from "../src/task/parse";

const T = "2026-11-06";
const apply = (line: string) => {
  const s = convertOnLeave(line, T);
  return s ? line.slice(0, s.from) + s.insert + line.slice(s.to) : line;
};

describe("convert on leaving a line (0.7.8)", () => {
  it.each([
    ["- [ ] Test 2026-11-07 08:00 every day for 4 days", "- [ ] Test 2026-11-07 08:00 every day until 2026-11-10"],
    ["- [ ] Test tomorrow 8am every day for 4 days", "- [ ] Test 2026-11-07 08:00 every day until 2026-11-10"],
    ["- [ ] Test every day at 8 from 7 nov to 10 nov", "- [ ] Test 2026-11-07 08:00 every day until 2026-11-10"],
    ["- [ ] Test 2026-11-07 08:00 daily", "- [ ] Test 2026-11-07 08:00 every day"],
    ["- [ ] Call the bank fri 2pm", "- [ ] Call the bank 2026-11-06 14:00"],
    ["- [ ] Call the bank every 2 weeks on tue", "- [ ] Call the bank 2026-11-10 every other tuesday"],
    ["- [ ] Report {fri}", "- [ ] Report {2026-11-06}"],
    // Before trailing +Short and tags.
    ["- [ ] Test every day at 8 for 4 days +Admin #work", "- [ ] Test 2026-11-06 08:00 every day until 2026-11-09 +Admin #work"],
    // Trailing spaces are left alone.
    ["- [ ] Call the bank tomorrow  ", "- [ ] Call the bank 2026-11-07  "],
  ])("%s", (line, want) => {
    const out = apply(line);
    expect(out).toBe(want);
    // The result is a line Praxis reads with a date, and the title is clean.
    const t = parseTaskLine(out)!;
    expect(t.scheduled ?? t.deadline ?? t.repeat).toBeTruthy();
  });

  it.each([
    ["already in Praxis's form", "- [ ] Test 2026-11-07 08:00 every day until 2026-11-10"],
    ["already in Praxis's form (a repeat)", "- [ ] Test every day"],
    ["a date already written", "- [ ] Test 2026-11-07 08:00"],
    ["a time after a span (only a message)", "- [ ] Test 2026-11-07..2026-11-09 at 2pm"],
    ["no date words", "- [ ] Read chapters 2-3"],
    ["a date in the middle of the title", "- [ ] Plan friday drinks with the team"],
    ["a lone everyday word: sun", "- [ ] Watch the sun"],
    ["a lone everyday word: sat", "- [ ] The cat sat"],
    ["a lone everyday word: weekly", "- [ ] Draft the weekly"],
    ["a lone everyday word: Daily", "- [ ] Read the Daily"],
    ["not a task", "Meet on fri at 2pm"],
    ["a plain list item", "- Meet on fri at 2pm"],
  ])("leaves alone: %s", (_why, line) => {
    expect(convertOnLeave(line, T)).toBeUndefined();
  });

  it("writes linked dates when that setting is on", () => {
    const s = convertOnLeave("- [ ] Call the bank tomorrow", T, true)!;
    expect(s.insert).toBe("[[2026-11-07]]");
  });
});
