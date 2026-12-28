import { describe, expect, it } from "vitest";
import { buildModel, displayName, normaliseStatus } from "../src/model/build";
import { linkResolver, note } from "./helpers/notes";

const chapter = note(
  "Projects/(Project) Book club.md",
  `---
tags:
  - project
short: Cookbook
status: In progress
colour: teal
deadline: 2026-12-15
---
# Book club

- [ ] Loose task outside the plan

## Plan

- [x] Agree outline 2026-10-20 ✓2026-10-21
- [ ] Collect recipes 2026-11-02..2026-11-13
\t- [ ] Ask the members 2026-11-02 09:00-12:00
\t- [ ] Test the recipes 2026-11-04
- [ ] Draft argument {2026-11-27}
- [ ] Send draft p1

## Notes

- [ ] Something under notes`,
);

const survey = note(
  "Projects/(Project) Street survey.md",
  `---
tags: [project]
short: Survey
status: waiting
---
## Plan
- [ ] Draft questions 2026-11-05 10:00-11:30`,
);

const daily = note(
  "Daily/2026-10-29.md",
  `# Thursday
- [ ] Email about forms +Survey 2026-10-30
- [ ] Ask +survey team about rooms
- [ ] Read paper +Cookbook +Survey
- [ ] Unknown marker +Nobody
- [ ] Parent with project +Cookbook
\t- [ ] Child inherits
- [ ] No project at all`,
);

const meeting = note(
  "Meetings/Survey meeting.md",
  `---
project: "[[(Project) Street survey]]"
---
- [ ] Share questions
- [ ] Cookbook thing +Cookbook`,
);

const meetingShort = note("Meetings/Other.md", `---\nproject: Survey\n---\n- [ ] By short name`);
const shopping = note("Shopping.md", `---\ntags: [no-task]\n---\n- [ ] Milk`);
const hub = note("ITM/Old hub.md", `---\ntags: [project]\nstatus: To do\n---\n- [ ] Old task`);

const notes = [chapter, survey, daily, meeting, meetingShort, shopping, hub];
const model = buildModel(notes, {
  planHeading: "Plan",
  excludeTag: "no-task",
  resolveLink: linkResolver(notes.map((n) => n.path)),
});
const task = (title: string) => {
  const t = model.tasks.find((x) => x.title === title);
  if (!t) throw new Error(`no task ${title}`);
  return t;
};
const names = (paths: string[]) => paths.map((p) => model.projects.get(p)!.short ?? model.projects.get(p)!.name);

describe("projects", () => {
  it("finds project notes and reads their properties", () => {
    expect([...model.projects.keys()].sort()).toEqual([
      "ITM/Old hub.md",
      "Projects/(Project) Book club.md",
      "Projects/(Project) Street survey.md",
    ]);
    const p = model.projects.get("Projects/(Project) Book club.md")!;
    expect(p).toMatchObject({ short: "Cookbook", status: "doing", colour: "teal", deadline: "2026-12-15" });
    expect(model.projects.get("Projects/(Project) Street survey.md")!.status).toBe("waiting");
  });

  it("normalises ITM status words", () => {
    expect(normaliseStatus("In progress")).toBe("doing");
    expect(normaliseStatus("on hold")).toBe("waiting");
    expect(normaliseStatus("Completed")).toBe("done");
    expect(normaliseStatus("Canceled")).toBe("cancelled");
    expect(normaliseStatus(undefined)).toBe("todo");
  });

  it("flags duplicate short names", () => {
    const a = note("A.md", "---\ntags: [project]\nshort: Same\n---");
    const b = note("B.md", "---\ntags: [project]\nshort: same\n---");
    const m = buildModel([a, b], { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined });
    expect([...m.projects.values()].every((p) => p.duplicateShort)).toBe(true);
  });
});

