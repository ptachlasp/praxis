import { describe, expect, it } from "vitest";
import { parseTaskLine } from "../src/task/parse";
import { isNewcomer, SAMPLE_LINE, SYNTAX } from "../src/model/welcome";
import { convertOnLeave, suggestTyping } from "../src/nl/suggest";

const TODAY = "2026-12-29"; // A Tuesday.

describe("the welcome window (0.9.4)", () => {
  it("shows a line that Praxis reads as next Monday at nine", () => {
    const s = suggestTyping(SAMPLE_LINE, SAMPLE_LINE.length, TODAY, false);
    expect(s?.kind).not.toBe("notice");
    expect(SAMPLE_LINE.slice(0, s!.from) + s!.insert + SAMPLE_LINE.slice(s!.to)).toBe("- [ ] Sample task 2027-01-04 09:00");
    expect(convertOnLeave(SAMPLE_LINE, TODAY, false)).toBeTruthy();
  });

  it("greets only someone with no settings and no reminder state", () => {
    expect(isNewcomer(null, null)).toBe(true);
    expect(isNewcomer({ lastView: "timeline" }, null)).toBe(false);
    // Uses Praxis, but never changed a setting.
    expect(isNewcomer(null, { lastCheck: "2026-12-29 10:51" })).toBe(false);
  });
});

describe("the short syntax list (0.9.4)", () => {
  /** What the line becomes when you type it in a note and move to the next line. */
  const typed = (words: string) => {
    let line = `- [ ] Task ${words}`;
    for (let i = 0; i < 5; i++) {
      const s = convertOnLeave(line, TODAY, false);
      if (!s) break;
      line = line.slice(0, s.from) + s.insert + line.slice(s.to);
    }
    return line.slice("- [ ] Task ".length);
  };
  const offered = SYNTAX.flatMap((r) => [...r.also.matchAll(/`([^`]+)`/g)].map((m) => m[1])).filter((w) => w !== "+" && !/^p\d$/.test(w));

  it.each([
    ["3 feb", "2027-02-03"],
    ["next monday", "2027-01-04"],
    ["tomorrow 9am", "2026-12-30 09:00"],
    ["friday 2-3pm", "2027-01-01 14:00-15:00"],
    ["monday to friday", "2027-01-04..2027-01-08"],
    ["7-9 feb", "2027-02-07..2027-02-09"],
    ["by friday", "{2027-01-01}"],
    ["due 3 feb", "{2027-02-03}"],
    ["{next monday}", "{2027-01-04}"],
    ["remind me an hour before", "remind 1h before"],
    ["remind me tomorrow 8am", "remind 2026-12-30 08:00"],
    ["every 2 weeks from monday", "2027-01-04 every 2 weeks"],
    ["every monday until 1 march", "2027-01-04 every monday until 2027-03-01"],
  ])("%s becomes %s", (words, written) => {
    expect(offered).toContain(words);
    // An hour before needs a time on the task.
    const timed = words.endsWith("hour before") ? "2027-01-04 09:00 " : "";
    expect(typed(timed + words)).toBe(timed + written);
  });

  it("tries everything the list offers", () => expect(offered).toHaveLength(13));

  it("reads priority, project and note", () => {
    const t = parseTaskLine("- [ ] Task +Name p1 note: your text")!;
    expect([t.title, t.projects[0].name, t.priority, t.note]).toEqual(["Task", "Name", 1, "your text"]);
  });
});
