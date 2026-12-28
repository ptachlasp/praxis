import { describe, expect, it } from "vitest";
import { buildModel } from "../src/model/build";
import { isHeldUp, parentPatchFor } from "../src/model/sequence";
import { formatGap } from "../src/task/format";
import { parseTaskLine } from "../src/task/parse";
import { updateTaskLine } from "../src/task/update";
import { linkResolver, note } from "./helpers/notes";
import { applyStepEdits, stepBlocks } from "../src/task/steps";
import { gapPhrase, quickAddSteps, suggestAt } from "../src/nl/suggest";
import { systemLocale } from "../src/task/datetime";
import { toTasksNote } from "../src/migrate/toTasks";
import { guideTrigger } from "../src/nl/guide";
import { agendaDay } from "../src/calendar/agenda";

const build = (text: string) => {
  const notes = [note("Daily/2026-12-01.md", text)];
  const model = buildModel(notes, { planHeading: "Plan", excludeTag: "", resolveLink: linkResolver(notes.map((n) => n.path)) });
  const t = (title: string) => model.tasks.find((x) => x.title === title)!;
  return { model, t };
};

describe("0.8.11 sequences: gaps on the line", () => {
  it("reads a gap only on a numbered line with a title", () => {
    expect(parseTaskLine("1. [ ] Revise 1w after")!.after).toEqual({ minutes: 10080 });
    expect(parseTaskLine("2. [ ] Chase 2d after at 9:00 +Shop")!.after).toEqual({ minutes: 2880, at: "09:00" });
    expect(parseTaskLine("3) [ ] Call 90m after")!.after).toEqual({ minutes: 90 });
    const bullet = parseTaskLine("- [ ] Revise 1w after")!;
    expect(bullet.after).toBeUndefined();
    expect(bullet.title).toBe("Revise 1w after");
    expect(parseTaskLine("1. [ ] 1w after")!.after).toBeUndefined();
  });

  it("writes and removes a gap in its place", () => {
    expect(formatGap({ minutes: 2880, at: "09:00" })).toBe("2d after at 09:00");
    expect(formatGap({ minutes: 20160 })).toBe("2w after");
    expect(formatGap({ minutes: 90 })).toBe("90m after");
    expect(updateTaskLine("1. [ ] Revise +P #x", { after: { minutes: 10080 } })).toBe("1. [ ] Revise +P 1w after #x");
    expect(updateTaskLine("1. [ ] Revise 1w after #x", { after: null })).toBe("1. [ ] Revise #x");
    expect(updateTaskLine("1. [ ] Revise 1w after", { after: { minutes: 1440 } })).toBe("1. [ ] Revise 1d after");
  });
});

describe("0.8.11 sequences: the model", () => {
  const spread = [
    "- [ ] Quiz night {2026-12-18}",
    "    1. [x] Draft questions 2026-12-01 ✓2026-12-02",
    "    2. [ ] Send to proofreader 2026-12-03",
    "    3. [ ] Revise after comments 1w after",
    "    4. [ ] Upload to the printers",
    "    - [ ] A plain subtask",
  ].join("\n");

  it("numbers the steps and finds the live one", () => {
    const { t } = build(spread);
    const parent = t("Quiz night");
    expect(parent.sequence!.stepIds.length).toBe(4);
    expect(parent.sequence!.done).toBe(1);
    expect(parent.sequence!.liveId).toBe(t("Send to proofreader").id);
    expect(t("Draft questions").step!.state).toBe("done");
    expect(t("Send to proofreader").step).toMatchObject({ index: 2, count: 4, state: "live" });
    expect(t("Revise after comments").step!.state).toBe("waiting");
    expect(t("A plain subtask").step).toBeUndefined();
  });

  it("works out expected dates from the step before and its gap", () => {
    const { t } = build(spread);
    expect(t("Revise after comments").step!.expected).toBe("2026-12-10");
    expect(t("Revise after comments").scheduled).toBeUndefined();
    expect(t("Upload to the printers").step!.expected).toBe("2026-12-10");
  });

  it("counts a gap from the day the step before was ticked", () => {
    const { t } = build(spread.replace("2. [ ] Send to proofreader 2026-12-03", "2. [x] Send to proofreader 2026-12-03 ✓2026-12-05"));
    const revise = t("Revise after comments");
    expect(revise.step!.state).toBe("live");
    expect(revise.step!.derived).toBe(true);
    expect(revise.scheduled).toEqual({ date: "2026-12-12" });
  });

  it("puts steps done together on the parent's day, one at a time", () => {
    const { t } = build(["- [ ] Release feedback 2026-12-04", "    1. [x] Check document X ✓2026-12-04", "    2. [ ] Post on the forum", "    3. [ ] Notify visitors"].join("\n"));
    expect(t("Post on the forum").scheduled).toEqual({ date: "2026-12-04" });
    expect(t("Post on the forum").step!.state).toBe("live");
    expect(t("Notify visitors").scheduled).toBeUndefined();
    expect(t("Notify visitors").step!.expected).toBe("2026-12-04");
  });

  it("keeps a gap's time on the live step", () => {
    const { t } = build(["- [ ] Parent", "    1. [x] One 2026-12-01 ✓2026-12-01", "    2. [ ] Two 2d after at 09:00"].join("\n"));
    expect(t("Two").scheduled).toEqual({ date: "2026-12-03", start: "09:00" });
  });

  it("needs a parent: loose numbered tasks stay ordinary", () => {
    const { t } = build(["1. [ ] Alone 2026-12-01", "2. [ ] Also alone 1w after"].join("\n"));
    expect(t("Alone").step).toBeUndefined();
    expect(t("Also alone").step).toBeUndefined();
  });

  it("calls a dated step held up when an earlier step is open, not overdue", () => {
    const { t } = build(["- [ ] Permit form", "    1. [ ] Get signature 2026-11-27", "    2. [ ] Submit permit form 2026-11-30"].join("\n"));
    const submit = t("Submit permit form");
    expect(isHeldUp(submit, "2026-12-03")).toBe(true);
    expect(isHeldUp(submit, "2026-11-29")).toBe(false);
    expect(isHeldUp(t("Get signature"), "2026-12-03")).toBe(false);
  });

  it("ticks the parent with the last step and reopens it with any step", () => {
    const { model, t } = build(["- [ ] Parent", "    1. [x] One ✓2026-12-01", "    2. [ ] Two"].join("\n"));
    const done = parentPatchFor(t("Two"), "done", model.byId, "2026-12-02");
    expect(done!.parent.title).toBe("Parent");
    expect(done!.patch).toEqual({ status: "done", completion: { date: "2026-12-02", style: "check" } });
    expect(parentPatchFor(t("One"), "done", model.byId, "2026-12-02")).toBeUndefined();

    const closed = build(["- [x] Parent ✓2026-12-02", "    1. [x] One ✓2026-12-01", "    2. [x] Two ✓2026-12-02"].join("\n"));
    expect(parentPatchFor(closed.t("One"), "todo", closed.model.byId, "2026-12-03")!.patch).toEqual({ status: "todo", completion: null });
  });
});


