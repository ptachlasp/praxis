// 0.7.11: suggestions in Quick add and the edit window.
// Today is Friday 13 November 2026.
import { describe, expect, it } from "vitest";
import { buildModel } from "../src/model/build";
import { acceptFieldHint, acceptProject, fieldHint, matchProjects, plusQuery, removePhrase } from "../src/nl/fieldSuggest";
import { convertOnLeave, parseQuickAdd, suggestAt } from "../src/nl/suggest";
import { parseTaskLine } from "../src/task/parse";
import { parseRepeatWords, parseWhen, parseWhenRepeat } from "../src/nl/when";
import { note } from "./helpers/notes";

const T = "2026-11-13";

const PHRASES = [
  "fri",
  "tomorrow",
  "next monday",
  "from tomorrow to next monday",
  "tomorrow at 9am",
  "at 2-3pm",
  "monday 10am for an hour",
  "for a week",
  "every day",
  "every monday at 9am",
  "every day until fri at 3",
  "every week for 4 weeks",
  "daily",
  "{fri}",
  "{15 dec 5pm}",
];

/** Types "Email the team <phrase>" into a box and accepts the hint, if there is one. */
function typed(phrase: string) {
  const text = `Email the team ${phrase}`;
  const hint = fieldHint(text, text.length, T);
  return { text, hint, after: hint && hint.kind !== "notice" ? acceptFieldHint(text, text.length, hint).text : text };
}

describe("0.7.11: the date hint in a text box", () => {
  it("offers what a note offers, at the same place", () => {
    for (const p of PHRASES) {
      const { text, hint } = typed(p);
      const line = `- [ ] ${text}`;
      const inNote = suggestAt(line, line.length, T);
      expect(hint, p).toBeDefined();
      expect(hint!.insert, p).toBe(inNote!.insert);
      expect(hint!.label, p).toBe(inNote!.label);
      expect(text.slice(hint!.from, hint!.to), p).toBe(line.slice(inNote!.from, inNote!.to));
    }
  });

  it("Quick add reads the accepted text the same as the typed text", () => {
    for (const p of PHRASES) {
      const { text, after, hint } = typed(p);
      if (!hint!.label.startsWith("✓")) expect(after, p).not.toBe(text);
      const a = parseQuickAdd(text, T)!;
      const b = parseQuickAdd(after, T)!;
      expect(b.title, p).toBe("Email the team");
      expect({ ...b, title: "" }, p).toEqual({ ...a, title: "" });
    }
  });

  it("the edit window's fields read what the title's hint gives them", () => {
    for (const p of PHRASES) {
      const { hint } = typed(p);
      if (hint!.kind === "deadline") expect(parseWhen(hint!.insert.replace(/^\{|\}$/g, ""), T, true), p).toBeTruthy();
      else if (hint!.kind === "repeat") expect(parseRepeatWords(hint!.insert), p).toBe(hint!.insert);
      else expect(parseWhenRepeat(hint!.insert, T, true)?.when ?? parseWhen(hint!.insert, T, true), p).toBeTruthy();
    }
  });

  it("text already in Praxis's form gets a ✓", () => {
    const h = fieldHint("Email the team every day", 24, T)!;
    expect(h.label.startsWith("✓")).toBe(true);
  });

  it("nothing inside the title, nothing on several lines", () => {
    expect(fieldHint("Email fri the team", 9, T)).toBeUndefined();
    expect(fieldHint("Email\nfri", 9, T)).toBeUndefined();
  });

  it("a space typed after the phrase stays after it", () => {
    const text = "Email fri ";
    const h = fieldHint(text, text.length, T)!;
    const out = acceptFieldHint(text, text.length, h);
    expect(out.text).toBe("Email 2026-11-13 ");
    expect(out.cursor).toBe(out.text.length);
  });

  it("taking a phrase out of the title joins what's either side", () => {
    expect(removePhrase("Email fri now", { kind: "when", from: 6, to: 9, insert: "", label: "" }).text).toBe("Email now");
    expect(removePhrase("Email the team tomorrow", { kind: "when", from: 15, to: 23, insert: "", label: "" }).text).toBe("Email the team");
  });
});

