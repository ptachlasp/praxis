import { describe, expect, it } from "vitest";
import { projectInitials, projectProgress } from "../src/model/projectNote";

describe("0.7.9: project stamps and progress", () => {
  it("takes two initials, leaving out bracketed words", () => {
    expect(projectInitials("(Project) Reading group")).toBe("RG");
    expect(projectInitials("Book club cookbook for members")).toBe("BC");
    expect(projectInitials("ROOM12 Shopping")).toBe("RS");
    expect(projectInitials("Ünïcode name")).toBe("ÜN");
    expect(projectInitials("Kitchen")).toBe("K");
    expect(projectInitials("(Project)")).toBe("?");
  });

  it("counts done out of all tasks, leaving out cancelled ones", () => {
    const t = (status: string) => ({ status });
    expect(projectProgress([t("done"), t("todo"), t("doing"), t("cancelled"), t("done")])).toEqual({ done: 2, total: 4 });
    expect(projectProgress([])).toEqual({ done: 0, total: 0 });
  });
});

import { postponePatch } from "../src/task/postpone";
import { deadlinesSoon, miniMonthDays, overdueTasks } from "../src/calendar/agenda";
import { priorityOfHeading } from "../src/query/query";
import { insertLine } from "../src/model/insert";
import { noteLines } from "../src/task/note";

describe("0.7.9: postpone", () => {
  it("moves a dated task, keeping its times", () => {
    expect(postponePatch({ scheduled: { date: "2026-11-10", start: "14:00", end: "15:00" } }, "2026-11-13")).toEqual({
      scheduled: { date: "2026-11-13", start: "14:00", end: "15:00" },
    });
  });
  it("keeps a span's length", () => {
    expect(postponePatch({ scheduled: { date: "2026-11-10", endDate: "2026-11-12" } }, "2026-11-13")).toEqual({
      scheduled: { date: "2026-11-13", endDate: "2026-11-15" },
    });
  });
  it("gives an undated task a date (a deadline stays put)", () => {
    expect(postponePatch({}, "2026-11-13")).toEqual({ scheduled: { date: "2026-11-13" } });
  });
  it("keeps a span's length from wherever it starts", () => {
    expect(postponePatch({ scheduled: { date: "2026-11-02", endDate: "2026-11-03" } }, "2026-11-17")).toEqual({
      scheduled: { date: "2026-11-17", endDate: "2026-11-18" },
    });
  });
});

describe("0.7.9: overdue in the agenda", () => {
  const t = (status: string, scheduled?: { date: string; endDate?: string }, deadline?: string, title = "") => ({
    status,
    scheduled,
    deadline: deadline ? { date: deadline } : undefined,
    title,
  });
  it("lists open tasks whose date or deadline has passed, earliest first", () => {
    const tasks = [
      t("todo", { date: "2026-11-10" }, undefined, "b"),
      t("todo", { date: "2026-11-01", endDate: "2026-11-20" }, undefined, "span still running"),
      t("done", { date: "2026-11-01" }, undefined, "done"),
      t("todo", undefined, "2026-11-05", "a"),
      t("todo", { date: "2026-11-12" }, undefined, "today"),
      t("cancelled", undefined, "2026-11-01", "cancelled"),
      t("doing", { date: "2026-11-20" }, "2026-11-08", "deadline passed"),
    ];
    expect(overdueTasks(tasks, "2026-11-12").map((x) => x.title)).toEqual(["a", "deadline passed", "b"]);
  });
});

describe("0.7.9: priority groups", () => {
  it("reads the priority from a group heading", () => {
    expect(priorityOfHeading("High priority")).toBe(1);
    expect(priorityOfHeading("Medium priority")).toBe(2);
    expect(priorityOfHeading("Low priority")).toBe(3);
    expect(priorityOfHeading("Normal priority")).toBeUndefined();
    expect(priorityOfHeading("Training")).toBeUndefined();
  });
});

describe("Quick add writes a task with its note (0.7.9)", () => {
  const text = ["- [ ] Email the TAs", ...noteLines("Ask them first\nthen Sam", "")].join("\n");
  it("the note goes under the task, indented", () => {
    expect(text.split("\n")).toEqual(["- [ ] Email the TAs", "\tnote: Ask them first", "\t\tthen Sam"]);
  });
  it("under an existing heading, all lines together", () => {
    const out = insertLine("# Day\n## Tasks\n- [ ] Old\n\n## Notes\nx\n", text, "Tasks");
    expect(out).toBe("# Day\n## Tasks\n- [ ] Old\n- [ ] Email the TAs\n\tnote: Ask them first\n\t\tthen Sam\n\n## Notes\nx\n");
  });
  it("under a new heading", () => {
    expect(insertLine("# Day\n", text, "Tasks")).toBe("# Day\n\n## Tasks\n\n- [ ] Email the TAs\n\tnote: Ask them first\n\t\tthen Sam\n");
  });
  it("in an empty note, keeping Windows line endings when the note has them", () => {
    expect(insertLine("", text)).toBe(`${text}\n`);
    expect(insertLine("a\r\nb\r\n", "- [ ] T\n\tnote: n")).toBe("a\r\nb\r\n- [ ] T\r\n\tnote: n\r\n");
  });
});

describe("the agenda's side panel (0.7.9)", () => {
  const t = (title: string, status: string, date?: string, time?: string) => ({ title, status, deadline: date ? { date, time } : undefined });
  it("deadlines from today to two weeks ahead, open ones only, earliest first (timed before untimed)", () => {
    const tasks = [
      t("later", "todo", "2026-11-26"),
      t("last day", "todo", "2026-11-25"),
      t("today, no time", "todo", "2026-11-12"),
      t("today 9am", "doing", "2026-11-12", "09:00"),
      t("past", "todo", "2026-11-11"),
      t("done", "done", "2026-11-13"),
      t("no deadline", "todo"),
    ];
    expect(deadlinesSoon(tasks, "2026-11-12").map((x) => x.title)).toEqual(["today 9am", "today, no time", "last day"]);
  });
  it("a small month is whole weeks, Monday first", () => {
    const days = miniMonthDays("2026-11-01");
    expect(days[0]).toBe("2026-10-26");
    expect(days.at(-1)).toBe("2026-12-06");
    expect(days.length % 7).toBe(0);
    expect(miniMonthDays("2027-02-15")).toHaveLength(28);
  });
});