describe("0.8.11 sequences: writing steps", () => {
  it("offers a gap on a numbered line and leaves bullets alone", () => {
    const line = "    2. [ ] Revise after comments a week after";
    const s = suggestAt(line, line.length, "2026-12-01")!;
    expect(s.kind).toBe("gap");
    expect(line.slice(0, s.from) + s.insert).toBe("    2. [ ] Revise after comments 1w after");
    expect(gapPhrase("Chase 2 days later at 9am")!.gap).toEqual({ minutes: 2880, at: "09:00" });
    const bullet = "- [ ] Revise a week after";
    expect(suggestAt(bullet, bullet.length, "2026-12-01")?.kind).not.toBe("gap");
  });

  it("reads Name: a then b then c in Quick add", () => {
    const q = quickAddSteps("Release feedback fri: check document X then post on the forum then notify visitors a day after", "2026-12-01", false)!;
    expect(q.parent.title).toBe("Release feedback");
    expect(q.parent.scheduled?.date).toBe("2026-12-04");
    expect(q.steps.map((s) => s.title)).toEqual(["check document X", "post on the forum", "notify visitors"]);
    expect(q.steps[2].after).toEqual({ minutes: 1440 });
    expect(quickAddSteps("Call mum then dad", "2026-12-01", false)).toBeUndefined();
    expect(quickAddSteps("Note: just one thing", "2026-12-01", false)).toBeUndefined();
  });

  it("rewrites, reorders, adds and removes steps, keeping what's under them", () => {
    const lines = [
      "- [ ] Quiz night",
      "    - [ ] A bullet subtask",
      "    1. [ ] Draft",
      "        note: first draft",
      "    2. [ ] Send 2026-12-03",
      "    3. [ ] Old step",
      "- [ ] Next task",
    ];
    expect(stepBlocks(lines, 0).map((b) => [b.start, b.count])).toEqual([[2, 2], [4, 1], [5, 1]]);
    const out = applyStepEdits(lines, 0, [
      { from: 1, title: "Send", scheduled: null },
      { from: 0, title: "Draft questions", after: { minutes: 10080 } },
      { title: "Upload" },
    ]);
    expect(out).toEqual([
      "- [ ] Quiz night",
      "    - [ ] A bullet subtask",
      "    1. [ ] Send",
      "    2. [ ] Draft questions 1w after",
      "        note: first draft",
      "    3. [ ] Upload",
      "- [ ] Next task",
    ]);
  });

  it("adds the first steps under a task with none", () => {
    expect(applyStepEdits(["- [ ] Release feedback 2026-12-04", "- [ ] Other"], 0, [{ title: "Check" }, { title: "Post" }])).toEqual([
      "- [ ] Release feedback 2026-12-04",
      "    1. [ ] Check",
      "    2. [ ] Post",
      "- [ ] Other",
    ]);
  });
});


