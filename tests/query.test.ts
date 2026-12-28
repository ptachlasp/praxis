import { describe, expect, it } from "vitest";
import { buildModel } from "../src/model/build";
import { parseDateExpression } from "../src/query/dates";
import { emptyResultHint, explainQuery, parseQuery, runQuery } from "../src/query/query";
import { linkResolver, note } from "./helpers/notes";

// Thursday 29 October 2026.
const TODAY = "2026-10-29";

describe("date expressions", () => {
  const d = (s: string) => parseDateExpression(s, TODAY);
  it("reads absolute dates and ranges", () => {
    expect(d("2026-11-03")).toEqual({ start: "2026-11-03", end: "2026-11-03" });
    expect(d("2026-11-01 2026-11-30")).toEqual({ start: "2026-11-01", end: "2026-11-30" });
    expect(d("2026-11")).toEqual({ start: "2026-11-01", end: "2026-11-30" });
    expect(d("2026")).toEqual({ start: "2026-01-01", end: "2026-12-31" });
    expect(d("2026-w45")).toEqual({ start: "2026-11-02", end: "2026-11-08" });
    expect(d("2026-q4")).toEqual({ start: "2026-10-01", end: "2026-12-31" });
    expect(d("2026-02-30")).toBeUndefined();
  });
  it("reads relative days", () => {
    expect(d("today")!.start).toBe("2026-10-29");
    expect(d("tomorrow")!.start).toBe("2026-10-30");
    expect(d("yesterday")!.start).toBe("2026-10-28");
    expect(d("in 3 days")!.start).toBe("2026-11-01");
    expect(d("in two weeks")!.start).toBe("2026-11-12");
    expect(d("a week ago")!.start).toBe("2026-10-22");
  });
  it("reads weekdays", () => {
    expect(d("thursday")!.start).toBe("2026-10-29");
    expect(d("friday")!.start).toBe("2026-10-30");
    expect(d("monday")!.start).toBe("2026-11-02");
    expect(d("this monday")!.start).toBe("2026-10-26");
    expect(d("next friday")!.start).toBe("2026-11-06");
    expect(d("last friday")!.start).toBe("2026-10-23");
  });
  it("reads periods", () => {
    expect(d("this week")).toEqual({ start: "2026-10-26", end: "2026-11-01" });
    expect(d("next week")).toEqual({ start: "2026-11-02", end: "2026-11-08" });
    expect(d("next month")).toEqual({ start: "2026-11-01", end: "2026-11-30" });
    expect(d("last month")).toEqual({ start: "2026-09-01", end: "2026-09-30" });
    expect(d("this quarter")).toEqual({ start: "2026-10-01", end: "2026-12-31" });
    expect(d("next year")).toEqual({ start: "2027-01-01", end: "2027-12-31" });
    expect(d("soonish")).toBeUndefined();
  });
});

const notes = [
  note(
    "Projects/(Project) Cookbook.md",
    `---
tags: [project]
short: Cookbook
status: In progress
---
## Plan
- [x] Outline 2026-10-20 ✓2026-10-21
- [ ] Review 2026-10-26..2026-11-06 #writing
- [ ] Search 2026-11-02 09:00-12:00
- [ ] Argument {2026-11-27} p1
- [ ] Send draft`,
  ),
  note("Projects/(Project) Kitchen.md", `---\ntags: [project]\nshort: Kitchen\nstatus: Waiting\ntitle: Kitchen renovation\n---\n- [?] Quote {2026-10-28}`),
  note(
    "Daily/2026-10-29.md",
    `# Thursday
## Morning
- [ ] Slides 2026-10-29 09:00-10:30 p1 #training
- [ ] Email +Cookbook editors 2026-10-30 every week
- [ ] Dry cleaning 2026-10-31
- [ ] Overdue thing 2026-10-20 p3
- [x] Finished 2026-10-29 ✓2026-10-29 #training
- [ ] Plain task #admin/email`,
  ),
  note("Shopping.md", `---\ntags: [no-task]\n---\n- [ ] Milk`),
];
const model = buildModel(notes, { planHeading: "Plan", excludeTag: "no-task", resolveLink: linkResolver(notes.map((n) => n.path)) });
const ctx = { today: TODAY, model, queryPath: "Projects/(Project) Cookbook.md" };
const titles = (source: string) => {
  const q = parseQuery(source, ctx);
  expect(q.errors).toEqual([]);
  return runQuery(q, model.tasks, ctx).groups.flatMap((g) => g.tasks.map((t) => t.title));
};
const errors = (source: string) => parseQuery(source, ctx).errors.map((e) => e.message);