describe("task-to-project resolution", () => {
  it("uses +markers first, case-insensitively", () => {
    expect(names(task("Email about forms").projectPaths)).toEqual(["Survey"]);
    expect(task("Email about forms").projectSource).toBe("marker");
    expect(names(task("Ask +survey team about rooms").projectPaths)).toEqual(["Survey"]);
    expect(names(task("Read paper").projectPaths)).toEqual(["Cookbook", "Survey"]);
  });

  it("records unknown markers", () => {
    expect(task("Unknown marker").projectPaths).toEqual([]);
    expect(task("Unknown marker").unknownProjects).toEqual(["Nobody"]);
  });

  it("falls back to the project note the task is in", () => {
    expect(names(task("Loose task outside the plan").projectPaths)).toEqual(["Cookbook"]);
    expect(task("Loose task outside the plan").projectSource).toBe("note");
  });

  it("uses the note's project property, by link or short name", () => {
    expect(names(task("Share questions").projectPaths)).toEqual(["Survey"]);
    expect(task("Share questions").projectSource).toBe("property");
    expect(names(task("By short name").projectPaths)).toEqual(["Survey"]);
    expect(names(task("Cookbook thing").projectPaths)).toEqual(["Cookbook"]);
  });

  it("lets subtasks inherit their parent's project", () => {
    expect(names(task("Child inherits").projectPaths)).toEqual(["Cookbook"]);
    expect(task("Child inherits").projectSource).toBe("parent");
    expect(task("Child inherits").parentId).toBe(task("Parent with project").id);
  });

  it("leaves other tasks unassigned", () => {
    expect(task("No project at all").projectSource).toBe("none");
  });

  it("skips notes with the excluded tag", () => {
    expect(model.tasks.find((t) => t.title === "Milk")).toBeUndefined();
  });
});

describe("structure", () => {
  it("links subtasks and depth", () => {
    const parent = task("Collect recipes");
    expect(parent.childIds).toHaveLength(2);
    expect(task("Ask the members").depth).toBe(1);
  });

  it("knows which tasks are in the plan section", () => {
    expect(task("Draft argument").inPlan).toBe(true);
    expect(task("Loose task outside the plan").inPlan).toBe(false);
    expect(task("Something under notes").inPlan).toBe(false);
    expect(task("Draft argument").heading).toBe("Plan");
  });
});

describe("next-step order", () => {
  it("orders dated tasks by date and time, then undated plan tasks, then the rest, closed last", () => {
    const order = model.projectTasks.get("Projects/(Project) Book club.md")!.map((t) => t.title);
    expect(order).toEqual([
      "Ask the members",
      "Collect recipes",
      "Test the recipes",
      "Draft argument",
      "Send draft",
      "Loose task outside the plan",
      "Something under notes",
      "Read paper",
      "Parent with project",
      "Child inherits",
      "Cookbook thing",
      "Agree outline",
    ]);
  });

  it("puts a task in each of its projects", () => {
    const survey = model.projectTasks.get("Projects/(Project) Street survey.md")!.map((t) => t.title);
    expect(survey).toContain("Read paper");
    expect(survey[0]).toBe("Email about forms");
  });
});

describe("project titles", () => {
  const titled = note("P/(Project) Employability focus groups.md", "---\ntags: [project]\nshort: Focus\ntitle: Employability focus groups\n---\n- [ ] a");
  const plain = note("P/(Project) Kitchen.md", "---\ntags: [project]\n---\n- [ ] b");
  const meeting = note("M/Meeting.md", "---\nproject: Employability focus groups\n---\n- [ ] c");
  const m = buildModel([titled, plain, meeting], { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined });

  it("reads the title property and falls back to the note name", () => {
    expect(displayName(m.projects.get(titled.path)!)).toBe("Employability focus groups");
    expect(displayName(m.projects.get(plain.path)!)).toBe("(Project) Kitchen");
  });

  it("accepts the title in a note's project property", () => {
    expect(m.tasks.find((t) => t.title === "c")!.projectPaths).toEqual([titled.path]);
  });
});