describe("0.8.11 minor items", () => {
  it("opens the fill-in strip before trailing metadata, not mid-title", () => {
    const text = "Team meeting every week +Survey #admin";
    const at = text.indexOf(" +Survey");
    expect(guideTrigger(text, at)?.kind).toBe("repeat");
    const mid = "Plan every week with Sam";
    expect(guideTrigger(mid, mid.indexOf(" with"))).toBeUndefined();
  });

  it("works out the region from a language tag", () => {
    expect(systemLocale("en-GB")).toEqual({ weekStart: 1, clock12: false, monthFirst: false });
    expect(systemLocale("en-US")).toEqual({ weekStart: 0, clock12: true, monthFirst: true });
    expect(systemLocale("ar-EG").weekStart).toBe(6);
    expect(systemLocale("not a tag").weekStart).toBe(1);
  });

  it("turns praxis query blocks back into tasks blocks", () => {
    const note = ["```praxis", "not done", "happening today", "group by project", "is held up", "sort by priority", "```", "- [ ] Task 2026-12-01"].join("\n");
    const r = toTasksNote(note);
    expect(r.text.split("\n")).toEqual([
      "```tasks",
      "not done",
      "happens today",
      "# Praxis only: group by project",
      "# Praxis only: is held up",
      "sort by priority",
      "```",
      "- [ ] Task ⏳ 2026-12-01",
    ]);
  });
});

describe("0.8.11 patch: steps keep their order in the agenda", () => {
  const ev = (task: any, kind: "allday" | "timed" = "allday", start?: number) =>
    ({ key: task.id, task, kind, date: "2026-12-01", endDate: "2026-12-01", start, ghost: false }) as any;
  const day = (text: string) => build(text);
  const titles = (events: any[], q: any = { sorters: [], groupers: [] }) => agendaDay(events, q)[0].events.map((e: any) => e.task.title);

  it("lists same-day steps by number, whatever the input order, with other items between them", () => {
    const { t } = day([
      "- [ ] Seq notify 2026-12-01",
      "    1. [ ] Seq zz check doc 2026-12-01",
      "    2. [ ] Seq aa post 2026-12-01",
      "    3. [ ] Seq mm tell 2026-12-01",
      "- [ ] Seq bb other 2026-12-01",
    ].join("\n"));
    const all = ["Seq notify", "Seq zz check doc", "Seq aa post", "Seq mm tell", "Seq bb other"].map((n) => ev(t(n)));
    // Every starting order gives the steps in step order.
    const perms = (xs: any[]): any[][] => (xs.length < 2 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])));
    for (const order of perms(all)) {
      const got = titles(order).filter((x: string) => /zz|aa|mm/.test(x));
      expect(got).toEqual(["Seq zz check doc", "Seq aa post", "Seq mm tell"]);
    }
  });

  it("leaves two timed steps to the clock", () => {
    const { t } = day([
      "- [ ] Forum post 2026-12-01",
      "    1. [ ] Check document",
      "    2. [ ] Announce on the forum",
    ].join("\n"));
    expect(titles([ev(t("Check document"), "timed", 840), ev(t("Announce on the forum"), "timed", 540)])).toEqual(["Announce on the forum", "Check document"]);
  });
});

describe("0.8.11 patch: held up means waiting on an earlier day", () => {
  it("a step next in line on the same day is only waiting", () => {
    const { t } = build(["- [ ] Forum post", "    1. [ ] Check document 2026-12-01", "    2. [ ] Post on the forum 2026-12-01", "    3. [ ] Tell visitors 2026-12-02"].join("\n"));
    expect(isHeldUp(t("Post on the forum"), "2026-12-01")).toBe(false);
    expect(isHeldUp(t("Post on the forum"), "2026-12-05")).toBe(false);
    // Step 3's day is later than the open step's: held up once its day comes.
    expect(isHeldUp(t("Tell visitors"), "2026-12-01")).toBe(false);
    expect(isHeldUp(t("Tell visitors"), "2026-12-02")).toBe(true);
  });

  it("an undated open step still holds up a dated step whose day has come", () => {
    const { t } = build(["- [ ] Permit form", "    1. [ ] Get signature", "    2. [ ] Submit permit form 2026-11-30"].join("\n"));
    expect(isHeldUp(t("Submit permit form"), "2026-12-01")).toBe(true);
  });
});

describe("0.8.11 patch: the held-up list in the agenda follows the same rule", () => {
  it("leaves same-day steps out", async () => {
    const { heldUpTasks } = await import("../src/calendar/agenda");
    const { model } = build(["- [ ] Forum post", "    1. [ ] Check document 2026-12-01", "    2. [ ] Post on the forum 2026-12-01", "    3. [ ] Tell visitors 2026-12-02"].join("\n"));
    expect(heldUpTasks(model.tasks, "2026-12-02").map((x) => x.title)).toEqual(["Tell visitors"]);
  });
});
