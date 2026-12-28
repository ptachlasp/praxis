import { describe, expect, it } from "vitest";
import { newSpan } from "../src/calendar/drag";
import { DayLike, fileTemplateFor, fillDailyTemplate, folderTemplateFor, hasTemplaterCode, templateNotePath } from "../src/model/dailyTemplate";
import { keepBothShorts, planShortRename, renameShortInLine, replaceShort, shortChange } from "../src/model/shortRename";
import { stampProperty, stampStyle, STAMP_STYLES } from "../src/model/stamps";
import { quickAddTask } from "../src/nl/suggest";

describe("0.7.13: dragging across days in the calendar", () => {
  it("makes a span in either direction, and a plain date for one day", () => {
    expect(newSpan("2026-11-03", "2026-11-05")).toEqual({ date: "2026-11-03", endDate: "2026-11-05" });
    expect(newSpan("2026-11-07", "2026-11-04")).toEqual({ date: "2026-11-04", endDate: "2026-11-07" });
    expect(newSpan("2026-11-04", "2026-11-04")).toEqual({ date: "2026-11-04" });
  });
  it("Quick add keeps the dragged span unless the text gives its own date", () => {
    const span = newSpan("2026-11-03", "2026-11-05");
    expect(quickAddTask("Sorting", "2026-11-01", false, span)?.scheduled).toMatchObject({ date: "2026-11-03", endDate: "2026-11-05" });
    expect(quickAddTask("Sorting 2026-11-20", "2026-11-01", false, span)?.scheduled).toMatchObject({ date: "2026-11-20" });
  });
});

/** A stand-in for moment, enough for the template tests. */
function day(iso: string, time = "09:05"): DayLike {
  const make = (d: Date): DayLike => ({
    format: (f: string) => {
      const p = (n: number) => String(n).padStart(2, "0");
      const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
      return f
        .replace("YYYY", String(d.getUTCFullYear()))
        .replace("MM", p(d.getUTCMonth() + 1))
        .replace("DD", p(d.getUTCDate()))
        .replace("dddd", names[d.getUTCDay()])
        .replace("HH", p(d.getUTCHours()))
        .replace("mm", p(d.getUTCMinutes()));
    },
    clone: () => make(new Date(d)),
    add: (n: number, unit: string) => {
      const x = new Date(d);
      if (unit === "days") x.setUTCDate(x.getUTCDate() + n);
      if (unit === "weeks") x.setUTCDate(x.getUTCDate() + 7 * n);
      if (unit === "months") x.setUTCMonth(x.getUTCMonth() + n);
      if (unit === "hours") x.setUTCHours(x.getUTCHours() + n);
      return make(x);
    },
  });
  return make(new Date(`${iso}T${time}:00Z`));
}

describe("0.7.13: daily note templates", () => {
  const f = { date: "YYYY-MM-DD", time: "HH:mm", daily: "YYYY-MM-DD" };
  const fill = (t: string) => fillDailyTemplate(t, day("2026-11-23"), day("2026-11-23", "14:30"), "2026-11-23", f);
  it("fills Obsidian's variables", () => {
    expect(fill("# {{title}}")).toBe("# 2026-11-23");
    expect(fill("{{date}} at {{time}}")).toBe("2026-11-23 at 14:30");
    expect(fill("{{date:dddd}} / {{ Date : DD-MM }}")).toBe("Monday / 23-11");
    expect(fill("{{yesterday}} {{tomorrow}}")).toBe("2026-11-22 2026-11-24");
    expect(fill("{{date+1d}} {{date-1w:YYYY-MM-DD}} {{date+1m:MM}} {{time+2h}}")).toBe("2026-11-24 2026-11-16 12 16:30");
  });
  it("uses the Templates plugin's own formats for a bare {{date}} and {{time}}", () => {
    expect(fillDailyTemplate("{{date}} {{time}} {{yesterday}}", day("2026-11-23"), day("2026-11-23", "14:30"), "t", { date: "DD-MM-YYYY", time: "HH.mm", daily: "YYYY-MM-DD" })).toBe("23-11-2026 14.30 2026-11-22");
  });
  it("leaves Templater code and unknown variables as written", () => {
    const t = 'Day: <% moment(tp.file.title, "YYYY-MM-DD").format("dddd") %> {{weather}}';
    expect(fill(t)).toBe(t);
    expect(hasTemplaterCode(t)).toBe(true);
    expect(hasTemplaterCode("<%* tR += 1 %>")).toBe(true);
    expect(hasTemplaterCode("# {{title}}\n5 < 6 and 50% > 3")).toBe(false);
  });
  it("finds Templater's folder template: the deepest folder wins, / covers the vault", () => {
    const list = [{ folder: "/", template: "T/Root.md" }, { folder: "Daily", template: "T/Daily.md" }, { folder: "Daily/2026", template: "T/Year.md" }, { folder: "Empty", template: "" }];
    expect(folderTemplateFor("Daily/2026/2026-11-23.md", list)).toBe("T/Year.md");
    expect(folderTemplateFor("Daily/2026-11-23.md", list)).toBe("T/Daily.md");
    expect(folderTemplateFor("Daily/2027/11/x.md", list)).toBe("T/Daily.md");
    expect(folderTemplateFor("Inbox.md", list)).toBe("T/Root.md");
    expect(folderTemplateFor("Other/x.md", [{ folder: "Daily", template: "T/Daily.md" }])).toBeUndefined();
    expect(folderTemplateFor("Daily/x.md", undefined)).toBeUndefined();
  });
  it("finds Templater's file-name template, ignoring broken patterns", () => {
    const list = [{ regex: "(", template: "T/Bad.md" }, { regex: "^Daily/\\d{4}-", template: "T/Daily.md" }, { regex: ".*", template: "T/Any.md" }];
    expect(fileTemplateFor("Daily/2026-11-23.md", list)).toBe("T/Daily.md");
    expect(fileTemplateFor("Inbox.md", list)).toBe("T/Any.md");
    expect(fileTemplateFor("Inbox.md", [])).toBeUndefined();
  });
  it("adds .md to a template path when it's missing", () => {
    expect(templateNotePath("Templates/Daily")).toBe("Templates/Daily.md");
    expect(templateNotePath("/Templates/Daily.md")).toBe("Templates/Daily.md");
  });
});