describe("filters", () => {
  it("done and not done", () => {
    expect(titles("done").sort()).toEqual(["Finished", "Outline"]);
    expect(titles("not done")).not.toContain("Outline");
  });

  it("dates, including spans and Tasks' relations", () => {
    expect(titles("not done\nscheduled today").sort()).toEqual(["Review", "Slides"]);
    expect(titles("not done\nscheduled before today")).toEqual(["Overdue thing"]);
    expect(titles("due before 2026-11-01")).toEqual(["Quote"]);
    expect(titles("not done\nhappens next week").sort()).toEqual(["Review", "Search"]);
    expect(titles("scheduled on or after 2026-11-02")).toEqual(["Review", "Search"]);
    expect(titles("no due date\nno scheduled date\nnot done").sort()).toEqual(["Plain task", "Send draft"]);
    expect(titles("has due date").sort()).toEqual(["Argument", "Quote"]);
    expect(titles("done today")).toEqual(["Finished"]);
  });

  it("status, priority and recurrence", () => {
    expect(titles("status is waiting")).toEqual(["Quote"]);
    expect(titles("status.type is ON_HOLD")).toEqual(["Quote"]);
    expect(titles("priority is high").sort()).toEqual(["Argument", "Slides"]);
    expect(titles("priority is low")).toEqual(["Overdue thing"]);
    expect(titles("priority is above none\nnot done").sort()).toEqual(["Argument", "Slides"]);
    expect(titles("is recurring")).toEqual(["Email +Cookbook editors"]);
  });

  it("text fields, tags and note tags", () => {
    expect(titles("description includes DRY")).toEqual(["Dry cleaning"]);
    expect(titles("description regex matches /^S/").sort()).toEqual(["Search", "Send draft", "Slides"]);
    expect(titles("path includes Daily\nheading includes Morning\nnot done").length).toBe(5);
    expect(titles("tags include #training\nnot done")).toEqual(["Slides"]);
    expect(titles("tag includes admin")).toEqual(["Plain task"]);
    expect(titles("tags do not include #training\npath includes Daily\nnot done").length).toBe(4);
    expect(titles("note tags include #project").length).toBe(6);
    expect(titles("filename includes 2026-10-29\nhas tags\nnot done").sort()).toEqual(["Plain task", "Slides"]);
  });

  it("projects", () => {
    expect(titles("project is Cookbook\nnot done")).toEqual(["Review", "Email +Cookbook editors", "Search", "Argument", "Send draft"]);
    expect(titles("project is +kitchen")).toEqual(["Quote"]);
    expect(titles("project is (Project) Kitchen")).toEqual(["Quote"]);
    expect(titles("project is Kitchen renovation")).toEqual(["Quote"]);
    expect(titles("project includes renovation")).toEqual(["Quote"]);
    expect(titles("no project\nnot done").sort()).toEqual(["Dry cleaning", "Overdue thing", "Plain task", "Slides"]);
    expect(titles("project status is waiting")).toEqual(["Quote"]);
    expect(titles("has project\nproject status is not waiting\nnot done").length).toBe(5);
    expect(titles("project includes cook\ndone")).toEqual(["Outline"]);
  });

  it("times and spans", () => {
    expect(titles("has time").sort()).toEqual(["Search", "Slides"]);
    expect(titles("time after 09:00")).toEqual([]);
    expect(titles("time on or after 9:00").sort()).toEqual(["Search", "Slides"]);
    expect(titles("spans multiple days")).toEqual(["Review"]);
  });

  it("boolean combinations", () => {
    expect(titles("(project is Kitchen) OR (priority is high)").sort()).toEqual(["Argument", "Quote", "Slides"]);
    expect(titles("NOT (done) AND (tags include #training)")).toEqual(["Slides"]);
    expect(titles('"has time" AND NOT "project is Cookbook"')).toEqual(["Slides"]);
    expect(titles("((has time) OR (has due date)) AND (not done)").sort()).toEqual(["Argument", "Quote", "Search", "Slides"]);
    expect(titles("(priority is high) XOR (has time)").sort()).toEqual(["Argument", "Search"]);
  });

  it("placeholders", () => {
    expect(titles("path includes {{query.file.path}}\nnot done").length).toBe(4);
    expect(titles("project is {{query.file.filenameWithoutExtension}}\ndone")).toEqual(["Outline"]);
  });

  it("excludes notes with the excluded tag", () => {
    expect(titles("description includes Milk")).toEqual([]);
  });

  it("reports lines it can't read, without stopping", () => {
    expect(errors("due before soonish")).toEqual(['Can\'t read the date "soonish"']);
    expect(errors("project is Nobody")[0]).toMatch(/No project is called/);
    expect(errors("flibbertigibbet")).toEqual(["Praxis doesn't understand this line"]);
    expect(errors("(done) AND")).toEqual(["The expression ends too early"]);
    expect(errors("(done) and (has time)")[0]).toMatch(/Expected AND/);
    expect(errors("sort by vibes")).toEqual(['Can\'t sort by "vibes"']);
    // The readable lines still count, and the unreadable one makes the query show nothing.
    const q = parseQuery("not done\nnonsense\nhas time", ctx);
    expect(q.filters).toHaveLength(3);
    expect(runQuery(q, model.tasks, ctx).matched).toBe(0);
    expect(runQuery(parseQuery("sort by vibes\nnot done", ctx), model.tasks, ctx).matched).toBeGreaterThan(0);
  });

  it("combines with any kind of bracket, or none", () => {
    const titles = (src: string) => runQuery(parseQuery(src, ctx), model.tasks, ctx).groups.flatMap((g) => g.tasks.map((t) => t.id)).sort();
    const parens = titles("(happens today) OR (happens tomorrow)");
    expect(parens.length).toBeGreaterThan(0);
    expect(titles("[happens today] OR [happens tomorrow]")).toEqual(parens);
    expect(titles("{happens today} OR {happens tomorrow}")).toEqual(parens);
    expect(titles('"happens today" OR "happens tomorrow"')).toEqual(parens);
    expect(titles("happens today OR happens tomorrow")).toEqual(parens);
    expect(errors("happens today OR happens tomorrow")).toEqual([]);
    expect(titles("not done AND NOT has time")).toEqual(titles("(not done) AND NOT (has time)"));
    // A part that isn't a whole instruction borrows the start of the one before.
    expect(titles("happens today OR tomorrow")).toEqual(parens);
    expect(errors("happens today OR tomorrow")).toEqual([]);
    expect(parseQuery("description includes cats OR dogs", ctx).filters[0].explain).toBe("(description includes cats) OR (description includes dogs)");
    expect(parseQuery("due before friday OR monday", ctx).filters[0].explain).toMatch(/^\(due before .+\) OR \(due before .+\)$/);
    expect(errors("happens today OR flibber")).not.toEqual([]);
  });

  it("reads dates from the name of the note holding the query", () => {
    const at = (path: string) => ({ ...ctx, queryPath: path });
    const ex = (src: string, path: string) => parseQuery(src, at(path)).filters[0]?.explain;
    expect(ex("due title date", "Daily/2026-10-27.md")).toBe("due on 2026-10-27");
    expect(ex("happens title date +1", "Daily/2026-10-27.md")).toBe("happens on 2026-10-28");
    expect(ex("happens title date - 2 weeks", "Meetings/2026-10-27 - weekly meeting notes.md")).toBe("happens on 2026-10-13");
    expect(ex("scheduled before title date", "Meetings/Notes from 2026-10-27 with the team.md")).toBe("scheduled before 2026-10-27");
    expect(ex("due title date OR title date +1", "Daily/2026-10-27.md")).toBe("(due on 2026-10-27) OR (due on 2026-10-28)");
    // The Tasks placeholder works too, even with words after the date.
    expect(ex("due on {{query.file.filenameWithoutExtension}}", "Daily/2026-10-27.md")).toBe("due on 2026-10-27");
    expect(ex("due on {{query.file.filenameWithoutExtension}}", "M/2026-10-27 - weekly meeting notes.md")).toBe("due on 2026-10-27");
    // Clear messages where it can't work.
    expect(parseQuery("due title date", at("Inbox.md")).errors[0].message).toMatch(/no date in it/);
    expect(parseQuery("due title date", { ...ctx, queryPath: undefined }).errors[0].message).toMatch(/inside a note/);
  });

  it("ignores comments and blank lines", () => {
    expect(errors("# a comment\n\nnot done")).toEqual([]);
  });
});

