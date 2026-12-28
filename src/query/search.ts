import { displayName } from "../model/build";
import { IndexedTask, Model } from "../model/types";
import { isClosed } from "../task/types";

/** Lower case, without accents, so "cafe" finds "Café". */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * What was typed, as terms that must all be found: words, and "phrases in quotes" kept whole.
 * A leading + or # is dropped ("+Survey" and "survey" find the same tasks).
 */
export function searchTerms(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/"([^"]+)"|(\S+)/g)) {
    const raw = m[1] ?? m[2].replace(/^"/, "");
    const term = fold(raw.trim().replace(/^[+#](?=.)/, ""));
    if (term && !out.includes(term)) out.push(term);
  }
  return out;
}

/** The words a task can be found by: its title, its note, its projects (short and full names) and its tags. */
export function searchText(task: IndexedTask, model: Model): { title: string; rest: string } {
  const projects = task.projectPaths
    .map((p) => model.projects.get(p))
    .flatMap((p) => (p ? [displayName(p), ...p.shorts] : []));
  const marks = task.projects.map((m) => m.name);
  return {
    title: fold(task.title),
    rest: fold([task.note ?? "", ...projects, ...marks, ...(task.tags ?? []).map((t) => String(t).replace(/^#/, ""))].join("\n")),
  };
}

export interface SearchResult {
  /** Matching tasks, best first: open before finished, title matches first, then by date. */
  tasks: IndexedTask[];
  /** Finished tasks that matched but were left out. */
  hiddenDone: number;
}

const dateOf = (t: IndexedTask) => t.scheduled?.date ?? t.deadline?.date;

/** Tasks matching every term. Nothing typed finds nothing. */
export function searchTasks(model: Model, text: string, opts: { includeDone?: boolean; today: string }): SearchResult {
  const terms = searchTerms(text);
  if (!terms.length) return { tasks: [], hiddenDone: 0 };
  const scored: { task: IndexedTask; score: number }[] = [];
  let hiddenDone = 0;
  for (const task of model.tasks) {
    const hay = searchText(task, model);
    if (!terms.every((t) => hay.title.includes(t) || hay.rest.includes(t))) continue;
    const closed = isClosed(task.status);
    if (closed && !opts.includeDone) {
      hiddenDone++;
      continue;
    }
    const inTitle = terms.filter((t) => hay.title.includes(t)).length;
    // Open tasks first; then how much of the search is in the title itself, and whether the title starts with it.
    let score = closed ? 0 : 1000;
    score += inTitle === terms.length ? 100 : inTitle ? 50 : 0;
    if (hay.title.startsWith(terms[0])) score += 20;
    scored.push({ task, score });
  }
  const rank = (t: IndexedTask) => {
    const d = dateOf(t);
    // Today and later, soonest first; then overdue, latest first; then undated.
    if (!d) return [2, ""] as const;
    return d >= opts.today ? ([0, d] as const) : ([1, d] as const);
  };
  scored.sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    const [ga, da] = rank(a.task);
    const [gb, db] = rank(b.task);
    if (ga !== gb) return ga - gb;
    if (da !== db) return ga === 1 ? db.localeCompare(da) : da.localeCompare(db);
    return a.task.title.localeCompare(b.task.title) || a.task.id.localeCompare(b.task.id);
  });
  return { tasks: scored.map((s) => s.task), hiddenDone };
}

/** A title cut into pieces, marking the parts that match a term, for highlighting. */
export function highlightParts(title: string, terms: string[]): { text: string; hit: boolean }[] {
  // Fold character by character so positions line up with the title as written.
  const chars = Array.from(title);
  const folded = chars.map((c) => fold(c) || c.toLowerCase());
  const flat = folded.join("");
  const starts: number[] = [];
  let at = 0;
  for (const f of folded) {
    starts.push(at);
    at += f.length;
  }
  const hit = new Array<boolean>(chars.length).fill(false);
  for (const term of terms) {
    if (!term) continue;
    for (let i = flat.indexOf(term); i >= 0; i = flat.indexOf(term, i + term.length)) {
      for (let c = 0; c < chars.length; c++) if (starts[c] < i + term.length && starts[c] + folded[c].length > i) hit[c] = true;
    }
  }
  const out: { text: string; hit: boolean }[] = [];
  chars.forEach((c, i) => {
    const last = out[out.length - 1];
    if (last && last.hit === hit[i]) last.text += c;
    else out.push({ text: c, hit: hit[i] });
  });
  return out;
}
