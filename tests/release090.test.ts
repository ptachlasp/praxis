import { afterEach, describe, expect, it } from "vitest";
import { isProjectNote } from "../src/model/build";
import { cleanFolder, cleanTag, folderProblem, movedPath, notePath } from "../src/model/folders";
import { projectNoteContent } from "../src/model/projectNote";
import { addProjectTag } from "../src/model/projectTemplate";
import { samplePages } from "../src/model/samplePages";
import { describeSchedule, suggestAt } from "../src/nl/suggest";
import { parseTaskLine } from "../src/task/parse";
import { setLocale, showHour } from "../src/task/datetime";
import { backupFolder, iconFolder, inboxFolders, isPhoneFile, phoneNote, setPraxisFolder } from "../src/task/phoneFiles";

afterEach(() => {
  setLocale({ clock12: false });
  setPraxisFolder("Praxis");
});

describe("0.9: folders and notes in the settings", () => {
  it("tidies what's typed, and says what a folder can't be", () => {
    expect(cleanFolder(" /Tools// Praxis / ")).toBe("Tools/Praxis");
    expect(cleanFolder("///")).toBe("");
    expect(notePath("Lists/Tasks")).toBe("Lists/Tasks.md");
    expect(notePath("Tasks.md")).toBe("Tasks.md");
    expect(notePath("")).toBe("");
    expect(folderProblem("Tools/Praxis (mine)")).toBeUndefined();
    for (const bad of ["", "a:b", "a\\b", ".obsidian", "Tools/../..", "a#b", "a|b"]) expect(folderProblem(bad), bad).toBeDefined();
  });
  it("follows a rename of the thing itself or a folder it's in, and nothing else", () => {
    expect(movedPath("A/B/c.md", "A/B/c.md", "A/B/d.md")).toBe("A/B/d.md");
    expect(movedPath("A/B/c.md", "A", "Z/A")).toBe("Z/A/B/c.md");
    expect(movedPath("AB/c.md", "A", "Z")).toBe("AB/c.md");
    expect(movedPath("", "A", "Z")).toBe("");
  });
});

describe("0.9: the Praxis folder", () => {
  it("holds everything of Praxis's, wherever it is", () => {
    setPraxisFolder("Tools/Praxis", ["Older"]);
    expect([phoneNote(), iconFolder(), backupFolder()]).toEqual(["Tools/Praxis/reminders.md", "Tools/Praxis/icons", "Tools/Praxis/backups"]);
    // A phone app that hasn't been told goes on using the folder it knew.
    expect(inboxFolders()).toEqual(["Tools/Praxis/inbox", "Older/inbox", "Praxis/inbox", "Praxis inbox"]);
    for (const p of ["Tools/Praxis/inbox/a.md", "Older/inbox/a.md", "Praxis/inbox/a.md", "Praxis/reminders.md"]) expect(isPhoneFile(p), p).toBe(true);
    expect(isPhoneFile("Tools/Praxis/My own.md")).toBe(false);
  });
  it("falls back to Praxis when the setting can't be used", () => {
    setPraxisFolder("../outside");
    expect(phoneNote()).toBe("Praxis/reminders.md");
    setPraxisFolder("");
    expect(phoneNote()).toBe("Praxis/reminders.md");
  });
});

describe("0.9: another project tag", () => {
  it("cleans the tag as typed", () => {
    expect(cleanTag(" #Work/Project ")).toBe("Work/Project");
    expect(cleanTag("my project")).toBe("myproject");
    expect(cleanTag("123")).toBe("");
    expect(cleanTag("//")).toBe("");
  });
  it("is looked for, nested tags too, and written on new projects", () => {
    expect(isProjectNote({ tags: ["project/home"] })).toBe(true);
    expect(isProjectNote({ tags: ["projects"] })).toBe(false);
    expect(isProjectNote({ tags: "#Client, x" }, "client")).toBe(true);
    expect(isProjectNote({ tags: ["client/uk"] }, "client")).toBe(true);
    expect(isProjectNote({ tags: ["project"] }, "client")).toBe(false);
    const fm: Record<string, unknown> = { tags: ["x"] };
    addProjectTag(fm, "client");
    addProjectTag(fm, "Client");
    expect(fm.tags).toEqual(["client", "x"]);
    expect(projectNoteContent({ title: "T", short: "T", status: "Planned" }, "Plan", "work/client")).toContain("tags:\n  - work/client\n");
  });
});

describe("0.9: 12-hour times", () => {
  it("shows them in Quick Task and the hints, and still writes 24-hour times", () => {
    const s = { date: "2026-12-28", start: "14:30", end: "16:00" };
    expect(describeSchedule(s, "2026-12-27")).toContain("14:30–16:00");
    setLocale({ clock12: true });
    expect(describeSchedule(s, "2026-12-27")).toContain("2:30 pm–4 pm");
    const line = "- [ ] Call tomorrow 2:30pm";
    const hint = suggestAt(line, line.length, "2026-12-27");
    expect(hint?.insert).toContain("14:30");
    expect(hint?.label).toContain("2:30 pm");
  });
  it("names the calendar's hours, midnight at both ends", () => {
    expect([0, 8, 12, 24].map(showHour)).toEqual(["00:00", "08:00", "12:00", "24:00"]);
    setLocale({ clock12: true });
    expect([0, 8, 12, 24].map(showHour)).toEqual(["12 am", "8 am", "12 pm", "12 am"]);
  });
});

describe("0.9: sample pages", () => {
  it("are up to date whatever the day, with every task read in full", () => {
    for (const today of ["2026-12-27", "2027-02-28", "2028-02-29"]) {
      const pages = samplePages(today, "client");
      expect(pages.map((p) => p.path)).toEqual(["Praxis samples/Garden party.md", "Praxis samples/Things to do.md", "Praxis samples/Queries.md"]);
      expect(pages[0].text).toContain("  - client\n");
      const tasks = pages.flatMap((p) => p.text.split("\n")).filter((l) => /^\s*(?:-|\d\.) \[/.test(l)).map((l) => parseTaskLine(l)!);
      expect(tasks).toHaveLength(16);
      for (const t of tasks) expect(t.title, t.title).not.toMatch(/\d{4}-|[{}]|\bp[123]\b|\+Party/);
      const deadline = /deadline: (.*)/.exec(pages[0].text)![1];
      expect(new Date(`${deadline}T00:00:00Z`).getUTCDay()).toBe(6);
      expect(deadline > today).toBe(true);
    }
  });
});
