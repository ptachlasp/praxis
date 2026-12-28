import { describe, expect, it } from "vitest";
import { plainTitle, revertText, UndoStack } from "../src/undo/lines";
import { toggleTaskLine } from "../src/task/recurrence";

const opts = { today: "2026-10-29", linkDates: false };

function tick(data: string, lineNo: number) {
  const lines = data.split("\n");
  const before = lines[lineNo];
  const after = toggleTaskLine(before, opts);
  lines.splice(lineNo, 1, ...after);
  return { text: lines.join("\n"), change: { path: "a.md", at: lineNo, before: [before], after } };
}

describe("undoing a tick", () => {
  const note = "# Note\n\n- [ ] Email the team +Survey [[2026-10-30]]\n- [ ] Other";

  it("puts a completed line back exactly", () => {
    const { text, change } = tick(note, 2);
    expect(text).not.toBe(note);
    expect(revertText(text, change)).toBe(note);
  });

  it("removes the next occurrence a recurring task wrote", () => {
    const rec = "- [ ] Water plants 2026-10-29 every week\n- [ ] After";
    const { text, change } = tick(rec, 0);
    expect(text.split("\n")).toHaveLength(3);
    expect(revertText(text, change)).toBe(rec);
  });

  it("finds the line if lines above were added since", () => {
    const { text, change } = tick(note, 2);
    const moved = "New first line\n" + text;
    expect(revertText(moved, change)).toBe("New first line\n" + note);
  });

  it("keeps Windows line endings", () => {
    const crlf = note.replace(/\n/g, "\r\n");
    const { change } = tick(note, 2);
    const ticked = crlf.split("\r\n");
    ticked.splice(2, 1, ...change.after);
    expect(revertText(ticked.join("\r\n"), change)).toBe(crlf);
  });

  it("refuses if the line was edited since", () => {
    const { text, change } = tick(note, 2);
    const edited = text.replace("Email the team", "Email the team and IT");
    expect(revertText(edited, change)).toBeNull();
  });

  it("refuses if the ticked line now appears twice elsewhere", () => {
    const { text, change } = tick(note, 2);
    const line = change.after[0];
    const dup = "x\n" + text.replace(line, `${line}\n${line}`);
    expect(revertText(dup, change)).toBeNull();
  });
});

describe("undo stack", () => {
  const item = (time: number) => ({ change: { path: "a", at: 0, before: [], after: [] }, time });

  it("undoes newest first and forgets old ones", () => {
    const s = new UndoStack<ReturnType<typeof item>>(20, 1000);
    const a = item(0), b = item(500), c = item(900);
    s.push(a); s.push(b); s.push(c);
    expect(s.pop(1000)).toBe(c);
    expect(s.pop(1600)).toBeUndefined(); // b and a have expired
  });

  it("lets a message's Undo take its own change", () => {
    const s = new UndoStack<ReturnType<typeof item>>();
    const a = item(0), b = item(1);
    s.push(a); s.push(b);
    expect(s.take(a)).toBe(true);
    expect(s.take(a)).toBe(false);
    expect(s.pop(2)).toBe(b);
    expect(s.pop(2)).toBeUndefined();
  });
});

describe("plain titles for messages", () => {
  it("drops markers, link brackets and emphasis", () => {
    expect(plainTitle("+Garage Find a **second** reader for [[Reading notes|the chapter]]")).toBe("Find a second reader for the chapter");
    expect(plainTitle("Read [paper](https://x.org) +Survey")).toBe("Read paper");
    expect(plainTitle("+Survey")).toBe("Task");
  });
});
