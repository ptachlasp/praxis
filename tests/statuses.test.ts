import { describe, expect, it } from "vitest";
import { buildModel } from "../src/model/build";
import { DEFAULT_STATUSES, defaultStatus, findStatus, renameStatus, resolveStatus } from "../src/model/statuses";
import { nextZoom, scaleForWidth } from "../src/timeline/model";
import { parseQuery, runQuery } from "../src/query/query";
import { note } from "./helpers/notes";

describe("project statuses", () => {
  it("reads ITM's names and the new ones", () => {
    expect(resolveStatus("To do", DEFAULT_STATUSES)).toBe("todo");
    expect(resolveStatus("Planned", DEFAULT_STATUSES)).toBe("todo");
    expect(resolveStatus("in-progress", DEFAULT_STATUSES)).toBe("doing");
    expect(resolveStatus("On hold", DEFAULT_STATUSES)).toBe("waiting");
    expect(resolveStatus(undefined, DEFAULT_STATUSES)).toBe("todo");
    expect(resolveStatus("Something odd", DEFAULT_STATUSES)).toBe("todo");
    expect(DEFAULT_STATUSES[1].name).toBe("Planned");
  });

  it("keeps a renamed status answering to its old name", () => {
    const r = renameStatus(DEFAULT_STATUSES[2], "Paused");
    expect(r.name).toBe("Paused");
    expect(findStatus([r], "Waiting")?.id).toBe("waiting");
    expect(findStatus([r], "paused")?.id).toBe("waiting");
  });

  it("uses your own list and order everywhere", () => {
    const mine = [
      { id: "waiting", name: "Waiting", matches: ["waiting"], finished: false },
      { id: "todo", name: "Planned", matches: ["planned", "to do"], finished: false },
      { id: "x1", name: "Someday", matches: [], finished: false },
      { id: "done", name: "Done", matches: ["done"], finished: true },
    ];
    const model = buildModel(
      [
        note("a.md", "---\ntags: [project]\nshort: A\nstatus: Someday\n---\n- [ ] a1"),
        note("b.md", "---\ntags: [project]\nshort: B\nstatus: To do\n---\n- [ ] b1"),
        note("c.md", "---\ntags: [project]\nshort: C\nstatus: In progress\n---\n- [ ] c1"),
      ],
      { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined, statuses: mine },
    );
    expect(model.projects.get("a.md")!.status).toBe("x1");
    expect(model.projects.get("b.md")!).toMatchObject({ status: "todo", statusText: "To do" });
    // "In progress" isn't in this list, so it counts as the default (Planned).
    expect(model.projects.get("c.md")!.status).toBe("todo");
    expect(defaultStatus(mine).name).toBe("Planned");
    const ctx = { today: "2026-10-30", model };
    expect(runQuery(parseQuery("project status is Someday", ctx), model.tasks, ctx).matched).toBe(1);
    expect(parseQuery("project status is Nonsense", ctx).errors[0].message).toMatch(/No project status is called "Nonsense"/);
    const groups = runQuery(parseQuery("group by project status", ctx), model.tasks, ctx).groups.map((g) => g.headings[0]);
    expect(groups).toEqual(["Planned", "Someday"]);
  });
});

describe("timeline zoom", () => {
  it("steps through zoom levels and picks headings by width", () => {
    expect(nextZoom(16, 1)).toBe(20);
    expect(nextZoom(16, -1)).toBe(14);
    expect(nextZoom(80, 1)).toBe(80);
    expect(nextZoom(3, -1)).toBe(3);
    expect(nextZoom(17, -1)).toBe(16);
    expect([40, 30, 24, 9, 8, 3].map(scaleForWidth)).toEqual(["day", "day", "week", "week", "month", "month"]);
  });
});
