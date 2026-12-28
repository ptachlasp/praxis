import { describe, expect, it } from "vitest";
import { completeQuery, completionStart } from "../src/query/complete";
import { buildModel } from "../src/model/build";
import { linkResolver, note } from "./helpers/notes";

const notes = [
  note("Projects/Shed.md", "---\ntags: [project]\nshort: Shed\ngroup: Training\nstatus: In progress\n---\n# Shed"),
  note("Daily/2026-11-03.md", "- [ ] Send invites +Shed #post 2026-11-03\n- [ ] Email #admin"),
];
const model = buildModel(notes, { planHeading: "Plan", excludeTag: "", resolveLink: linkResolver(notes.map((n) => n.path)) });
const ins = (s: string) => completeQuery(s, model, 40).map((c) => c.insert);

describe("query suggestions", () => {
  it("completes the first words", () => {
    expect(ins("so")).toEqual(["sort by"]);
    expect(completeQuery("so", model)[0].more).toBe(true);
    expect(ins("gr")).toEqual(["group by"]);
    expect(ins("not")).toEqual(["not done"]);
  });
  it("then the fields, and values from the vault", () => {
    expect(ins("sort by ")).toContain("sort by priority");
    expect(ins("sort by pr")).toEqual(["sort by priority", "sort by project", "sort by project order"]);
    expect(ins("sort by priority ")).toEqual(["sort by priority reverse"]);
    expect(ins("group by project ")).toEqual(["group by project status", "group by project group", "group by project reverse"]);
    expect(ins("tags include ")).toEqual(["tags include #admin", "tags include #post"]);
    expect(ins("project is ")).toEqual(["project is Shed", "project is not"]);
    expect(ins("project group is t")).toEqual(["project group is Training"]);
    expect(ins("project status is in")).toEqual(["project status is In progress"]);
    expect(ins("due ")).toContain("due today");
    expect(ins("due ")).toContain("due before");
    expect(ins("due before ne")).toEqual(["due before next week", "due before next month", "due before next monday", "due before next friday", "due before next weekend"]);
    // 0.7.4: the date in the note's name.
    expect(ins("due ti")).toEqual(["due title date"]);
    expect(ins("happens before tit")).toEqual(["happens before title date"]);
  });
  it("offers nothing once a phrase is complete, or for nonsense", () => {
    expect(ins("not done")).toEqual([]);
    expect(ins("flibber")).toEqual([]);
    expect(ins("")).toEqual([]);
  });
  it("works inside the brackets of a boolean line", () => {
    const line = "(due today) OR (pri";
    expect(completionStart(line)).toBe(16);
    expect(ins(line.slice(completionStart(line)))).toEqual(["priority is"]);
    expect(completionStart("  sort")).toBe(2);
  });
});

import { inPraxisBlock } from "../src/query/complete";
describe("query blocks", () => {
  const lines = ["# Note", "```praxis", "not done", "sort", "```", "after", "```js", "x"];
  const at = (n: number) => inPraxisBlock((i) => lines[i], n);
  it("knows when the cursor is inside a praxis block", () => {
    expect(at(2)).toBe(true);
    expect(at(3)).toBe(true);
    expect(at(5)).toBe(false);
    expect(at(7)).toBe(false);
    expect(at(0)).toBe(false);
  });
});
