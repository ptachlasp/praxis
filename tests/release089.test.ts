import { describe, expect, it } from "vitest";
import { agoText, HEARTBEAT_MS, normalQuery, QUERY_GRACE_MS, readNoteWriter, STALE_MS, unansweredLists, writerMove } from "../src/task/phoneWriter";
import { phoneFileText } from "../src/task/reminderQueue";

const T = Date.UTC(2026, 10, 26, 12, 0);
const note = (extras: Record<string, unknown>) => phoneFileText([], extras as never);

describe("0.8.9: who writes the phone note", () => {
  it("the note records its writer", () => {
    expect(readNoteWriter(note({ writer: { device: "d-pc", at: T } }))).toEqual({ device: "d-pc", at: T });
    expect(readNoteWriter(note({}))).toBeUndefined();
    expect(readNoteWriter("not a note")).toBeUndefined();
  });

  it("the writer writes, and steps back once another device has written since", () => {
    expect(writerMove({ me: "d-pc", setting: "d-pc", note: { device: "d-pc", at: T - 1000 }, lastWrote: T - 1000, now: T })).toBe("write");
    expect(writerMove({ me: "d-pc", setting: "d-pc", note: { device: "d-lap", at: T - 1000 }, lastWrote: T - 5 * 60e3, now: T })).toBe("yield");
    // A note from another device written before this one last wrote (an older note) doesn't count.
    expect(writerMove({ me: "d-pc", setting: "d-pc", note: { device: "d-lap", at: T - 9e6 }, lastWrote: T - 60e3, now: T })).toBe("write");
    // A note from before 0.8.9 has no device.
    expect(writerMove({ me: "d-pc", setting: "d-pc", note: { at: T - 9e6 }, now: T })).toBe("write");
    // The setting empty (from before 0.8.7): whoever has it on writes.
    expect(writerMove({ me: "d-pc", setting: "", now: T })).toBe("write");
  });

  it("another device leaves a writer that keeps up, and takes over from one that has gone quiet", () => {
    const base = { me: "d-lap", setting: "d-pc", now: T };
    expect(writerMove({ ...base, note: { device: "d-pc", at: T - 10 * 60e3 } })).toBe("leave");
    expect(writerMove({ ...base, note: { device: "d-pc", at: T - STALE_MS - 1 } })).toBe("take-over");
    expect(writerMove({ ...base, note: undefined })).toBe("take-over");
    // A heartbeat every half hour keeps the writer well inside the hour.
    expect(HEARTBEAT_MS * 2).toBeLessThan(STALE_MS);
  });

  it("…or that leaves a changed list unanswered for two minutes", () => {
    const base = { me: "d-lap", setting: "d-pc", note: { device: "d-pc", at: T - 60e3 }, now: T };
    expect(writerMove({ ...base, unansweredSince: T - 30e3 })).toBe("leave");
    expect(writerMove({ ...base, unansweredSince: T - QUERY_GRACE_MS })).toBe("take-over");
  });

  it("finds lists whose query the note hasn't answered", () => {
    const text = note({ widgets: { "w-1": { query: "not done\nhappens today" }, "w-2": { query: "not done" } } });
    const files = [
      { id: "w-1", query: "not done\nhappens today\ngroup by priority" },
      { id: "w-2", query: "  not done \n\n" },
      { id: "w-3", query: "has reminder" },
    ];
    expect(unansweredLists(files, text)).toEqual(["w-1", "w-3"]);
    expect(unansweredLists(files, undefined)).toEqual(["w-1", "w-2", "w-3"]);
    expect(normalQuery(" a \r\n\r\n b ")).toBe("a\nb");
  });

  it("says how long ago", () => {
    expect(agoText(20e3)).toBe("a few seconds ago");
    expect(agoText(60e3)).toBe("1 minute ago");
    expect(agoText(14 * 60e3)).toBe("14 minutes ago");
    expect(agoText(3 * 3600e3)).toBe("3 hours ago");
    expect(agoText(72 * 3600e3)).toBe("3 days ago");
  });
});