describe("0.7.11: the + list", () => {
  const notes = [
    note("Projects/Survey.md", "---\ntags: project\nshort: Survey\ntitle: Street survey\n---\n"),
    note("Projects/Cookbook.md", "---\ntags: project\nshort: [Book, Belong]\ntitle: Book club cookbook\n---\n"),
    note("Projects/Kitchen.md", "---\ntags: project\nshort: Kitchen\ntitle: Kitchen renovation\n---\n"),
  ];
  const model = buildModel(notes, { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined });
  const projects = () => model.projects.values();

  it("finds the + being typed", () => {
    expect(plusQuery("Email +Su", 9)).toEqual({ start: 6, query: "Su" });
    expect(plusQuery("+", 1)).toEqual({ start: 0, query: "" });
    expect(plusQuery("a+b", 3)).toBeUndefined();
  });

  it("matches the short or the full name, shorts first", () => {
    expect(matchProjects(projects(), "su").map((p) => p.short)).toEqual(["Survey"]);
    expect(matchProjects(projects(), "street").map((p) => p.short)).toEqual(["Survey"]);
    expect(matchProjects(projects(), "cookbook").map((p) => p.short)).toEqual(["Book"]);
    expect(matchProjects(projects(), "reno").map((p) => p.short)).toEqual(["Kitchen"]);
    expect(matchProjects(projects(), "").length).toBe(3);
  });

  it("picking puts +Short and one space", () => {
    expect(acceptProject("Email +Su", 6, 9, "Survey")).toEqual({ text: "Email +Survey ", cursor: 14 });
    expect(acceptProject("Email +Su fri", 6, 9, "Survey")).toEqual({ text: "Email +Survey fri", cursor: 14 });
  });
});

describe("0.7.11: by deadlines", () => {
  const D = "2026-11-06"; // Friday, as in Date words.md
  const lineAfter = (line: string) => {
    const s = suggestAt(line, line.length, D);
    return s && s.kind !== "notice" ? line.slice(0, s.from) + s.insert + line.slice(s.to) : line;
  };
  const left = (line: string) => {
    const s = convertOnLeave(line, D);
    return s ? line.slice(0, s.from) + s.insert + line.slice(s.to) : line;
  };
  const CASES: [string, string, string?][] = [
    // phrase, deadline, scheduled
    ["by fri", "2026-11-06"],
    ["by tue", "2026-11-10"],
    ["by 15 dec", "2026-12-15"],
    ["by 15 dec 5pm", "2026-12-15 17:00"],
    ["by tomorrow 5pm", "2026-11-07 17:00"],
    ["by 5pm", "2026-11-06 17:00"],
    ["by next week", "2026-11-09"],
    ["today by tue", "2026-11-10", "2026-11-06"],
    ["tomorrow 9am by tue", "2026-11-10", "2026-11-07 09:00"],
  ];
  const show = (t: { deadline?: { date: string; time?: string }; scheduled?: { date: string; start?: string } } | undefined) =>
    [t?.deadline ? t.deadline.date + (t.deadline.time ? ` ${t.deadline.time}` : "") : "-", t?.scheduled ? t.scheduled.date + (t.scheduled.start ? ` ${t.scheduled.start}` : "") : "-"];

  it("a deadline in the hint, on leaving the line, in Quick add and in a text box", () => {
    for (const [phrase, deadline, scheduled = "-"] of CASES) {
      const want = [deadline, scheduled];
      const viaHint = parseTaskLine(lineAfter(`- [ ] Email the team ${phrase}`))!;
      expect(viaHint.title, `hint title: ${phrase}`).toBe("Email the team");
      expect(show(viaHint), `hint: ${phrase}`).toEqual(want);
      const viaLeave = parseTaskLine(left(`- [ ] Email the team ${phrase}`))!;
      expect(viaLeave.title, `leave title: ${phrase}`).toBe("Email the team");
      expect(show(viaLeave), `leave: ${phrase}`).toEqual(want);
      const q = parseQuickAdd(`Email the team ${phrase}`, D)!;
      expect(q.title, `quick add title: ${phrase}`).toBe("Email the team");
      expect(show(q), `quick add: ${phrase}`).toEqual(want);
      const text = `Email the team ${phrase}`;
      const h = fieldHint(text, text.length, D)!;
      expect(show(parseTaskLine(`- [ ] ${acceptFieldHint(text, text.length, h).text}`)!), `text box: ${phrase}`).toEqual(want);
    }
  });

  it("the hint says both parts", () => {
    const l = "- [ ] Email the team today by tue";
    expect(suggestAt(l, l.length, D)!.label).toBe("Today · due Tue 10 Nov");
  });

  it('"by" without a date stays in the title', () => {
    for (const t of ["reviewed by Sam", "travel by train", "read chapters by 2", "stand by me"]) {
      const l = `- [ ] ${t}`;
      expect(left(l), t).toBe(l);
      expect(parseQuickAdd(t, D)!.title, t).toBe(t);
      const s = suggestAt(l, l.length, D);
      expect(s === undefined || s.kind !== "deadline", t).toBe(true);
    }
  });

  it("an everyday word after by is rewritten on leaving since 0.8.12, alone it isn't", () => {
    expect(left("- [ ] Go by sun")).toMatch(/^- \[ \] Go \{\d{4}-\d{2}-\d{2}\}$/);
    expect(left("- [ ] Watch the sun")).toBe("- [ ] Watch the sun");
  });

  it("not when the line already has a deadline", () => {
    const l = "- [ ] Report {2026-11-20} by fri";
    const s = suggestAt(l, l.length, D);
    expect(s?.kind).not.toBe("deadline");
  });

  it("before +Short and tags", () => {
    expect(left("- [ ] Pay rent by tomorrow +Kitchen")).toBe("- [ ] Pay rent {2026-11-07} +Kitchen");
  });
});
