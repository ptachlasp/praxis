import { isValidDate } from "../task/datetime";
import { isClosed } from "../task/types";
import { DEFAULT_STATUSES, ProjectStatusDef, resolveStatus } from "./statuses";
import { markSequences } from "./sequence";
import { DEFAULT_PROJECT_TAG } from "./projectTemplate";
import { BuildOptions, IndexedTask, Model, NoteInput, Project } from "./types";

/** The name to show for a project: its `title` property, or else the note name. */
export function displayName(p: Project): string {
  return p.title ?? p.name;
}

/** Frontmatter lookup that ignores case, spaces, hyphens and underscores, as ITM does. */
function prop(fm: Record<string, unknown> | undefined, ...names: string[]): unknown {
  if (!fm) return undefined;
  const wanted = new Set(names.map(norm));
  for (const [k, v] of Object.entries(fm)) if (wanted.has(norm(k))) return v;
  return undefined;
}
const norm = (s: string) => s.toLowerCase().replace(/[\s_-]/g, "");

function asList(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x) => x !== null && x !== undefined).map(String);
  if (typeof v === "string") return [v];
  if (typeof v === "number") return [String(v)];
  return [];
}

function asText(v: unknown): string | undefined {
  const list = asList(v);
  const s = list.join("\n").trim();
  return s || undefined;
}

function asDate(v: unknown): string | undefined {
  if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const s = asText(v);
  if (!s) return undefined;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(s.replace(/^\[\[|\]\]$/g, ""));
  return m && isValidDate(m[1]) ? m[1] : undefined;
}

/** A project's status id from its `status:` text, using your status list. Missing or unknown counts as the default. */
export function normaliseStatus(v: unknown, statuses: ProjectStatusDef[] = DEFAULT_STATUSES): string {
  return resolveStatus(asText(v), statuses);
}

