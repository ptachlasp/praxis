import { afterEach, describe, expect, it } from "vitest";
import { buildModel } from "../src/model/build";
import { toTasksQueryLine } from "../src/migrate/toTasks";
import { parseRemindWords, setRemindClock } from "../src/nl/remindWords";
import { convertOnLeave, parseQuickAdd, SPAN_NO_TIME, suggestTyping } from "../src/nl/suggest";
import { completeQuery } from "../src/query/complete";
import { parseDateExpression } from "../src/query/dates";
import { parseQuery, runQuery } from "../src/query/query";
import { formatTaskLine } from "../src/task/format";
import { setLocale } from "../src/task/datetime";
import { parseTaskLine } from "../src/task/parse";

const T = "2026-11-06"; // a Friday
const leave = (p: string) => {
  const line = `- [ ] ${p}`;
  const s = convertOnLeave(line, T);
  return s ? (line.slice(0, s.from) + s.insert + line.slice(s.to)).slice(6) : p;
};
const quick = (p: string) => formatTaskLine(parseQuickAdd(p, T)!).slice(6);

afterEach(() => {
  setLocale({ weekStart: 1 });
  setRemindClock();
});

describe("words that change a date (0.8.20)", () => {
  const kept = [
    "Notes from last fri", "Finish before fri", "Call after 3 nov", "Leave after 2pm", "Unread since mon", "Report every last friday",
    "Yoga every monday except 16 nov", "Notes from last fri 2pm", "Work mon to fri 9-5", "Fair 7-9 nov 2pm", "Fair between 7 and 9 nov at 2pm", "Away this week at 3pm",
  ];
  it.each(kept)("leaves %s as typed, in notes and Quick add", (p) => {
    expect(leave(p)).toBe(p);
    expect(quick(p)).toBe(p);
  });
  it("still converts with Tab", () => {
    const l = "- [ ] Finish before fri";
    expect(suggestTyping(l, l.length, T)?.insert).toBe("2026-11-06");
  });
  it("says a span can't have a time", () => {
    const l = "- [ ] Work mon to fri 9-5";
    expect(suggestTyping(l, l.length, T)).toMatchObject({ kind: "notice", label: SPAN_NO_TIME });
  });
  it.each([
    ["Task fri 9-5", "Task 2026-11-06 09:00-17:00"], ["Task mon to fri", "Task 2026-11-09..2026-11-13"], ["Task today 9 to 5pm", "Task 2026-11-06 09:00-17:00"],
    ["Task 3 dec 2pm to 4pm", "Task 2026-12-03 14:00-16:00"], ["Task every day at 3 from mon to fri", "Task 2026-11-09 15:00 every day until 2026-11-13"],
    ["Last call fri", "Last call 2026-11-06"], ["Task fri remind me 2 days before", "Task 2026-11-06 remind 2d before"], ["Task before tea by fri", "Task before tea {2026-11-06}"],
  ])("still reads %s", (p, want) => {
    expect(leave(p)).toBe(want);
    expect(quick(p)).toBe(want);
  });
});

describe("tonight (0.8.20)", () => {
  it("reminds at 18:00, or in an hour once that has come", () => {
    setRemindClock(() => new Date(2026, 10, 6, 12, 34));
    expect(parseRemindWords("remind me tonight", T)).toEqual([{ kind: "fixed", date: T, time: "18:00" }]);
    setRemindClock(() => new Date(2026, 10, 6, 19, 5));
    expect(parseRemindWords("remind me tonight", T)).toEqual([{ kind: "fixed", date: T, time: "20:05" }]);
  });
  it("reads hours as the evening", () => {
    expect(quick("Dinner tonight at 8")).toBe("Dinner 2026-11-06 20:00");
    expect(quick("Dinner tonight 8-10")).toBe("Dinner 2026-11-06 20:00-22:00");
    expect(quick("Dinner tonight 7pm")).toBe("Dinner 2026-11-06 19:00");
    expect(parseRemindWords("remind me tonight at 9", T)).toEqual([{ kind: "fixed", date: T, time: "21:00" }]);
  });
});