describe("0.7.13: stamp styles", () => {
  it("reads the stamp property; anything else is Standard", () => {
    expect(stampStyle(undefined)).toBe("standard");
    expect(stampStyle("Sticker")).toBe("sticker");
    expect(stampStyle(" tonal ")).toBe("tonal");
    expect(stampStyle("hexagon")).toBe("standard");
    expect(STAMP_STYLES.map((s) => s.id)).toEqual(["standard", "library", "sticker", "tag", "tonal"]);
  });
  it("writes nothing for Standard", () => {
    expect(stampProperty("standard")).toBeNull();
    expect(stampProperty("tag")).toBe("tag");
  });
});

describe("0.7.13: changing a project's short", () => {
  it("spots a plain rename only", () => {
    expect(shortChange(["Survey"], ["Poll"])).toEqual({ old: "Survey", now: "Poll" });
    expect(shortChange(["Survey", "SS"], ["Poll", "SS"])).toEqual({ old: "Survey", now: "Poll" });
    expect(shortChange(["Survey"], ["survey"])).toBeUndefined();
    expect(shortChange(["Survey"], ["Survey", "Poll"])).toBeUndefined();
    expect(shortChange(["Survey"], ["Poll", "Survey"])).toBeUndefined();
    expect(shortChange(["Survey", "SS"], ["SS"])).toBeUndefined();
    expect(shortChange(["Survey"], [])).toBeUndefined();
    expect(shortChange(undefined, ["Poll"])).toBeUndefined();
    expect(shortChange([], ["Poll"])).toBeUndefined();
  });
  it("rewrites +Old in task lines, wherever it sits", () => {
    expect(renameShortInLine("- [ ] Email the team +Survey 2026-11-03 p1", "Survey", "Poll")).toBe("- [ ] Email the team +Poll 2026-11-03 p1");
    expect(renameShortInLine("- [x] Pilot +survey ✓2026-11-01", "Survey", "Poll")).toBe("- [x] Pilot +Poll ✓2026-11-01");
    expect(renameShortInLine("\t- [ ] Draft +Survey +Kitchen {2026-11-07}", "Survey", "Poll")).toBe("\t- [ ] Draft +Poll +Kitchen {2026-11-07}");
  });
  it("leaves other lines and other shorts alone", () => {
    expect(renameShortInLine("- [ ] Email the team +Surveys", "Survey", "Poll")).toBeUndefined();
    expect(renameShortInLine("- [ ] Email the team +Survey-2", "Survey", "Poll")).toBeUndefined();
    expect(renameShortInLine("Notes on +Survey", "Survey", "Poll")).toBeUndefined();
    expect(renameShortInLine("- A list item +Survey", "Survey", "Poll")).toBeUndefined();
    expect(renameShortInLine("- [ ] No project here", "Survey", "Poll")).toBeUndefined();
  });
  it("plans the whole vault, keeping line endings and skipping what it's told to", () => {
    const texts = new Map([
      ["B.md", "# B\r\n- [ ] One +Survey\r\n- [ ] Two +Kitchen\r\n"],
      ["A.md", "- [ ] Three +Survey\n  - [ ] Four +Survey 2026-11-03\ntext +Survey\n"],
      ["C.md", "nothing"],
      ["Archive/Praxis migration 1/Migration log.md", "- [ ] Old +Survey"],
    ]);
    const plan = planShortRename(texts, "Survey", "Poll", (p) => p.includes("/Praxis migration "));
    expect(plan.map((c) => c.path)).toEqual(["A.md", "B.md"]);
    expect(plan[0].text).toBe("- [ ] Three +Poll\n  - [ ] Four +Poll 2026-11-03\ntext +Survey\n");
    expect(plan[1].text).toBe("# B\r\n- [ ] One +Poll\r\n- [ ] Two +Kitchen\r\n");
    expect(plan[0].lines).toHaveLength(2);
    expect(plan[0].summary[0]).toBe("2 tasks: +Survey → +Poll");
    expect(plan[1].summary[0]).toBe("1 task: +Survey → +Poll");
  });
  it("changes the property: replace in place, or keep both with the new one first", () => {
    let fm: Record<string, unknown> = { short: "Survey" };
    replaceShort(fm, "Survey", "Poll");
    expect(fm.short).toBe("Poll");
    fm = { Short: ["SS", "Survey"] };
    replaceShort(fm, "Survey", "Poll");
    expect(fm.Short).toEqual(["SS", "Poll"]);
    fm = { short: "Survey" };
    keepBothShorts(fm, "Survey", "Poll");
    expect(fm.short).toEqual(["Poll", "Survey"]);
    fm = { short: ["Poll", "SS"] };
    keepBothShorts(fm, "Survey", "Poll");
    expect(fm.short).toEqual(["Poll", "Survey", "SS"]);
  });
});

