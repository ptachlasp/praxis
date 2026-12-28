import { EditorSelection, EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { chipSpecs } from "../src/editor/chipSpecs";
import { hintField } from "../src/editor/hint";
import { buildModel } from "../src/model/build";
import { note } from "./helpers/notes";

const TODAY = "2026-10-29";
const model = buildModel(
  [note("P/Focus.md", "---\ntags: [project]\nshort: Focus\ntitle: Employability focus groups\ncolour: teal\n---")],
  { planHeading: "Plan", excludeTag: "", resolveLink: () => undefined },
);
const chips = (line: string) =>
  chipSpecs(line, model, TODAY, () => "teal").map((c) => [line.slice(c.from, c.to), c.kind, c.label, c.state ?? ""]);

describe("Live Preview chips", () => {
  it("turns task details into chips", () => {
    expect(chips("- [ ] Send forms +Focus 2026-11-03 14:00-15:00 {2026-11-07} every week p1 #admin")).toEqual([
      ["+Focus", "project", "Focus", ""],
      ["2026-11-03 14:00-15:00", "date", "Tue 3 Nov · 14:00–15:00", ""],
      ["{2026-11-07}", "deadline", "Due Sat 7 Nov", ""],
      ["every week", "repeat", "every week", ""],
      ["p1", "priority", "p1", ""],
    ]);
  });

  it("folds an ITM duration into the date chip", () => {
    expect(chips("- [ ] a 2026-11-03 14:00 1h30m")).toEqual([
      ["2026-11-03 14:00", "date", "Tue 3 Nov · 14:00–15:30", ""],
      ["1h30m", "hidden", "", ""],
    ]);
  });

  it("marks overdue, today and closed dates", () => {
    expect(chips("- [ ] a 2026-10-20")[0][3]).toBe("overdue");
    expect(chips("- [ ] a 2026-10-29")[0][3]).toBe("today");
    expect(chips("- [x] a 2026-10-20 ✓2026-10-21")).toEqual([
      ["2026-10-20", "date", "Tue 20 Oct", "closed"],
      ["✓2026-10-21", "done", "Wed 21 Oct", ""],
    ]);
  });

  it("makes mid-title project markers into pills, but leaves unknown ones", () => {
    expect(chips("- [ ] Ask +Focus and +Nobody about rooms")).toEqual([["+Focus", "project", "Focus", ""]]);
  });

  it("shows several repeat clauses as one chip", () => {
    expect(chips("- [ ] gym every monday every thursday").map((c) => c[1])).toEqual(["repeat", "hidden"]);
  });

  it("ignores lines that aren't tasks", () => {
    expect(chips("Just text 2026-11-03")).toEqual([]);
  });
});

describe("the Tab hint", () => {
  const field = hintField({ today: () => TODAY, linkDates: () => false });
  const start = (doc: string) =>
    EditorState.create({ doc, selection: EditorSelection.cursor(doc.length), extensions: [field] });
  const type = (state: EditorState, text: string) =>
    state.update({
      changes: { from: state.selection.main.head, insert: text },
      selection: EditorSelection.cursor(state.selection.main.head + text.length),
      userEvent: "input.type",
    }).state;

  it("appears while typing a date phrase at the end of a task line", () => {
    let s = start("- [ ] Draft methods ");
    for (const ch of "tue 2pm") s = type(s, ch);
    expect(s.field(field)).toMatchObject({ insert: "2026-11-03 14:00", label: "Tue 3 Nov · 14:00" });
  });

  it("goes away when typing carries on or the cursor moves", () => {
    let s = start("- [ ] Call the office ");
    for (const ch of "tomorrow") s = type(s, ch);
    expect(s.field(field)).not.toBeNull();
    const moved = s.update({ selection: EditorSelection.cursor(5) }).state;
    expect(moved.field(field)).toBeNull();
    // One space (0.7.5): still offered, for the words before it; the next word ends it.
    s = type(s, " ");
    expect(s.field(field)).not.toBeNull();
    s = type(s, "a");
    expect(s.field(field)).toBeNull();
  });

  it("comes back on Backspace (0.7.5)", () => {
    let s = start("- [ ] Workshop 2026-11-07 ");
    for (const ch of "at 2-3pm  ") s = type(s, ch);
    expect(s.field(field)).toBeNull();
    const back = (st: EditorState) => st.update({
      changes: { from: st.selection.main.head - 1, to: st.selection.main.head },
      selection: EditorSelection.cursor(st.selection.main.head - 1),
      userEvent: "delete.backward",
    }).state;
    s = back(s);
    expect(s.field(field)?.insert).toBe("2026-11-07 14:00-15:00");
    s = back(s);
    expect(s.field(field)?.insert).toBe("2026-11-07 14:00-15:00");
  });

  it("shows a message, not a hint, for a time after a span", () => {
    let s = start("- [ ] Workshop 2026-11-07..2026-11-09 ");
    for (const ch of "at 2pm") s = type(s, ch);
    expect(s.field(field)?.kind).toBe("notice");
  });

  it("doesn't appear outside task lines or for text that isn't a date", () => {
    let s = start("Meeting notes ");
    for (const ch of "tomorrow") s = type(s, ch);
    expect(s.field(field)).toBeNull();
    let t = start("- [ ] Call ");
    for (const ch of "IT") t = type(t, ch);
    expect(t.field(field)).toBeNull();
  });

  it("doesn't appear when text is pasted or loaded rather than typed", () => {
    const s = start("- [ ] Call the office ");
    const pasted = s.update({
      changes: { from: s.doc.length, insert: "tomorrow" },
      selection: EditorSelection.cursor(s.doc.length + 8),
      userEvent: "input.paste",
    }).state;
    expect(pasted.field(field)).toBeNull();
  });
});
