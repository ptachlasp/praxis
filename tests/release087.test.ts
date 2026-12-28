import { describe, expect, it } from "vitest";
import { remindOptions } from "../src/nl/remindOptions";
import { readWidgetFile, runWidget, plainTitle } from "../src/query/phoneWidgets";
import { isGeneratedPhoneNote, isPhoneFile } from "../src/task/phoneFiles";
import { guideTrigger, guideTriggerInLine } from "../src/nl/guide";
import { buildModel } from "../src/model/build";
import { parseTaskLine } from "../src/task/parse";

const NOW = "2026-11-25 21:15";
const pick = (o: { label: string; text: string; whenLabel: string }[]) => o.map((x) => `${x.label} | ${x.text} | ${x.whenLabel}`);

describe("0.8.7: the reminder list", () => {
  it("a task with a time: past choices and ones at the same moment left out", () => {
    expect(pick(remindOptions({ scheduled: { date: "2026-11-25", start: "22:00" } }, NOW))).toEqual([
      "15 minutes before | 15m before | 21:45",
      "At the start | at start | 22:00",
    ]);
  });
  it("a task later in the week", () => {
    expect(pick(remindOptions({ scheduled: { date: "2026-11-27", start: "14:00" } }, NOW))).toEqual([
      "15 minutes before | 15m before | Fri 13:45",
      "1 hour before | 1h before | Fri 13:00",
      "At the start | at start | Fri 14:00",
      "In 30 minutes | 2026-11-25 21:45 | 21:45",
      "Tomorrow morning | 2026-11-26 09:00 | Thu 09:00",
    ]);
  });
  it("a date-only task uses the reminder time", () => {
    expect(pick(remindOptions({ scheduled: { date: "2026-11-27" } }, NOW, "08:30"))).toEqual([
      "On the day at 08:30 | at start | Fri 08:30",
      "The day before at 08:30 | 1d before | Thu 08:30",
      "In 30 minutes | 2026-11-25 21:45 | 21:45",
    ]);
  });
  it("a task with no date: from now only", () => {
    expect(pick(remindOptions({}, "2026-11-25 10:00"))).toEqual([
      "In 30 minutes | 2026-11-25 10:30 | 10:30",
      "In 1 hour | 2026-11-25 11:00 | 11:00",
      "This evening | 2026-11-25 18:00 | 18:00",
      "Tomorrow morning | 2026-11-26 09:00 | Thu 09:00",
    ]);
  });
  it("a repeating task gets no fixed moments", () => {
    expect(pick(remindOptions({ scheduled: { date: "2026-11-26", start: "07:00" }, repeat: "every day" }, NOW)).map((l) => l.split(" | ")[0])).toEqual([
      "15 minutes before",
      "1 hour before",
      "At the start",
    ]);
  });
  it("the trigger carries the task's dates", () => {
    const t = guideTriggerInLine("- [ ] Call Tim 2026-11-26 17:00 remind", 38)!;
    expect(t).toMatchObject({ kind: "remind", offer: false, task: { scheduled: { date: "2026-11-26", start: "17:00" } } });
    expect(guideTrigger("Call Tim remind", 15, () => ({}))).toMatchObject({ offer: true });
  });
});

describe("0.8.7: the phone app's files and widgets", () => {
  it("knows its files", () => {
    for (const p of ["Praxis/reminders.md", "Praxis reminders.md", "Praxis/inbox/task-x.md", "Praxis inbox/task-x.md", "Praxis/widgets/w-1.md"]) expect(isPhoneFile(p)).toBe(true);
    for (const p of ["Praxis/My plans.md", "Praxis.md", "Daily/2026-11-25.md"]) expect(isPhoneFile(p)).toBe(false);
    expect(isGeneratedPhoneNote("---\npraxis: reminders\n---\ntext")).toBe(true);
    expect(isGeneratedPhoneNote("# My note")).toBe(false);
  });
  it("reads a widget note", () => {
    expect(readWidgetFile('---\npraxis: widget\nid: w-abc\ntitle: "Today"\n---\n```praxis\nnot done\nhappening today\n```\n')).toEqual({ id: "w-abc", title: "Today", query: "not done\nhappening today" });
    expect(readWidgetFile("# nope")).toBeUndefined();
  });
  it("plain titles", () => {
    expect(plainTitle("Read [[Billig 1991|Billig]] **now** and [the doc](http://x)")).toBe("Read Billig now and the doc");
  });
  it("runs a widget's query", () => {
    const lines = ["- [ ] Judge entries 2026-11-25 10:00 p1", "- [ ] Old thing 2026-11-20", "- [x] Done one 2026-11-25 ✓2026-11-25", "- [ ] Next week 2026-12-02"];
    const model = buildModel(
      [{ path: "Work.md", basename: "Work", tags: [], headings: [], tasks: lines.map((l, i) => ({ line: i, parentLine: -1, parsed: parseTaskLine(l)! })) }],
      { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined },
    );
    const r = runWidget({ id: "w-1", title: "Today", query: "not done\nhappening on or before today" }, model, "2026-11-25");
    expect(r.error).toBeUndefined();
    const rows = r.groups.flatMap((g) => g.rows);
    expect(rows.map((x) => x.title).sort()).toEqual(["Judge entries", "Old thing"]);
    expect(rows.find((x) => x.title === "Old thing")!.overdue).toBe(true);
    expect(rows.find((x) => x.title === "Judge entries")).toMatchObject({ time: "10:00", priority: 1, path: "Work.md", line: 0 });
    expect(runWidget({ id: "w-2", title: "", query: "this is not a filter" }, model, "2026-11-25").error).toBeTruthy();
  });
});