import { buildModel } from "../src/model/build";
import { fold, highlightParts, searchTasks, searchTerms } from "../src/query/search";
import { note } from "./helpers/notes";

describe("0.7.13: searching tasks", () => {
  const model = buildModel(
    [
      note("Projects/Survey.md", "---\ntags: project\nshort: Survey\ntitle: Street events survey\n---\n## Plan\n- [ ] Draft the questions 2026-11-20\n- [x] Book a room ✓2026-11-01\n"),
      note(
        "Inbox.md",
        [
          "- [ ] Email the café about the booking 2026-11-25 #errands",
          "- [ ] Booking form for the trip 2026-11-18",
          "- [ ] Chase the booking {2026-11-10}",
          "- [ ] Ring the plumber",
          "    note: ask about the booking fee",
          "- [ ] Read chapter two +Survey 2026-12-01",
          "- [x] Booking confirmed ✓2026-11-02",
          "- [-] Old booking",
        ].join("\n"),
      ),
    ],
    { planHeading: "Plan", excludeTag: "no-task", resolveLink: () => undefined },
  );
  const find = (text: string, includeDone = false) => searchTasks(model, text, { includeDone, today: "2026-11-14" });
  const titles = (text: string, includeDone = false) => find(text, includeDone).tasks.map((t) => t.title);

  it("splits what's typed into terms", () => {
    expect(searchTerms('  Email  "the café"  +Survey #errands ')).toEqual(["email", "the cafe", "survey", "errands"]);
    expect(searchTerms("")).toEqual([]);
    expect(searchTerms('"unclosed phrase')).toEqual(["unclosed", "phrase"]);
    expect(fold("Café ÉCOLE")).toBe("cafe ecole");
  });
  it("finds nothing when nothing is typed", () => {
    expect(find("   ").tasks).toEqual([]);
  });
  it("searches titles, ignoring case and accents; every word must match", () => {
    expect(titles("CAFE")).toEqual(["Email the café about the booking"]);
    expect(titles("booking email")).toEqual(["Email the café about the booking"]);
    expect(titles("booking zebra")).toEqual([]);
  });
  it("searches notes, projects (short, full name, or by sitting in the note) and tags", () => {
    expect(titles("fee")).toEqual(["Ring the plumber"]);
    expect(titles("+survey")).toEqual(["Draft the questions", "Read chapter two"]);
    expect(titles("street events")).toEqual(["Draft the questions", "Read chapter two"]);
    expect(titles("#errands")).toEqual(["Email the café about the booking"]);
  });
  it("keeps a quoted phrase whole", () => {
    expect(titles('"the booking"').sort()).toEqual(["Chase the booking", "Email the café about the booking", "Ring the plumber"].sort());
    expect(titles('"booking the"')).toEqual([]);
  });
  it("leaves out finished tasks unless asked, and says how many", () => {
    const r = find("booking");
    expect(r.tasks.every((t) => t.status === "todo")).toBe(true);
    expect(r.hiddenDone).toBe(2);
    const all = find("booking", true);
    expect(all.hiddenDone).toBe(0);
    expect(all.tasks.map((t) => t.title).slice(-2).sort()).toEqual(["Booking confirmed", "Old booking"]);
  });
  it("orders results: title matches first (a title starting with it on top), upcoming before overdue, the note-only match last", () => {
    expect(titles("booking")).toEqual(["Booking form for the trip", "Email the café about the booking", "Chase the booking", "Ring the plumber"]);
  });
  it("marks the matching parts of a title, as written", () => {
    expect(highlightParts("Email the café about the booking", ["cafe", "book"])).toEqual([
      { text: "Email the ", hit: false },
      { text: "café", hit: true },
      { text: " about the ", hit: false },
      { text: "book", hit: true },
      { text: "ing", hit: false },
    ]);
    expect(highlightParts("Plain", ["zzz"])).toEqual([{ text: "Plain", hit: false }]);
    expect(highlightParts("aaa", ["aa"])).toEqual([{ text: "aa", hit: true }, { text: "a", hit: false }]);
  });
});
