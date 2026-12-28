import { describe, expect, it } from "vitest";
import { agendaDay, agendaEventsOn, overdueTasks } from "../src/calendar/agenda";
import { buildEvents } from "../src/calendar/events";
import { agendaMarkdown, copyDate, COPY_KEY, dayMarkdown, queryMarkdown, taskMarkdown } from "../src/export/copyText";
import { buildModel } from "../src/model/build";
import { parseQuery, runQuery } from "../src/query/query";
import { parseTaskLine } from "../src/task/parse";
import { note } from "./helpers/notes";

const TODAY = "2026-11-26";
const model = buildModel(
  [
    note(
      "Daily/2026-11-27.md",
      `- [ ] Team lunch plan +TL 2026-11-27 10:00-11:00
- [ ] Fill form 3 2026-11-27 {2026-11-28} p1
    - note: 6 left
      second line
- [/] Read chapter 2026-11-27
- [x] Done thing 2026-11-27 ✓2026-11-27`,
    ),
    note(
      "Projects/Paper.md",
      `- [ ] Send comments {2026-11-24} p1
- [?] Wait for reply 2026-11-30 #email
- [ ] Weekly sync 2026-11-23 09:00-09:30 every week
- [ ] Someday`,
    ),
  ],
  { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined },
);
const t = (title: string) => model.tasks.find((x) => x.title === title)!;
const ctx = { today: TODAY, model };

describe("0.8.10: copy output", () => {
  it("dates are written the same way everywhere", () => {
    expect(copyDate("2026-11-26")).toBe("Thu 26 Nov 2026");
    expect(copyDate("2027-01-04", false)).toBe("Mon 4 Jan");
  });

  it("a task keeps its own line, without quote or indent, with its note under it", () => {
    expect(taskMarkdown(t("Send comments"))).toBe("- [ ] Send comments {2026-11-24} p1 · [[Paper]]");
    expect(taskMarkdown(t("Fill form 3"))).toBe("- [ ] Fill form 3 2026-11-27 {2026-11-28} p1 · [[2026-11-27]]\n    note: 6 left\n    second line");
    expect(taskMarkdown(t("Read chapter"))).toBe("- [/] Read chapter 2026-11-27 · [[2026-11-27]]");
    // In a callout, indented under another task.
    const quoted = { ...parseTaskLine(">   - [?] Ask Sam +DIY")!, basename: "Notes" } as never;
    expect(taskMarkdown(quoted)).toBe("- [?] Ask Sam +DIY · [[Notes]]");
  });

  it("a query keeps its groups, its limit and the key", () => {
    const q = parseQuery("not done\ngroup by status\nlimit 3", ctx);
    const out = queryMarkdown(runQuery(q, model.tasks, ctx), { title: "Queries", today: TODAY });
    expect(out.text.startsWith("# Praxis · Queries · Thu 26 Nov 2026\n")).toBe(true);
    expect(out.text).toMatch(/\n## [^\n]+\n\n- \[/);
    expect(out.text).toMatch(/Showing 3 of \d+ matching tasks\./);
    expect(out.text.trimEnd().endsWith(COPY_KEY.split("\n").pop()!)).toBe(true);
    expect(out.count).toBe(3);
  });

  it("nested groups write only the headings that change", () => {
    const q = parseQuery("not done\nhas scheduled date\ngroup by status\ngroup by filename", ctx);
    const out = queryMarkdown(runQuery(q, model.tasks, ctx), { title: "Q", today: TODAY });
    const h2 = out.text.split("\n").filter((l) => l.startsWith("## "));
    expect(new Set(h2).size).toBe(h2.length);
    expect(out.text).toContain("\n### ");
  });

  it("the day view lists all-day tasks first, then by time, each once", () => {
    const events = buildEvents(model.tasks, "2026-11-27", "2026-11-27", { showDone: false });
    const out = dayMarkdown("2026-11-27", events, { today: TODAY, filter: "+TL\n not done " });
    const lines = out.text.split("\n").filter((l) => l.startsWith("- ["));
    expect(lines.map((l) => l.slice(6, 20))).toEqual(["Fill form 3 20", "Read chapter 2", "Team lunch pla"]);
    expect(out.text).toContain("# Praxis · Day · Fri 27 Nov 2026 · Thu 26 Nov 2026");
    expect(out.text).toContain("Filter: +TL; not done");
    expect(out.text).not.toContain("Done thing");
    expect(out.count).toBe(3);
  });

  it("the agenda has Overdue first, then each day, as on screen", () => {
    const days = ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30"];
    const q = parseQuery("", ctx);
    const events = buildEvents(model.tasks, days[0], days[4], { showDone: false });
    const listed = days
      .map((date) => ({ date, groups: agendaDay(agendaEventsOn(events, days, date), q) }))
      .filter((d) => d.groups.length || d.date === TODAY);
    const out = agendaMarkdown(listed, overdueTasks(model.tasks, TODAY), { today: TODAY });
    const heads = out.text.split("\n").filter((l) => l.startsWith("## "));
    expect(heads).toEqual(["## Overdue", "## Thu 26 Nov (today)", "## Fri 27 Nov", "## Sat 28 Nov", "## Mon 30 Nov"]);
    // Today with nothing on it still says so; the deadline shows on its own day.
    expect(out.text).toContain("## Thu 26 Nov (today)\n\nNothing planned.");
    expect(out.text).toContain("## Sat 28 Nov\n\n- [ ] Fill form 3");
    // A repeat's next occurrence appears under its day.
    expect(out.text).toContain("## Mon 30 Nov\n\n- [?] Wait for reply");
    expect(out.text).toMatch(/## Mon 30 Nov[\s\S]*Weekly sync/);
  });

  it("group by in the agenda's filter adds subheadings", () => {
    const days = ["2026-11-27"];
    const q = parseQuery("group by status", ctx);
    const events = buildEvents(model.tasks, days[0], days[0], { showDone: false });
    const out = agendaMarkdown([{ date: days[0], groups: agendaDay(agendaEventsOn(events, days, days[0]), q) }], [], {
      today: TODAY,
      filter: "group by status",
    });
    expect(out.text).toMatch(/## Fri 27 Nov\n\n### /);
    expect(out.text).not.toContain("## Overdue");
  });
});
