/**
 * Home-screen list widgets for the phone app (0.8.7). Each widget's query lives in its own note in
 * `Praxis/widgets/`, written by the app:
 *
 *   ---
 *   praxis: widget
 *   id: w-k3j9x0a1b2
 *   title: "Today"
 *   ---
 *   ```praxis
 *   not done
 *   happening today
 *   ```
 *
 * Praxis runs the query with its own engine and puts the results in the reminders note, where the
 * widget reads them. Pure.
 */
import { displayName } from "../model/build";
import { IndexedTask, Model } from "../model/types";
import { isClosed } from "../task/types";
import { parseQuery, runQuery } from "./query";

export interface WidgetFile {
  id: string;
  title: string;
  query: string;
}

/** Most rows a widget gets (the widget scrolls; more would only bloat the note). */
export const WIDGET_MAX = 60;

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

/** Reads a widget note, or undefined if it isn't one. */
export function readWidgetFile(text: string): WidgetFile | undefined {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text.replace(/^\ufeff/, ""));
  if (!m) return undefined;
  const fm: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z]+):\s*(.*)$/.exec(line);
    if (kv) fm[kv[1].toLowerCase()] = value(kv[2]);
  }
  if (fm.praxis !== "widget" || !/^[\w-]+$/.test(fm.id ?? "")) return undefined;
  const block = /```praxis[^\n]*\n([\s\S]*?)```/.exec(m[2]);
  const query = (block ? block[1] : m[2]).trim();
  return { id: fm.id, title: fm.title ?? "", query };
}

export interface WidgetRow {
  title: string;
  /** "YYYY-MM-DD" */
  date?: string;
  time?: string;
  endDate?: string;
  deadline?: string;
  project?: string;
  colour?: string;
  overdue?: boolean;
  done?: boolean;
  priority?: number;
  path: string;
  line: number;
  block?: string;
}

export interface WidgetResult {
  title: string;
  query: string;
  /** The day the query was run on, for "as of". */
  asOf: string;
  groups: { heading?: string; rows: WidgetRow[] }[];
  /** How many matched, before the limit. */
  matched: number;
  error?: string;
}

/** A task's title as plain words: links and markup reduced to their text. */
export function plainTitle(title: string): string {
  return title
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|~~|==|`)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function row(t: IndexedTask, model: Model, today: string): WidgetRow {
  const p = t.projectPaths[0] ? model.projects.get(t.projectPaths[0]) : undefined;
  const r: WidgetRow = { title: plainTitle(t.title), path: t.path, line: t.lineNo };
  if (t.scheduled) {
    r.date = t.scheduled.date;
    if (t.scheduled.start) r.time = t.scheduled.start;
    if (t.scheduled.endDate) r.endDate = t.scheduled.endDate;
  }
  if (t.deadline) r.deadline = t.deadline.date;
  if (p) {
    r.project = p.shorts[0] ?? displayName(p);
    if (p.colour) r.colour = p.colour;
  }
  const end = t.deadline?.date ?? t.scheduled?.endDate ?? t.scheduled?.date;
  if (!isClosed(t.status) && end && end < today) r.overdue = true;
  if (isClosed(t.status)) r.done = true;
  if (t.priority) r.priority = t.priority;
  if (t.blockId) r.block = t.blockId;
  return r;
}

/** Runs a widget's query as a praxis block would. */
export function runWidget(w: WidgetFile, model: Model, today: string, path?: string): WidgetResult {
  const ctx = { today, model, queryPath: path };
  const base: WidgetResult = { title: w.title, query: w.query, asOf: today, groups: [], matched: 0 };
  if (!w.query) return { ...base, error: "No query yet." };
  try {
    const q = parseQuery(w.query, ctx);
    if (q.errors.length) return { ...base, error: q.errors.map((e) => `${e.line}: ${e.message}`).join("\n") };
    // Steps waiting on an earlier one stay off the phone's lists (0.8.11).
    const res = runQuery(q, model.tasks.filter((t) => t.step?.state !== "waiting"), ctx);
    let left = WIDGET_MAX;
    const groups: WidgetResult["groups"] = [];
    for (const g of res.groups) {
      if (left <= 0) break;
      const rows = g.tasks.slice(0, left).map((t) => row(t, model, today));
      left -= rows.length;
      const heading = g.headings.filter(Boolean).join(" · ");
      groups.push(heading ? { heading, rows } : { rows });
    }
    return { ...base, groups, matched: res.matched };
  } catch (e) {
    return { ...base, error: String((e as Error)?.message ?? e) };
  }
}
