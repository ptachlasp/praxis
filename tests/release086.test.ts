import { describe, expect, it } from "vitest";
import { hasBlockId, readInboxFile, withBlockId } from "../src/task/phoneInbox";
import { phoneFileText, readPhoneFile } from "../src/task/reminderQueue";
import { parseTaskLine } from "../src/task/parse";

describe("0.8.6: the phone app's inbox", () => {
  it("reads a new task", () => {
    const text = '---\npraxis: inbox\ntype: task\nid: pxa-lq3k9x2\nadded: 2026-11-25\n---\n- [ ] Call Tim 2026-11-25 17:00 remind 2026-11-25 15:34\n\tnote: about the boiler\n';
    expect(readInboxFile(text)).toEqual({
      type: "task",
      id: "pxa-lq3k9x2",
      added: "2026-11-25",
      lines: ["- [ ] Call Tim 2026-11-25 17:00 remind 2026-11-25 15:34", "\tnote: about the boiler"],
    });
  });
  it("reads a task ticked off on the phone, with JSON-quoted values", () => {
    const text = '---\r\npraxis: inbox\r\ntype: done\r\nid: pxd-1\r\npath: "Work/Plans: 2026.md"\r\ntitle: "Ring \\"Sam\\""\r\nline: 12\r\noccurrence: 2026-11-25\r\n---\r\n';
    expect(readInboxFile(text)).toEqual({ type: "done", id: "pxd-1", path: "Work/Plans: 2026.md", title: 'Ring "Sam"', line: 12, occurrence: "2026-11-25" });
  });
  it("leaves anything else alone", () => {
    expect(readInboxFile("# Just a note")).toBeUndefined();
    expect(readInboxFile("---\npraxis: inbox\ntype: task\nid: x\n---\n- [ ] A")).toBeUndefined(); // no date added
    expect(readInboxFile("---\npraxis: inbox\ntype: task\nid: x y\nadded: 2026-11-25\n---\n- [ ] A")).toBeUndefined();
    expect(readInboxFile("---\npraxis: inbox\ntype: task\nid: x\nadded: 2026-11-25\n---\nNot a task")).toBeUndefined();
  });
  it("tags the task once with a block id Praxis reads", () => {
    const lines = withBlockId(["- [ ] Call Tim 2026-11-25 17:00 p1", "\tnote: x"], "pxa-lq3k9x2");
    expect(lines[0]).toBe("- [ ] Call Tim 2026-11-25 17:00 p1 ^pxa-lq3k9x2");
    expect(parseTaskLine(lines[0])).toMatchObject({ title: "Call Tim", priority: 1, blockId: "pxa-lq3k9x2" });
    expect(withBlockId(["- [ ] A ^abc"], "pxa-1")[0]).toBe("- [ ] A ^abc");
    expect(hasBlockId(`# 25 Nov\n\n${lines[0]}\n`, "pxa-lq3k9x2")).toBe(true);
    expect(hasBlockId(`- [ ] A ^pxa-lq3k9x22\n`, "pxa-lq3k9x2")).toBe(false);
  });
});

describe("0.8.6: the reminders note carries projects and settings", () => {
  it("adds them beside the reminders", () => {
    const text = phoneFileText([], { projects: [{ short: "GDN", shorts: ["GDN"], title: "Community garden", colour: "purple" }], settings: { weekStart: 1, clock12: false, monthFirst: false, remindTime: "09:00", linkDates: false } });
    const data = JSON.parse(/```json\n([\s\S]*?)\n```/.exec(text)![1]);
    expect(data.projects[0]).toEqual({ short: "GDN", shorts: ["GDN"], title: "Community garden", colour: "purple" });
    expect(data.settings.remindTime).toBe("09:00");
    expect(readPhoneFile(text)).toEqual([]);
  });
});

describe("0.8.6: done by block id, and start times in the note", () => {
  it("reads a done entry naming a task from the app by its block id", () => {
    expect(readInboxFile("---\npraxis: inbox\ntype: done\nid: pxd-2\nblock: pxa-lq3k9x2\n---\n")).toEqual({ type: "done", id: "pxd-2", path: "", title: "", block: "pxa-lq3k9x2" });
  });
  it("gives each reminder its task's start", () => {
    const text = phoneFileText([
      { key: "k", when: "2026-11-25 16:45", path: "A.md", line: 1, title: "A", reminder: { kind: "start" }, start: { date: "2026-11-25", time: "17:00" } },
      { key: "j", when: "2026-11-26 09:00", path: "A.md", line: 2, title: "B", reminder: { kind: "start" }, start: { date: "2026-11-26" } },
    ]);
    expect(readPhoneFile(text)!.map((r) => r.start)).toEqual(["2026-11-25 17:00", "2026-11-26"]);
  });
});