/** Whether a note is a project: it has the project tag, or one inside it such as `project/home`. */
export function isProjectNote(fm: Record<string, unknown> | undefined, tag = DEFAULT_PROJECT_TAG): boolean {
  const tags = prop(fm, "tags", "tag");
  const list = Array.isArray(tags) ? tags.map(String) : typeof tags === "string" ? tags.split(/[,\s]+/) : [];
  const wanted = tag.toLowerCase();
  return list.map((t) => t.trim().replace(/^#/, "").toLowerCase()).some((t) => t === wanted || t.startsWith(`${wanted}/`));
}

const linkTarget = (s: string) => {
  const m = /^\s*\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]\s*$/.exec(s);
  return m ? m[1].trim() : undefined;
};

function readProject(note: NoteInput, opts: BuildOptions): Project {
  const fm = note.frontmatter;
  // `short` may hold one name or a list; the first is the one shown on pills.
  const shorts = asList(prop(fm, "short"))
    .flatMap((s) => s.split(/[,\s]+/))
    .map((s) => s.replace(/^\+/, "").trim())
    .filter((s) => /^\p{L}[\p{L}\p{N}_-]*$/u.test(s));
  const parent = asText(prop(fm, "parent"));
  const parentTarget = parent ? (linkTarget(parent) ?? parent) : undefined;
  return {
    path: note.path,
    name: note.basename,
    title: asText(prop(fm, "title")),
    short: shorts[0],
    shorts: [...new Set(shorts)],
    status: normaliseStatus(prop(fm, "status"), opts.statuses),
    statusText: asText(prop(fm, "status")),
    colour: asText(prop(fm, "colour", "color")),
    deadline: asDate(prop(fm, "deadline")),
    start: asDate(prop(fm, "date", "start date", "start", "scheduled date")),
    end: asDate(prop(fm, "end date", "end")),
    parentPath: parentTarget ? opts.resolveLink(parentTarget, note.path) : undefined,
    description: asText(prop(fm, "description")),
    group: asText(prop(fm, "group", "project group"))?.split("\n")[0].trim() || undefined,
    icon: asText(prop(fm, "icon"))?.split("\n")[0].trim() || undefined,
    stamp: asText(prop(fm, "stamp"))?.split("\n")[0].trim() || undefined,
    duplicateShort: false,
  };
}

function planRange(note: NoteInput, planHeading: string): [number, number] | undefined {
  const wanted = planHeading.trim().toLowerCase();
  const idx = note.headings.findIndex((h) => h.text.trim().toLowerCase() === wanted);
  if (idx < 0) return undefined;
  const plan = note.headings[idx];
  const next = note.headings.slice(idx + 1).find((h) => h.level <= plan.level);
  return [plan.line, next ? next.line : Number.MAX_SAFE_INTEGER];
}

function headingAbove(note: NoteInput, line: number): string | undefined {
  let found: string | undefined;
  for (const h of note.headings) {
    if (h.line < line) found = h.text;
    else break;
  }
  return found;
}

/** Builds the full model from the notes. Pure: no Obsidian calls. */
export function buildModel(notes: NoteInput[], opts: BuildOptions): Model {
  const projects = new Map<string, Project>();
  for (const note of notes) if (isProjectNote(note.frontmatter, opts.projectTag)) projects.set(note.path, readProject(note, opts));

  const byShort = new Map<string, Project[]>();
  for (const p of [...projects.values()].sort((a, b) => a.path.localeCompare(b.path))) {
    for (const short of p.shorts) {
      const key = short.toLowerCase();
      const list = byShort.get(key) ?? [];
      if (!list.includes(p)) list.push(p);
      byShort.set(key, list);
    }
  }
  for (const list of byShort.values()) if (list.length > 1) list.forEach((p) => (p.duplicateShort = true));

  const byBasename = new Map<string, Project>();
  for (const p of projects.values()) {
    byBasename.set(p.name.toLowerCase(), p);
    if (p.title && !byBasename.has(p.title.toLowerCase())) byBasename.set(p.title.toLowerCase(), p);
  }

  /** A project reference in a note's `project:` property: link, short name or note name. */
  const resolveRef = (ref: string, sourcePath: string): string | undefined => {
    const target = linkTarget(ref);
    if (target) {
      const path = opts.resolveLink(target, sourcePath);
      return path && projects.has(path) ? path : undefined;
    }
    const clean = ref.trim().replace(/^\+/, "").toLowerCase();
    return byShort.get(clean)?.[0]?.path ?? byBasename.get(clean)?.path;
  };

  const excludeTag = opts.excludeTag ? `#${opts.excludeTag.replace(/^#/, "")}`.toLowerCase() : undefined;
  const tasks: IndexedTask[] = [];
  const byId = new Map<string, IndexedTask>();

  for (const note of notes) {
    if (excludeTag && note.tags.some((t) => t.toLowerCase() === excludeTag)) continue;
    const plan = planRange(note, opts.planHeading);
    const noteProject = projects.has(note.path) ? note.path : undefined;
    const propertyProjects = asList(prop(note.frontmatter, "project"))
      .map((r) => resolveRef(r, note.path))
      .filter((p): p is string => !!p);
    const byLine = new Map<number, IndexedTask>();

    for (const raw of [...note.tasks].sort((a, b) => a.line - b.line)) {
      const parent = raw.parentLine >= 0 ? byLine.get(raw.parentLine) : undefined;
      const known: string[] = [];
      const unknown: string[] = [];
      for (const mention of raw.parsed.projects) {
        const match = byShort.get(mention.name.toLowerCase())?.[0];
        if (match) {
          if (!known.includes(match.path)) known.push(match.path);
        } else if (!unknown.includes(mention.name)) {
          unknown.push(mention.name);
        }
      }
      let projectPaths: string[];
      let projectSource: IndexedTask["projectSource"];
      if (known.length) [projectPaths, projectSource] = [known, "marker"];
      else if (noteProject) [projectPaths, projectSource] = [[noteProject], "note"];
      else if (propertyProjects.length) [projectPaths, projectSource] = [unique(propertyProjects), "property"];
      else if (parent?.projectPaths.length) [projectPaths, projectSource] = [parent.projectPaths, "parent"];
      else [projectPaths, projectSource] = [[], "none"];

      const task: IndexedTask = {
        ...raw.parsed,
        id: `${note.path}:${raw.line}`,
        path: note.path,
        basename: note.basename,
        lineNo: raw.line,
        heading: headingAbove(note, raw.line),
        inPlan: !!plan && raw.line > plan[0] && raw.line < plan[1],
        parentId: parent?.id,
        childIds: [],
        depth: parent ? parent.depth + 1 : 0,
        projectPaths,
        projectSource,
        unknownProjects: unknown,
        noteTags: note.tags,
      };
      const noteText = [raw.parsed.note, raw.noteBlock?.text].filter((x) => x?.trim()).join("\n");
      if (noteText) task.note = noteText;
      else delete task.note;
      if (raw.noteBlock) task.noteBlock = raw.noteBlock;
      if (parent) parent.childIds.push(task.id);
      byLine.set(raw.line, task);
      tasks.push(task);
      byId.set(task.id, task);
    }
  }

  markSequences(tasks, byId);

  const projectTasks = new Map<string, IndexedTask[]>();
  for (const p of projects.keys()) projectTasks.set(p, []);
  for (const t of tasks) for (const p of t.projectPaths) projectTasks.get(p)?.push(t);
  const projectOrder = new Map<string, number>();
  for (const [path, list] of projectTasks) {
    list.sort((a, b) => compareForProject(a, b, path));
    list.forEach((t, i) => {
      if (t.projectPaths[0] === path) projectOrder.set(t.id, i);
    });
  }

  return { tasks, byId, projects, byShort, projectTasks, projectOrder, statuses: opts.statuses ?? DEFAULT_STATUSES };
}

function unique<T>(list: T[]): T[] {
  return [...new Set(list)];
}

/**
 * Next-step order: open tasks before closed ones; dated tasks by date and start time
 * (timed before untimed on the same day); then undated tasks in the project note's
 * plan section in line order; then other undated tasks by note and line.
 */
export function compareForProject(a: IndexedTask, b: IndexedTask, projectPath: string): number {
  const ca = isClosed(a.status) ? 1 : 0;
  const cb = isClosed(b.status) ? 1 : 0;
  if (ca !== cb) return ca - cb;
  const da = a.scheduled?.date;
  const db = b.scheduled?.date;
  if (da && db) {
    if (da !== db) return da < db ? -1 : 1;
    const ta = a.scheduled?.start ?? "99:99";
    const tb = b.scheduled?.start ?? "99:99";
    if (ta !== tb) return ta < tb ? -1 : 1;
  } else if (da || db) {
    return da ? -1 : 1;
  } else {
    const pa = a.path === projectPath && a.inPlan ? 0 : a.path === projectPath ? 1 : 2;
    const pb = b.path === projectPath && b.inPlan ? 0 : b.path === projectPath ? 1 : 2;
    if (pa !== pb) return pa - pb;
  }
  if (a.path !== b.path) return a.path.localeCompare(b.path);
  return a.lineNo - b.lineNo;
}

