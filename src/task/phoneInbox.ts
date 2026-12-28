/**
 * The phone app's inbox (0.8.6). The Praxis Companion app never edits notes: it writes one small
 * file per action into `Praxis/inbox/` (`Praxis inbox/` before 0.8.7), and Praxis applies it on whichever device runs first.
 *
 *   ---
 *   praxis: inbox
 *   type: task
 *   id: pxa-lq3k9x2
 *   added: 2026-11-25
 *   ---
 *   - [ ] Call Tim 2026-11-25 17:00 remind 2026-11-25 15:34
 *
 * A `type: done` file names a task to tick off: by `path`, `title`, `line` and `occurrence`, or by
 * `block`, the block id of a task added from the app.
 * Values may be JSON strings ("…"). Pure.
 */

import { isValidDate } from "./datetime";

export type InboxEntry =
  | { type: "task"; id: string; added: string; lines: string[] }
  | { type: "done"; id: string; path: string; title: string; line?: number; occurrence?: string; block?: string };

function value(raw: string): string {
  const v = raw.trim();
  if (v.startsWith('"')) {
    try {
      return String(JSON.parse(v));
    } catch {
      return v.slice(1, -1);
    }
  }
  return v;
}

/** Reads one inbox file, or undefined if it isn't one. */
export function readInboxFile(text: string): InboxEntry | undefined {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text.replace(/^\ufeff/, ""));
  if (!m) return undefined;
  const fm: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z]+):\s*(.*)$/.exec(line);
    if (kv) fm[kv[1].toLowerCase()] = value(kv[2]);
  }
  if (fm.praxis !== "inbox" || !/^[\w-]+$/.test(fm.id ?? "")) return undefined;
  if (fm.type === "task") {
    const lines = m[2].split(/\r?\n/).filter((l) => l.trim());
    if (!lines.length || !/^\s*[-*+] \[.\] \S/.test(lines[0])) return undefined;
    if (!isValidDate(fm.added ?? "")) return undefined;
    return { type: "task", id: fm.id, added: fm.added, lines };
  }
  if (fm.type === "done") {
    // Names the task by note and title, or by the block id a task from the app was given.
    const block = /^[A-Za-z0-9-]+$/.test(fm.block ?? "") ? fm.block : undefined;
    if (!block && (!fm.path || !fm.title)) return undefined;
    const entry: InboxEntry = { type: "done", id: fm.id, path: fm.path ?? "", title: fm.title ?? "" };
    if (block) entry.block = block;
    if (/^\d+$/.test(fm.line ?? "")) entry.line = Number(fm.line);
    if (isValidDate(fm.occurrence ?? "")) entry.occurrence = fm.occurrence;
    return entry;
  }
  return undefined;
}

/** The task's first line with a block id (`^pxa-…`) so it is only ever added once. */
export function withBlockId(lines: string[], id: string): string[] {
  const [first, ...rest] = lines;
  const tagged = /\s\^[\w-]+\s*$/.test(first) ? first : `${first.trimEnd()} ^${id}`;
  return [tagged, ...rest];
}

/** Whether a note already holds the task with this id. */
export function hasBlockId(text: string, id: string): boolean {
  return new RegExp(`\\s\\^${id.replace(/[-]/g, "\\-")}\\s*$`, "m").test(text);
}
