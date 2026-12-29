import { displayName } from "../model/build";
import { insertLine } from "../model/insert";
import { suggestShort } from "../model/projectNote";
import { Model, Project } from "../model/types";
import { TASK_LINE } from "../task/parse";
import { subtreeLength } from "../undo/lines";

/**
 * Planning the move from ITM: each hub note (a project note without a short name) is merged
 * into the Praxis project it belongs to, kept as a project of its own, or skipped. Pure: the
 * result describes every change so it can be shown before anything is written.
 */

export type HubAction = { kind: "merge"; into: string; description: "project" | "hub" | "both" } | { kind: "keep"; short: string } | { kind: "skip" };

export interface Hub {
  project: Project;
  /** Task lines in the hub note (top-level tasks with what's indented under them). */
  taskLines: number;
  tasks: number;
  /** The suggested Praxis project to merge into, if one matches well enough. */
  suggestion?: string;
}

/** Changes to a note's properties, applied with Obsidian's own frontmatter editor. */
export interface FrontmatterPatch {
  set?: Record<string, string | string[]>;
  /** Short names to add to the `short` list. */
  addShorts?: string[];
  removeTags?: string[];
  addTags?: string[];
  /** `project:` references to rewrite: old note path → new link text. */
  projectRefs?: { from: string[]; to: string };
}

export interface NoteChange {
  path: string;
  /** New body text (whole note), if the text changes. */
  text?: string;
  frontmatter?: FrontmatterPatch;
  /** Plain-language lines for the review. */
  summary: string[];
  /** Line-level before/after pairs for the review. */
  lines?: { before: string; after: string }[];
}

export interface Move {
  from: string;
  to: string;
}

export interface MigrationPlan {
  changes: NoteChange[];
  moves: Move[];
}

const STOP = new Set(["tasks", "task", "project", "projects", "the", "a", "an", "of", "on", "for", "and", "to", "in", "itm", "hub", "notes"]);
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1 && !STOP.has(w));

/** How well a hub's name matches a project (0–1): the share of the hub's words found in the project's names. */
export function matchScore(hub: Project, p: Project): number {
  const h = new Set(words(`${hub.name} ${hub.title ?? ""}`));
  if (!h.size) return 0;
  const target = new Set(words(`${p.name} ${p.title ?? ""} ${p.shorts.join(" ")}`));
  let hit = 0;
  for (const w of h) if (target.has(w)) hit++;
  return hit / h.size;
}

