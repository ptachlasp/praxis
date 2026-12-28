import { describe, expect, it } from "vitest";
import { applyQuickFields } from "../src/nl/quickFields";
import { fieldHint } from "../src/nl/fieldSuggest";
import { convertOnLeave, parseQuickAdd, quickAddSteps, quickAddTask, suggestAt } from "../src/nl/suggest";
import { buildModel } from "../src/model/build";
import { parseQuery, runQuery } from "../src/query/query";
import { nextOccurrence } from "../src/task/recurrence";
import { formatTaskLine } from "../src/task/format";
import { note } from "./helpers/notes";

const FRI = "2026-11-06";
const MON = "2026-11-09";
const TUE = "2026-11-10";
const leave = (line: string, today = FRI, links = false) => {
  const s = convertOnLeave(line, today, links);
  return s ? line.slice(0, s.from) + s.insert + line.slice(s.to) : line;
};
const quick = (p: string, today = FRI) => formatTaskLine(parseQuickAdd(p, today)!).slice(6);

describe("a repeat on named days starts by itself (0.8.21)", () => {
  it.each([
    ["Gym every monday", FRI, "Gym 2026-11-09 every monday"],
    ["Gym every monday", TUE, "Gym 2026-11-16 every monday"],
    // On a Monday, today counts, as it does for "every monday at 9".
    ["Gym every monday", MON, "Gym 2026-11-09 every monday"],
    ["Gym mondays", FRI, "Gym 2026-11-09 every monday"],
    ["Gym every mon and thu", TUE, "Gym 2026-11-12 every monday every thursday"],
    ["Gym every weekend", FRI, "Gym 2026-11-07 every saturday every sunday"],
    // The nearest one; the gap comes after it.
    ["Gym every other monday", FRI, "Gym 2026-11-09 every other monday"],
    ["Gym every other monday at 9", FRI, "Gym 2026-11-09 09:00 every other monday"],
  ])("%s on %s", (typed, today, want) => {
    expect(leave(`- [ ] ${typed}`, today)).toBe(`- [ ] ${want}`);
    expect(quick(typed, today)).toBe(want);
  });

  it("goes on for ever", () => {
    const t = parseQuickAdd("Gym every monday", FRI)!;
    expect(t.until).toBeUndefined();
    expect(nextOccurrence(t.repeat!, t.scheduled!.date)).toBe("2026-11-16");
  });

  it.each([
    ["Gym 2026-11-20 every monday", "Gym 2026-11-20 every monday"],
    ["Report {2026-11-20} every monday", "Report {2026-11-20} every monday"],
    ["Water plants every day", "Water plants every day"],
    ["Water plants every week", "Water plants every week"],
  ])("leaves the day alone: %s", (typed, want) => {
    expect(leave(`- [ ] ${typed}`)).toBe(`- [ ] ${want}`);
    expect(quick(typed)).toBe(want);
  });

  it("counts a day typed in plain words elsewhere on the line", () => {
    expect(suggestAt("- [ ] Gym mon +Train every monday", 33, FRI)?.insert).toBe("every monday");
    expect(suggestAt("- [ ] Gym {fri} every monday", 28, FRI)?.insert).toBe("every monday");
  });

  it("isn't for steps or finished tasks", () => {
    const step = "    2. [ ] Post it every monday";
    expect(suggestAt(step, step.length, FRI)?.insert).toBe("every monday");
    const done = "- [x] Gym every monday";
    expect(suggestAt(done, done.length, FRI)?.insert).toBe("every monday");
  });

  it("writes the day as a link where the vault does", () => {
    expect(leave("- [ ] Gym every monday", FRI, true)).toBe("- [ ] Gym [[2026-11-09]] every monday");
  });

  it("before an existing +Project", () => {
    expect(leave("- [ ] Gym every monday +Home")).toBe("- [ ] Gym 2026-11-09 every monday +Home");
  });

  it("isn't read as a date after 'before'", () => {
    expect(leave("- [ ] Tidy up before every monday")).toBe("- [ ] Tidy up before every monday");
  });

  it("a deadline given with it is what it counts from", () => {
    expect(quick("Report every monday by fri")).toBe("Report {2026-11-06} every monday");
    expect(leave("- [ ] Report every monday by fri")).not.toMatch(/2026-11-09/);
  });

  it("a calendar slot keeps its own day", () => {
    expect(quickAddTask("Gym every monday", FRI, false, { date: "2026-11-11" })!.scheduled!.date).toBe("2026-11-11");
  });

  it("in Quick add's boxes", () => {
    const line = parseQuickAdd("Gym", FRI)!;
    expect(applyQuickFields(line, { repeat: "every monday" }, FRI).task.scheduled?.date).toBe(MON);
    expect(applyQuickFields(line, { repeat: "every monday", when: "" }, FRI).task.scheduled).toBeUndefined();
    expect(applyQuickFields(line, { repeat: "every monday", when: "fri" }, FRI).task.scheduled?.date).toBe(FRI);
    expect(applyQuickFields(line, { repeat: "every monday", deadline: "fri" }, FRI).task.scheduled).toBeUndefined();
    // × on When keeps it without a day.
    expect(parseQuickAdd("Gym every monday", FRI, false, undefined, { skip: new Set(["when"]) })?.scheduled).toBeUndefined();
  });

  it("the hint leaves the day out when it's held in a field", () => {
    expect(fieldHint("Gym every monday", 16, FRI)?.insert).toBe("2026-11-09 every monday");
    expect(fieldHint("Gym every monday", 16, FRI, false, undefined, true)).toMatchObject({ kind: "repeat", insert: "every monday" });
  });

  it("steps typed in Quick add take their days from the one before", () => {
    const s = quickAddSteps("Release: check it then post it every monday", FRI, false)!;
    expect(s.steps.every((x) => !x.scheduled)).toBe(true);
  });
});

describe("'in 2 weeks' in queries (0.8.21)", () => {
  const model = buildModel(
    [note("A.md", ["- [ ] One week {2026-11-17}", "- [ ] Two weeks {2026-11-24}", "- [ ] Day after {2026-11-25}", "- [ ] Later {2027-02-01}", "- [ ] Start 2026-11-24"].join("\n"))],
    { planHeading: "Plan", excludeTag: "no-task", resolveLink: () => undefined },
  );
  const ctx = { today: TUE, model };
  const find = (q: string) => {
    const query = parseQuery(q, ctx);
    expect(query.errors ?? []).toEqual([]);
    return runQuery(query, model.tasks, ctx).groups.flatMap((g) => g.tasks.map((t) => t.title)).sort();
  };
  it.each([
    ["due in 2 weeks", ["Two weeks"]],
    ["due in two weeks", ["Two weeks"]],
    ["due in a week", ["One week"]],
    ["due before in 2 weeks", ["One week"]],
    ["happens in 14 days", ["Start", "Two weeks"]],
    // Any time in a period, as before.
    ["due in 2027", ["Later"]],
    ["due in the next 2 weeks", ["One week", "Two weeks"]],
  ])("%s", (q, want) => expect(find(q)).toEqual(want));
  it("means the same on a task", () => {
    expect(quick("Report due in 2 weeks", TUE)).toBe("Report {2026-11-24}");
  });
});
