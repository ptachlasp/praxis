import { describe, expect, it } from "vitest";
import { buildModel } from "../src/model/build";
import { defaultAction, findHubs, HubAction, matchScore, patchFrontmatter, planItmMigration, taskBlocks } from "../src/migrate/itm";
import { linkResolver, note } from "./helpers/notes";
import { parse as parseYaml } from "yaml";

const files: Record<string, string> = {
  "Projects/(Project) Book club cookbook.md": "---\ntags:\n  - project\nshort: Cookbook\ntitle: Book club cookbook for members\n---\n# Book\n\n## Plan\n\n- [ ] Collect recipes\n\n## Notes\nSome notes",
  "Projects/(Project) Street survey.md": "---\ntags: [project]\nshort: Survey\ndescription: Our survey\n---\n# Survey\n",
  "ITM/Book club tasks.md": "---\ntags:\n  - project\nstatus: In progress\ndescription: Old ITM hub for the book club\ncolour: teal\n---\nIntro text stays.\n- [ ] Check citation style 2026-11-06 10:00 1h\n    - [ ] Sub step\n    Notes under it\n- [ ] Ask for the reading list p2\n\n```\n- [ ] not a task (code)\n```\n",
  "ITM/Survey tasks.md": "---\ntags: [project]\ndescription: Hub description\n---\n- [ ] Book a room for the pilot {2026-11-12}\n",
  "ITM/Garden.md": "---\ntags: [project]\n---\n- [ ] Plant bulbs\n",
  "Daily/2026-10-29.md": "---\nproject: \"[[Book club tasks]]\"\n---\n- [ ] Loose task ~[[Book club tasks#Inbox]]\n- [ ] Other ~[[Garden]]\n",
};
const paths = Object.keys(files);
const resolve = linkResolver(paths);
const model = buildModel(paths.map((p) => note(p, files[p])), { planHeading: "Plan", excludeTag: "", resolveLink: resolve });
const texts = new Map(Object.entries(files));
const fms = new Map(paths.map((p) => {
  const t = files[p];
  if (!t.startsWith("---")) return [p, {}];
  const end = t.indexOf("\n---", 3);
  return [p, parseYaml(t.slice(4, end)) ?? {}];
}) as [string, Record<string, unknown>][]);

describe("finding ITM hubs", () => {
  const hubs = findHubs(model, texts);
  it("lists project notes without a short name, with a suggested match", () => {
    expect(hubs.map((h) => [h.project.name, h.tasks, h.suggestion])).toEqual([
      ["Book club tasks", 2, "Projects/(Project) Book club cookbook.md"],
      ["Garden", 1, undefined],
      ["Survey tasks", 1, "Projects/(Project) Street survey.md"],
    ]);
    expect(defaultAction(hubs[1], model)).toEqual({ kind: "keep", short: "Garden" });
  });
  it("scores names by shared words", () => {
    const p = (n: string) => [...model.projects.values()].find((x) => x.name === n)!;
    expect(matchScore(p("Book club tasks"), p("(Project) Book club cookbook"))).toBe(1);
    expect(matchScore(p("Garden"), p("(Project) Street survey"))).toBe(0);
  });
  it("finds task blocks with what's indented under them, outside code", () => {
    expect(taskBlocks(files["ITM/Book club tasks.md"])).toEqual([[8, 3], [11, 1]]);
  });
});

describe("planning the merge", () => {
  const hubs = findHubs(model, texts);
  const choices = new Map<string, HubAction>([
    ["ITM/Book club tasks.md", { kind: "merge", into: "Projects/(Project) Book club cookbook.md", description: "project" }],
    ["ITM/Survey tasks.md", { kind: "merge", into: "Projects/(Project) Street survey.md", description: "both" }],
    ["ITM/Garden.md", { kind: "keep", short: "Garden" }],
  ]);
  const plan = planItmMigration(model, texts, fms, hubs, choices, { planHeading: "Plan", archiveFolder: "Archive/ITM hubs", resolveLink: resolve });
  const c = (p: string) => plan.changes.find((x) => x.path === p)!;

  it("moves hub tasks under the project's plan, in order, keeping the rest of the hub", () => {
    const book = c("Projects/(Project) Book club cookbook.md").text!;
    expect(book).toContain("## Plan\n\n- [ ] Collect recipes\n- [ ] Check citation style 2026-11-06 10:00 1h\n    - [ ] Sub step\n    Notes under it\n- [ ] Ask for the reading list p2\n\n## Notes");
    const hub = c("ITM/Book club tasks.md").text!;
    expect(hub).toContain("Intro text stays.");
    expect(hub).not.toContain("Check citation style");
    expect(hub).toContain("- [ ] not a task (code)");
    // A project without a plan heading gets one.
    expect(c("Projects/(Project) Street survey.md").text).toContain("## Plan\n\n- [ ] Book a room for the pilot {2026-11-12}");
  });

  it("brings over missing properties and the description as chosen", () => {
    expect(c("Projects/(Project) Book club cookbook.md").frontmatter!.set).toEqual({ description: "Old ITM hub for the book club", colour: "teal" });
    expect(c("Projects/(Project) Street survey.md").frontmatter!.set).toEqual({ description: "Our survey Hub description" });
  });

  it("archives merged hubs (untagged as projects) and keeps the others", () => {
    expect(plan.moves).toEqual([
      { from: "ITM/Book club tasks.md", to: "Archive/ITM hubs/Book club tasks.md" },
      { from: "ITM/Survey tasks.md", to: "Archive/ITM hubs/Survey tasks.md" },
    ]);
    expect(c("ITM/Book club tasks.md").frontmatter).toMatchObject({ removeTags: ["project"], addTags: ["itm-hub"] });
    expect(c("ITM/Garden.md").frontmatter).toEqual({ addShorts: ["Garden"] });
    expect(plan.moves.some((m) => m.from === "ITM/Garden.md")).toBe(false);
  });

  it("re-points project: properties and ITM destinations at the project", () => {
    const daily = c("Daily/2026-10-29.md");
    expect(daily.frontmatter!.projectRefs).toEqual({ from: ["ITM/Book club tasks.md"], to: "[[(Project) Book club cookbook]]" });
    expect(daily.text).toContain("- [ ] Loose task ~[[(Project) Book club cookbook]]");
    expect(daily.text).toContain("- [ ] Other ~[[Garden]]");
  });

  it("does nothing for skipped hubs", () => {
    const none = planItmMigration(model, texts, fms, hubs, new Map(), { planHeading: "Plan", archiveFolder: "Archive/ITM hubs", resolveLink: resolve });
    expect(none).toEqual({ changes: [], moves: [] });
  });
});

describe("frontmatter patches", () => {
  it("sets, retags, adds short names and rewrites project references", () => {
    const fm: Record<string, unknown> = { tags: ["project", "work"], short: "Old", project: ["[[Book club tasks]]", "[[Other]]"] };
    patchFrontmatter(fm, { set: { description: "x" }, removeTags: ["project"], addTags: ["itm-hub"], addShorts: ["New"], projectRefs: { from: ["ITM/Book club tasks.md"], to: "[[P]]" } }, (r) => resolve(r));
    expect(fm).toEqual({ tags: ["work", "itm-hub"], short: ["Old", "New"], project: ["[[P]]", "[[Other]]"], description: "x" });
  });
});