/** Top-level task blocks in a note's text: [start line, number of lines]. Skips code blocks and properties. */
export function taskBlocks(text: string): [number, number][] {
  const lines = text.split(/\r?\n/);
  const out: [number, number][] = [];
  let i = 0;
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) i = end + 1;
  }
  let fence: string | null = null;
  for (; i < lines.length; i++) {
    const l = lines[i];
    const f = /^\s*(`{3,}|~{3,})/.exec(l);
    if (f) {
      if (!fence) fence = f[1];
      else if (l.trim().startsWith(fence)) fence = null;
      continue;
    }
    if (fence) continue;
    if (!TASK_LINE.test(l)) continue;
    const n = subtreeLength(lines, i);
    out.push([i, n]);
    i += n - 1;
  }
  return out;
}

/** Hub notes: projects without a short name (ITM's project notes), with a suggested Praxis project to merge into. */
export function findHubs(model: Model, texts: Map<string, string>, projectFolder = ""): Hub[] {
  const all = [...model.projects.values()];
  const masters = all.filter((p) => p.shorts.length > 0);
  const hubs = all.filter((p) => p.shorts.length === 0 && (!projectFolder || p.path.startsWith(projectFolder.replace(/\/?$/, "/"))));
  return hubs
    .map((p) => {
      const blocks = taskBlocks(texts.get(p.path) ?? "");
      const ranked = masters.map((m) => ({ m, s: matchScore(p, m) })).sort((a, b) => b.s - a.s);
      const best = ranked[0] && ranked[0].s >= 0.5 && (!ranked[1] || ranked[1].s < ranked[0].s) ? ranked[0].m.path : undefined;
      return { project: p, taskLines: blocks.reduce((n, [, len]) => n + len, 0), tasks: blocks.length, suggestion: best };
    })
    .sort((a, b) => displayName(a.project).localeCompare(displayName(b.project)));
}

/** The default choice for a hub: merge into its suggested project, or keep it with a suggested short name. */
export function defaultAction(hub: Hub, model: Model): HubAction {
  if (hub.suggestion) return { kind: "merge", into: hub.suggestion, description: "project" };
  return { kind: "keep", short: suggestShort(hub.project.title ?? hub.project.name, (s) => model.byShort.has(s.toLowerCase())) };
}

const linkName = (path: string) => path.replace(/\.md$/, "").split("/").pop()!;

/**
 * Plans the whole ITM migration. `texts` holds every note's current text; `notesFrontmatter`
 * each note's properties (for `project:` references).
 */
export function planItmMigration(
  model: Model,
  texts: Map<string, string>,
  frontmatter: Map<string, Record<string, unknown>>,
  hubs: Hub[],
  choices: Map<string, HubAction>,
  opts: { planHeading: string; projectTag?: string; archiveFolder: string; resolveLink: (target: string, from: string) => string | undefined },
): MigrationPlan {
  const changes = new Map<string, NoteChange>();
  const change = (path: string): NoteChange => {
    let c = changes.get(path);
    if (!c) {
      c = { path, summary: [] };
      changes.set(path, c);
    }
    return c;
  };
  const textOf = (path: string) => changes.get(path)?.text ?? texts.get(path) ?? "";
  const moves: Move[] = [];
  const mergedInto = new Map<string, Project>();

  for (const hub of hubs) {
    const action = choices.get(hub.project.path) ?? { kind: "skip" };
    const h = hub.project;
    if (action.kind === "skip") continue;
    if (action.kind === "keep") {
      if (action.short && !h.shorts.length) {
        const c = change(h.path);
        c.frontmatter = { ...c.frontmatter, addShorts: [action.short] };
        c.summary.push(`Gets the short name +${action.short}, so it's a Praxis project in its own right`);
      }
      continue;
    }
    const p = model.projects.get(action.into);
    if (!p || p.path === h.path) continue;
    mergedInto.set(h.path, p);

    // 1. Move the hub's tasks (with what's indented under them) into the project's plan section.
    const hubText = textOf(h.path);
    const lines = hubText.split(/\r?\n/);
    const blocks = taskBlocks(hubText);
    const moved: string[] = [];
    for (const [start, len] of blocks) moved.push(...lines.slice(start, start + len));
    if (moved.length) {
      const keep = lines.filter((_, i) => !blocks.some(([s, n]) => i >= s && i < s + n));
      const hc = change(h.path);
      hc.text = keep.join(hubText.includes("\r\n") ? "\r\n" : "\n");
      hc.summary.push(`${blocks.length} task${blocks.length === 1 ? "" : "s"} moved out to ${displayName(p)}`);
      let target = textOf(p.path);
      // Hub tasks keep their own indentation relative to each other.
      for (const l of moved) target = insertLine(target, l, opts.planHeading);
      const pc = change(p.path);
      pc.text = target;
      pc.summary.push(`${blocks.length} task${blocks.length === 1 ? "" : "s"} from ${h.name} added under ## ${opts.planHeading}`);
      pc.lines = [...(pc.lines ?? []), ...moved.map((l) => ({ before: "", after: l }))];
    }

    // 2. Properties the project doesn't have yet come over from the hub; the description as chosen.
    const set: Record<string, string> = {};
    if (h.description && h.description !== p.description) {
      if (!p.description || action.description === "hub") set.description = h.description;
      else if (action.description === "both") set.description = `${p.description} ${h.description}`;
    }
    if (h.colour && !p.colour) set.colour = h.colour;
    if (h.deadline && !p.deadline) set.deadline = h.deadline;
    if (Object.keys(set).length) {
      const pc = change(p.path);
      pc.frontmatter = { ...pc.frontmatter, set: { ...pc.frontmatter?.set, ...set } };
      for (const [k, v] of Object.entries(set)) pc.summary.push(`${k} set to "${v}" (from the hub)`);
    }

    // 3. The hub is archived: moved, and no longer tagged as a project.
    const hc = change(h.path);
    hc.frontmatter = { ...hc.frontmatter, removeTags: ["project", ...(opts.projectTag ? [opts.projectTag] : [])], addTags: ["itm-hub"], set: { ...hc.frontmatter?.set, "merged-into": `[[${linkName(p.path)}]]` } };
    const folder = opts.archiveFolder.replace(/\/+$/, "");
    const to = `${folder}/${h.path.split("/").pop()}`;
    moves.push({ from: h.path, to });
    hc.summary.push(`Archived to ${to} (no longer a project; nothing deleted)`);
  }

  if (mergedInto.size) {
    // 4. Elsewhere: `project:` properties and ITM ~[[destinations]] pointing at a merged hub.
    for (const [path, fm] of frontmatter) {
      if (mergedInto.has(path)) continue;
      const refs = ([] as unknown[]).concat(fm.project ?? fm.Project ?? []).map(String);
      for (const ref of refs) {
        const target = /\[\[([^\]|#]+)/.exec(ref)?.[1] ?? ref.trim();
        const resolved = opts.resolveLink(target, path);
        const p = resolved ? mergedInto.get(resolved) : undefined;
        if (!p) continue;
        const c = change(path);
        const prev = c.frontmatter?.projectRefs;
        c.frontmatter = { ...c.frontmatter, projectRefs: { from: [...(prev?.from ?? []), resolved!], to: `[[${linkName(p.path)}]]` } };
        c.summary.push(`project: ${ref} → [[${linkName(p.path)}]]`);
      }
    }
    for (const [path] of texts) {
      if (mergedInto.has(path)) continue;
      const text = textOf(path);
      if (!text.includes("~[[")) continue;
      const pairs: { before: string; after: string }[] = [];
      const out = text.split(/\r?\n/).map((l) => {
        if (!TASK_LINE.test(l)) return l;
        const next = l.replace(/~\[\[([^\]|#]+)(#[^\]|]*)?(\|[^\]]*)?\]\]/g, (all, target: string) => {
          const resolved = opts.resolveLink(target, path);
          const p = resolved ? mergedInto.get(resolved) : undefined;
          return p ? `~[[${linkName(p.path)}]]` : all;
        });
        if (next !== l) pairs.push({ before: l, after: next });
        return next;
      });
      if (pairs.length) {
        const c = change(path);
        c.text = out.join(text.includes("\r\n") ? "\r\n" : "\n");
        c.lines = [...(c.lines ?? []), ...pairs];
        c.summary.push(pairs.length === 1 ? "1 task's ~[[move-to]] link now points to the project" : `${pairs.length} tasks' ~[[move-to]] links now point to the project`);
      }
    }
  }

  return { changes: [...changes.values()], moves };
}

/** Applies a frontmatter patch to a properties object (as Obsidian's processFrontMatter hands it over). */
export function patchFrontmatter(fm: Record<string, unknown>, patch: FrontmatterPatch, resolve?: (ref: string) => string | undefined): void {
  for (const [k, v] of Object.entries(patch.set ?? {})) fm[k] = v;
  if (patch.removeTags?.length || patch.addTags?.length) {
    const key = Object.keys(fm).find((k) => k.toLowerCase() === "tags") ?? "tags";
    const cur = ([] as unknown[]).concat(fm[key] ?? []).flatMap((t) => String(t).split(/[,\s]+/)).filter(Boolean);
    const remove = new Set((patch.removeTags ?? []).map((t) => t.toLowerCase()));
    const next = cur.filter((t) => !remove.has(t.replace(/^#/, "").toLowerCase()));
    for (const t of patch.addTags ?? []) if (!next.some((x) => x.replace(/^#/, "").toLowerCase() === t)) next.push(t);
    fm[key] = next;
  }
  if (patch.addShorts?.length) {
    const key = Object.keys(fm).find((k) => k.toLowerCase() === "short") ?? "short";
    const cur = ([] as unknown[]).concat(fm[key] ?? []).map(String).filter(Boolean);
    for (const s of patch.addShorts) if (!cur.some((c) => c.toLowerCase() === s.toLowerCase())) cur.push(s);
    fm[key] = cur.length === 1 ? cur[0] : cur;
  }
  if (patch.projectRefs && resolve) {
    const key = Object.keys(fm).find((k) => k.toLowerCase() === "project") ?? "project";
    const from = new Set(patch.projectRefs.from);
    const rewrite = (ref: unknown) => {
      const r = String(ref);
      const target = /\[\[([^\]|#]+)/.exec(r)?.[1] ?? r.trim();
      const resolved = resolve(target);
      return resolved && from.has(resolved) ? patch.projectRefs!.to : r;
    };
    const cur = fm[key];
    fm[key] = Array.isArray(cur) ? cur.map(rewrite) : rewrite(cur);
  }
}
