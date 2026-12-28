import { describe, expect, it } from "vitest";
import { buildModel } from "../src/model/build";
import { addShort, projectFileName, projectNoteContent, suggestShort, unknownShorts } from "../src/model/projectNote";
import { parseQuery, runQuery } from "../src/query/query";
import { note } from "./helpers/notes";

const model = buildModel(
  [
    note("P/Focus.md", "---\ntags: [project]\nshort: [Focus, Employ]\ntitle: Employability focus groups\n---\n- [ ] a"),
    note("P/Paper.md", "---\ntags: [project]\nshort: Paper\n---"),
    note("D/day.md", "- [ ] Plan +Employ sessions\n- [ ] Write to +Focus\n- [ ] Ask +Garage about it"),
  ],
  { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined },
);

describe("several short names", () => {
  it("lets a project answer to each of its names", () => {
    const p = model.projects.get("P/Focus.md")!;
    expect(p.short).toBe("Focus");
    expect(p.shorts).toEqual(["Focus", "Employ"]);
    expect(model.tasks.find((t) => t.title.startsWith("Plan"))!.projectPaths).toEqual(["P/Focus.md"]);
    const ctx = { today: "2026-10-29", model };
    expect(runQuery(parseQuery("project is Employ", ctx), model.tasks, ctx).matched).toBe(3);
  });
});

describe("new projects", () => {
  it("suggests a free short name from the title", () => {
    const taken = (s: string) => model.byShort.has(s.toLowerCase());
    expect(suggestShort("Book club cookbook", taken)).toBe("Book");
    expect(suggestShort("Focus's second study", taken)).toBe("FocusSecond");
    expect(suggestShort("(Project) Paper's draft", taken)).toBe("PaperDraft");
    expect(suggestShort("paper", taken)).toBe("Paper2");
    expect(suggestShort("", taken)).toBe("");
  });

  it("makes a safe file name from the pattern", () => {
    expect(projectFileName("(Project) {title}", "The visa: application")).toBe("(Project) The visa- application");
    expect(projectFileName("{title}", "  A/B #1 ")).toBe("A-B -1");
    expect(projectFileName("no placeholder", "X")).toBe("X");
  });

  it("writes the note with properties and a plan section", () => {
    expect(projectNoteContent({ title: "Garage's visa application", short: "Garage", status: "In progress", colour: "green", deadline: "2026-12-01" }, "Plan")).toBe(
      '---\ntags:\n  - project\ntitle: "Garage\'s visa application"\nshort: Garage\nstatus: In progress\ncolour: green\ndeadline: 2026-12-01\n---\n\n# Garage\'s visa application\n\n## Plan\n\n',
    );
  });

  it("adds a short name alongside existing ones", () => {
    const a: Record<string, unknown> = {};
    addShort(a, "Paper");
    expect(a.short).toBe("Paper");
    const b: Record<string, unknown> = { short: "Focus" };
    addShort(b, "Paper");
    expect(b.short).toEqual(["Focus", "Paper"]);
    const c: Record<string, unknown> = { Short: ["Focus"] };
    addShort(c, "focus");
    expect(c.Short).toEqual(["Focus"]);
  });

  it("finds +names no project answers to", () => {
    expect(unknownShorts("- [ ] Ask +Garage and +Focus and +Nobody", model, ["nobody"])).toEqual(["Garage"]);
    expect(unknownShorts("not a task +Garage", model, [])).toEqual([]);
  });
});

describe("project colours", () => {
  it("quotes hex codes so they survive in properties", async () => {
    const { parse } = await import("yaml");
    const text = projectNoteContent({ title: "T", short: "T", status: "Planned", colour: "#3a7bd5" }, "Plan");
    expect(text).toContain('colour: "#3a7bd5"');
    expect(parse(text.split("---")[1]).colour).toBe("#3a7bd5");
    expect(projectNoteContent({ title: "T", short: "T", status: "Planned", colour: "light grey" }, "Plan")).toContain("colour: light grey");
  });
});
