import { describe, expect, it } from "vitest";
import { agendaDay } from "../src/calendar/agenda";
import { buildEvents } from "../src/calendar/events";
import { buildModel } from "../src/model/build";
import { compareByOrder, renameInOrder, reorder } from "../src/model/projectOrder";
import { addProjectTag, defaultProjectTemplate, fillProjectTemplate, projectTemplatePath } from "../src/model/projectTemplate";
import { parseQuery } from "../src/query/query";
import { linkResolver, note } from "./helpers/notes";

describe("project order", () => {
  const all = ["A", "B", "C", "D"];
  it("moves a project before or after another, or to the end", () => {
    expect(reorder(all, "D", "B", true)).toEqual(["A", "D", "B", "C"]);
    expect(reorder(all, "A", "C", false)).toEqual(["B", "C", "A", "D"]);
    expect(reorder(all, "B", null, false)).toEqual(["A", "C", "D", "B"]);
    expect(reorder(all, "B", "gone", true)).toEqual(["A", "C", "D", "B"]);
  });
  it("puts placed projects first, in order, and the rest alphabetically", () => {
    const p = (path: string, name = path) => ({ path, name });
    const list = [p("x", "Zebra"), p("y", "Apple"), p("z", "Mango"), p("w", "Banana")];
    expect([...list].sort((a, b) => compareByOrder(["z", "x"], a, b)).map((x) => x.name)).toEqual(["Mango", "Zebra", "Apple", "Banana"]);
    expect([...list].sort((a, b) => compareByOrder([], a, b)).map((x) => x.name)).toEqual(["Apple", "Banana", "Mango", "Zebra"]);
  });
  it("follows renamed notes", () => {
    expect(renameInOrder(["a.md", "b.md"], "a.md", "Projects/a.md")).toEqual(["Projects/a.md", "b.md"]);
  });
});

describe("project template", () => {
  const now = (f: string) => (f === "HH:mm" ? "09:30" : f === "YYYY-MM-DD" ? "2026-10-30" : `[${f}]`);
  const v = { title: "Grant bid", short: "Grant", status: "Planned", deadline: "2026-12-01", description: "For the spring call" };
  it("fills the placeholders and leaves anything else alone", () => {
    const text = "# {{title}} (+{{ short }})\n{{description}}\nDue {{deadline}}, {{Status}}\nMade {{date}} {{time}} {{date:DD MMM}}\n<% tp.date.now() %> {{unknown}}";
    expect(fillProjectTemplate(text, v, now)).toBe(
      "# Grant bid (+Grant)\nFor the spring call\nDue 2026-12-01, Planned\nMade 2026-10-30 09:30 [DD MMM]\n<% tp.date.now() %> {{unknown}}",
    );
    expect(fillProjectTemplate("{{deadline}}|{{description}}", { title: "T", short: "T", status: "Planned" }, now)).toBe("|");
  });
  it("lives in the templates folder unless set", () => {
    expect(projectTemplatePath("", "Templates")).toBe("Templates/Praxis project.md");
    expect(projectTemplatePath("", "/Meta/Templates/")).toBe("Meta/Templates/Praxis project.md");
    expect(projectTemplatePath("", "")).toBe("Templates/Praxis project.md");
    expect(projectTemplatePath("Templates/Project", "Templates")).toBe("Templates/Project.md");
  });
  it("starts with a heading, the description and the plan, and no properties", () => {
    expect(defaultProjectTemplate("Plan")).toBe("# {{title}}\n\n{{description}}\n\n## Plan\n\n");
  });
  it("adds the project tag, keeping others", () => {
    const a: Record<string, unknown> = { tags: ["work"] };
    addProjectTag(a);
    expect(a.tags).toEqual(["project", "work"]);
    const b: Record<string, unknown> = { Tags: "project, work" };
    addProjectTag(b);
    expect(b.Tags).toEqual(["project", "work"]);
    const c: Record<string, unknown> = {};
    addProjectTag(c);
    expect(c.tags).toEqual(["project"]);
  });
});

describe("agenda order and groups", () => {
  const notes = [
    note("Projects/Alpha.md", "---\ntags: [project]\nshort: Alpha\n---\n# Alpha"),
    note("Projects/Beta.md", "---\ntags: [project]\nshort: Beta\n---\n# Beta"),
    note(
      "Daily/2026-11-03.md",
      `- [ ] Morning +Beta 2026-11-03 09:00
- [ ] Urgent +Alpha 2026-11-03 14:00 p1
- [ ] Errand #home 2026-11-03
- [ ] Minor +Alpha 2026-11-03 p3
- [ ] Important +Beta 2026-11-03 p2`,
    ),
  ];
  const model = buildModel(notes, { planHeading: "Plan", excludeTag: "", resolveLink: linkResolver(notes.map((n) => n.path)) });
  const ctx = { today: "2026-11-01", model };
  const events = buildEvents(model.tasks, "2026-11-03", "2026-11-03", { showDone: false });
  const titles = (q: string) => agendaDay(events, parseQuery(q, ctx)).map((g) => [g.headings.join(" · "), g.events.map((e) => e.task.title)]);

  it("orders by priority by default, then all-day before timed", () => {
    expect(titles("")).toEqual([["", ["Urgent", "Important", "Errand", "Morning", "Minor"]]]);
  });
  it("uses sort by instead", () => {
    // Timed first (as in query blocks); ties fall back to the default order.
    expect(titles("sort by time")[0][1]).toEqual(["Morning", "Urgent", "Important", "Errand", "Minor"]);
  });
  it("groups inside the day, keeping the order within each group", () => {
    const g = titles("group by project");
    expect(g.map((x) => x[1])).toEqual([["Urgent", "Minor"], ["Important", "Morning"], ["Errand"]]);
    expect(g[0][0]).toContain("Alpha");
    expect(titles("group by project reverse").map((x) => x[1])[0]).toEqual(["Errand"]);
  });
});
