import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildModel } from "../src/model/build";
import { projectOfLine, readTasksGoTo, taskTargets } from "../src/model/taskTarget";
import { fieldHint } from "../src/nl/fieldSuggest";
import { quickAddTask } from "../src/nl/suggest";
import { parseQuery, runQuery } from "../src/query/query";
import { note } from "./helpers/notes";

const TODAY = "2026-12-29";
const model = buildModel(
  [
    note("Projects/Kitchen refit.md", "---\ntags: project\nshort: Kitchen\n---\n## Plan\n- [ ] Order tiles every week\n"),
    note("Projects/Garden.md", "---\ntags: project\nshort: Garden\n---\n"),
    note("Work/Notes.md", "---\ntags: meeting\n---\n- [ ] Ring Sam\n"),
  ],
  { planHeading: "Plan", excludeTag: "no-task", resolveLink: () => undefined },
);

describe("where a new task goes", () => {
  const kitchen = model.byShort.get("kitchen")![0];

  it("moves old settings to project notes once, and keeps later choices", () => {
    expect(readTasksGoTo({})).toBe("project");
    expect(readTasksGoTo({ tasksGoTo: "daily" })).toBe("project");
    expect(readTasksGoTo({ tasksGoTo: "daily", projectNotes: true })).toBe("daily");
    expect(readTasksGoTo({ tasksGoTo: "note" })).toBe("note");
    expect(readTasksGoTo({ tasksGoTo: "nonsense", projectNotes: true })).toBe("project");
  });

  it("finds the first project that exists, mid-title or at the end", () => {
    expect(projectOfLine("- [ ] Collect the paint 2026-12-30 +Kitchen", model.byShort)?.path).toBe("Projects/Kitchen refit.md");
    expect(projectOfLine("- [ ] Ask +garden about paint +Kitchen", model.byShort)?.path).toBe("Projects/Garden.md");
    expect(projectOfLine("- [ ] Paint +Nowhere +Kitchen", model.byShort)?.path).toBe("Projects/Kitchen refit.md");
    expect(projectOfLine("- [ ] Paint", model.byShort)).toBeUndefined();
  });

  it("puts the usual note first and offers the others", () => {
    const kinds = (goTo: "project" | "daily" | "note", p = true) => taskTargets(goTo, "Daily/2026-12-30.md", "Tasks.md", p ? kitchen : undefined).map((t) => t.kind);
    expect(kinds("project")).toEqual(["project", "daily"]);
    expect(kinds("project", false)).toEqual(["daily"]);
    expect(kinds("daily")).toEqual(["daily", "project"]);
    expect(kinds("note")).toEqual(["note", "project", "daily"]);
    expect(taskTargets("project", "Daily/2026-12-30.md", "", kitchen).map((t) => t.menuName)).toEqual(["Project note: Kitchen refit", "Daily note: 2026-12-30"]);
  });
});

it("a reminder on a dated line isn't told to give the task a date", () => {
  const line = "Collect the paint tomorrow 4-5pm p2 +Kitchen remind 30m before";
  expect(fieldHint(line, line.length, TODAY, false, quickAddTask(line, TODAY, false))?.label).toBe("✓ Reminder · Wed 30 Dec 15:30");
});

const CTX = { today: TODAY, model };

describe("the guide's filters", () => {
  const titles = (q: string) => runQuery(parseQuery(q, CTX), model.tasks, CTX).groups.flatMap((g) => g.tasks.map((t) => t.title));
  it("reads the ones added in 0.9.5", () => {
    expect(titles("recurrence includes week")).toEqual(["Order tiles"]);
    expect(titles("root includes Work")).toEqual(["Ring Sam"]);
    expect(titles("note tags include #meeting")).toEqual(["Ring Sam"]);
    expect(titles("group by root")).toHaveLength(2);
  });
  // The guide is in the repository, not in the source zip.
  it.skipIf(!existsSync("docs/guide.md"))("lists every field a query can group by", () => {
    const source = readFileSync("src/query/query.ts", "utf8");
    const part = source.slice(source.indexOf("function grouperFor"), source.indexOf("// ───────────────────────── parsing"));
    const guide = readFileSync("docs/guide.md", "utf8").split("\n").find((l) => l.startsWith("- **Group by:**"))!;
    // `start` and `status.type` are the Tasks plugin's names for `scheduled` and `status`.
    const missing = [...part.matchAll(/case "([^"]+)":/g)].map((m) => m[1]).filter((f) => !guide.includes(`\`${f}\``) && !["start", "status.type"].includes(f));
    expect(missing).toEqual([]);
  });
});