describe("dates in queries (0.8.20)", () => {
  const d = (s: string, today = T) => {
    const r = parseDateExpression(s, today);
    return r && (r.start === r.end ? r.start : `${r.start}..${r.end}`);
  };
  it("follows the day the week starts on", () => {
    for (const weekStart of [0, 6, 1] as const) {
      setLocale({ weekStart });
      expect(d("this friday")).toBe("2026-11-06");
      expect(d("2026-W46")).toBe("2026-11-09..2026-11-15");
    }
    setLocale({ weekStart: 0 });
    expect(d("next monday")).toBe("2026-11-09");
    expect(d("this sunday")).toBe("2026-11-01");
  });
  it.each([
    ["3 nov", "2026-11-03"], ["nov 3", "2026-11-03"], ["3/11", "2026-11-03"], ["the 15th", "2026-11-15"], ["the 1st", "2026-11-01"], ["5 jan", "2027-01-05"],
    ["1 sept", "2026-09-01"], ["3 nov 2027", "2027-11-03"], ["tues", "2026-11-10"], ["last thurs", "2026-10-29"], ["tonight", T], ["this weekend", "2026-11-07..2026-11-08"],
    ["next weekend", "2026-11-14..2026-11-15"], ["day after tomorrow", "2026-11-08"], ["the next 7 days", "2026-11-06..2026-11-12"], ["3-7 nov", "2026-11-03..2026-11-07"],
    ["6 nov", T], ["next week", "2026-11-09..2026-11-15"], ["this week", "2026-11-02..2026-11-08"], ["next month", "2026-12-01..2026-12-31"],
  ])("%s", (s, want) => expect(d(s)).toBe(want));
  it("looks over the new year", () => {
    expect(d("28 dec", "2027-01-05")).toBe("2026-12-28");
    expect(d("the 28th", "2027-01-02")).toBe("2026-12-28");
  });
  it.each(["2pm", "fri 2pm", "until fri", "for a week", "soonish", "date today"])("doesn't read %s", (s) => expect(d(s)).toBeUndefined());
});

describe("query lines (0.8.20)", () => {
  const lines = ["- [ ] Late 2026-11-04", "- [ ] Due {2026-11-05}", "- [x] Finished 2026-11-04", "- [ ] Span 2026-11-02..2026-11-06", "- [ ] Today 2026-11-06", "- [ ] Seq 2026-11-03", "\t1. [ ] One", "\t2. [ ] Two 2026-11-04"];
  const model = buildModel(
    [{ path: "A.md", basename: "A", frontmatter: undefined, tags: [], headings: [], tasks: lines.map((l, i) => ({ line: i, parentLine: l.startsWith("\t") ? 5 : -1, parsed: parseTaskLine(l)! })) }],
    { resolveLink: () => undefined, planHeading: "Plan", excludeTag: "" },
  );
  const ctx = { today: T, model };
  const run = (s: string) => {
    const q = parseQuery(s, ctx);
    return { titles: runQuery(q, model.tasks, ctx).groups.flatMap((g) => g.tasks.map((t) => t.title)).sort(), errors: q.errors };
  };
  it("overdue is what the Overdue list shows", () => {
    const list = run("not done\nhide waiting\n(scheduled before today) OR (due before today)").titles;
    expect(run("overdue")).toEqual({ titles: list, errors: [] });
    expect(list).toEqual(["Due", "Late", "One", "Seq"]);
    expect(run("not overdue").titles).toEqual(["Finished", "Span", "Today", "Two"]);
    expect(toTasksQueryLine("overdue").after).toBe("# Praxis only: overdue");
  });
  it("is not step, is not sequence", () => {
    expect(run("is not step")).toEqual({ titles: ["Due", "Finished", "Late", "Seq", "Span", "Today"], errors: [] });
    expect(run("is not sequence")).toEqual({ titles: ["Due", "Finished", "Late", "One", "Span", "Today", "Two"], errors: [] });
  });
  it("says which mistakes empty the result", () => {
    expect(run("due soonish").errors[0].filter).toBe(true);
    expect(run("sort by luck").errors[0].filter).toBeUndefined();
  });
  it("accepts Tasks' own hide fields without suggesting them", () => {
    expect(run("hide tree\nhide urgency\nhide postpone button").errors).toEqual([]);
    const labels = completeQuery("hide ", model, 40).map((c) => c.label);
    expect(labels).toContain("hide postpone button");
    expect(labels).toContain("hide waiting");
    expect(labels).not.toContain("hide tree");
    expect(labels).toHaveLength(15);
  });
  it("suggests the filters it left out", () => {
    expect(completeQuery("status is ", model, 40).map((c) => c.label)).toContain("status is waiting");
    expect(completeQuery("is ", model, 40).map((c) => c.label)).toEqual(expect.arrayContaining(["is held up", "is not step"]));
    expect(completeQuery("over", model).map((c) => c.label)).toEqual(["overdue"]);
  });
});
