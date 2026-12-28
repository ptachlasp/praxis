import type { AgendaGroup } from "../calendar/agenda";
import type { CalEvent } from "../calendar/events";
import type { IndexedTask } from "../model/types";
import type { QueryResult } from "../query/query";
import { rankOf } from "../query/query";

/**
 * 0.8.10: the tasks on screen as tidy Markdown, to paste into an AI chat (or anywhere).
 * Each task keeps its own Praxis line, so suggestions can come back in the same form.
 * Pure: no Obsidian calls.
 */

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Thu 26 Nov 2026": the same in every region, so there's no doubt over day and month. */
export function copyDate(iso: string, withYear = true): string {
  const [y, m, d] = iso.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${DAYS[wd]} ${d} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ""}`;
}

export const COPY_KEY = [
  "---",
  "Key: `[ ]` to do, `[/]` in progress, `[?]` waiting, `[x]` done, `[-]` cancelled. A date (`2026-11-27`, with a time `2026-11-27 10:00-11:00`, or a span `2026-11-27..2026-11-29`) is when a task is planned; `{date}` is its deadline; `+Name` is a project; `p1` to `p3` is priority (p1 highest); `every …` repeats it; `remind …` sets a reminder; `#tag` is a tag; `✓date` is when it was done. A numbered task (`2. [ ]`) is a step, done in order (`· step 2/4`); `1w after` is its gap after the step before.",
  "The `[[Note]]` after `·` is the note the task is in. To suggest changes, give the task lines back in the same form.",
].join("\n");

/** One task as Markdown: its own line without indent or quote, the note it's in, then its note indented. */
export function taskMarkdown(t: IndexedTask): string {
  const rest = t.line.slice(t.statusIndex + 2).trim();
  // A step keeps its number, and says where it sits (0.8.11).
  const bullet = t.step ? t.bullet : "-";
  const step = t.step ? ` · step ${t.step.index}/${t.step.count}` : "";
  const out = [`${bullet} [${t.statusChar}] ${rest} · [[${t.basename}]]${step}`];
  const block = t.noteBlock?.text?.trim();
  if (block) block.split("\n").forEach((l, i) => out.push(`    ${i ? "" : "note: "}${l.trim()}`));
  return out.join("\n");
}

function header(title: string, today: string, filter?: string): string[] {
  const out = [`# Praxis · ${title} · ${copyDate(today)}`];
  if (filter?.trim()) out.push("", `Filter: ${filter.trim().split("\n").map((l) => l.trim()).filter(Boolean).join("; ")}`);
  return out;
}

export interface Copied {
  text: string;
  /** Tasks copied (a task listed under two headings counts once). */
  count: number;
}

const finish = (lines: string[], ids: Set<string>): Copied => ({ text: `${[...lines, "", COPY_KEY].join("\n")}\n`, count: ids.size });

/** A query block's results, with its groups as headings. */
export function queryMarkdown(result: QueryResult, opts: { title: string; today: string }): Copied {
  const lines = header(opts.title, opts.today);
  const ids = new Set<string>();
  let last: string[] = [];
  for (const g of result.groups) {
    // Only the headings that change are written again.
    let same = 0;
    while (same < g.headings.length && same < last.length && g.headings[same] === last[same]) same++;
    g.headings.slice(same).forEach((h, i) => lines.push("", `${"#".repeat(Math.min(same + i + 2, 6))} ${h}`));
    lines.push("");
    last = g.headings;
    for (const t of g.tasks) {
      ids.add(t.id);
      lines.push(taskMarkdown(t));
    }
  }
  if (result.matched > result.shown) lines.push("", `Showing ${result.shown} of ${result.matched} matching tasks.`);
  return finish(lines, ids);
}

/** Events in the order the day view shows them: all-day and deadlines first, then by start time. */
export function dayOrder(events: CalEvent[]): CalEvent[] {
  const seen = new Set<string>();
  return [...events]
    .sort(
      (a, b) =>
        (a.kind === "timed" ? a.start! : -1) - (b.kind === "timed" ? b.start! : -1) ||
        rankOf(a.task) - rankOf(b.task) ||
        (a.task.title || "").localeCompare(b.task.title || ""),
    )
    .filter((e) => {
      const id = `${e.task.id}${e.ghost ? e.key : ""}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
}

/** The day view's tasks. */
export function dayMarkdown(date: string, events: CalEvent[], opts: { today: string; filter?: string }): Copied {
  const lines = header(`Day · ${copyDate(date)}`, opts.today, opts.filter);
  const ids = new Set<string>();
  lines.push("");
  const on = dayOrder(events.filter((e) => e.date <= date && date <= e.endDate));
  for (const e of on) {
    ids.add(e.task.id);
    lines.push(taskMarkdown(e.task));
  }
  if (!on.length) lines.push("Nothing planned.");
  return finish(lines, ids);
}

/** The agenda: overdue tasks first, then each day it lists, with any `group by` subheadings. */
export function agendaMarkdown(
  days: { date: string; groups: AgendaGroup[] }[],
  overdue: IndexedTask[],
  opts: { today: string; filter?: string },
): Copied {
  const lines = header("Agenda", opts.today, opts.filter);
  const ids = new Set<string>();
  if (overdue.length) {
    lines.push("", "## Overdue", "");
    for (const t of overdue) {
      ids.add(t.id);
      lines.push(taskMarkdown(t));
    }
  }
  for (const day of days) {
    const sameYear = day.date.slice(0, 4) === opts.today.slice(0, 4);
    lines.push("", `## ${copyDate(day.date, !sameYear)}${day.date === opts.today ? " (today)" : ""}`);
    if (!day.groups.length) lines.push("", "Nothing planned.");
    for (const g of day.groups) {
      if (g.headings.length) lines.push("", `### ${g.headings.join(" · ")}`);
      lines.push("");
      for (const e of g.events) {
        ids.add(e.task.id);
        lines.push(taskMarkdown(e.task));
      }
    }
  }
  return finish(lines, ids);
}