describe("layout", () => {
  it("sorts with Tasks' defaults after explicit sorts", () => {
    expect(titles("not done\npath includes Daily")).toEqual([
      "Overdue thing",
      "Slides",
      "Email +Cookbook editors",
      "Dry cleaning",
      "Plain task",
    ]);
    expect(titles("not done\npath includes Daily\nsort by description")).toEqual([
      "Dry cleaning",
      "Email +Cookbook editors",
      "Overdue thing",
      "Plain task",
      "Slides",
    ]);
    expect(titles("not done\npath includes Daily\nsort by priority\nsort by description reverse")[0]).toBe("Slides");
  });

  it("sorts by project order", () => {
    expect(titles("project is Cookbook\nnot done\nsort by project order")).toEqual([
      "Review",
      "Email +Cookbook editors",
      "Search",
      "Argument",
      "Send draft",
    ]);
  });

  it("groups, including tasks in several groups", () => {
    const q = parseQuery("not done\ngroup by project", ctx);
    const r = runQuery(q, model.tasks, ctx);
    expect(r.groups.map((g) => [g.headings[0], g.tasks.length])).toEqual([
      ["(Project) Cookbook", 5],
      ["Kitchen renovation", 1],
      ["No project", 4],
    ]);
    const byDate = runQuery(parseQuery("not done\npath includes Daily\ngroup by happens", ctx), model.tasks, ctx);
    expect(byDate.groups.map((g) => g.headings[0])).toEqual(["Tue 20 Oct", "Thu 29 Oct", "Fri 30 Oct", "Sat 31 Oct", "No date"]);
    const nested = runQuery(parseQuery("not done\ngroup by project\ngroup by status.name", ctx), model.tasks, ctx);
    expect(nested.groups[1].headings).toEqual(["Kitchen renovation", "Waiting"]);
  });

  it("limits, hides and explains", () => {
    const q = parseQuery("not done\nlimit 2\nhide backlink\nshort mode\nexplain", ctx);
    const r = runQuery(q, model.tasks, ctx);
    expect(r.shown).toBe(2);
    expect(r.matched).toBe(10);
    expect(q.hidden.has("backlink")).toBe(true);
    expect(q.shortMode && q.explain).toBe(true);
    expect(explainQuery(parseQuery("due before next friday", ctx))).toEqual(["due before 2026-11-06"]);
    expect(errors("hide sparkles")).toEqual(['Can\'t hide "sparkles"']);
  });
});

describe("negated filters", () => {
  it("reads 'is not' correctly everywhere", () => {
    expect(titles("status is not waiting\nhas due date")).toEqual(["Argument"]);
    expect(titles("status.type is not TODO\nnot done")).toEqual(["Quote"]);
    expect(titles("project is not Cookbook\nhas project")).toEqual(["Quote"]);
    expect(titles("project status is not In progress\nhas project")).toEqual(["Quote"]);
  });
});

describe("hints for empty results", () => {
  it("points from due to scheduled and back", () => {
    expect(emptyResultHint("not done\ndue 2026-10-31", model.tasks, ctx)).toMatch(/2 tasks are scheduled then/);
    expect(emptyResultHint("not done\ndue 2026-10-20", model.tasks, ctx)).toMatch(/1 task is scheduled then/);
    expect(emptyResultHint("scheduled 2026-11-27", model.tasks, ctx)).toMatch(/1 task has a deadline then/);
    expect(emptyResultHint("due 2026-12-25", model.tasks, ctx)).toBeUndefined();
    expect(emptyResultHint("no due date\ndescription includes zzz", model.tasks, ctx)).toBeUndefined();
  });
});
