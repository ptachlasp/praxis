import { parseTaskLine } from "../task/parse";
import { DEFAULT_PROJECT_TAG } from "./projectTemplate";
import { Model } from "./types";

export const SHORT_RX = /^\p{L}[\p{L}\p{N}_-]*$/u;

export function isValidShort(s: string): boolean {
  return SHORT_RX.test(s);
}

/** A short name suggested from a title: its first word, or first two words, or the first word with a number. */
export function suggestShort(title: string, taken: (s: string) => boolean): string {
  const words = title
    .replace(/\([^)]*\)/g, " ")
    .replace(/['’]s\b/gi, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => /^\p{L}/u.test(w));
  if (!words.length) return "";
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
  const candidates = [cap(words[0]), words.length > 1 ? cap(words[0]) + cap(words[1]) : ""].filter(Boolean);
  for (const c of candidates) if (!taken(c)) return c;
  for (let i = 2; i < 100; i++) if (!taken(`${cap(words[0])}${i}`)) return `${cap(words[0])}${i}`;
  return cap(words[0]);
}

/** Up to two initials from a project's name, for a stamp without an icon ("(Project) Reading group" → "RG"). */
export function projectInitials(name: string): string {
  const words = name
    .replace(/\([^)]*\)/g, " ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return words.slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
}

/** Done and total among a project's tasks (cancelled ones left out), for its progress bar. */
export function projectProgress(tasks: { status: string }[]): { done: number; total: number } {
  const counted = tasks.filter((t) => t.status !== "cancelled");
  return { done: counted.filter((t) => t.status === "done").length, total: counted.length };
}

/** A file name from the pattern, e.g. "(Project) {title}", without characters notes can't use. */
export function projectFileName(pattern: string, title: string): string {
  const name = (pattern.includes("{title}") ? pattern : "{title}").replace(/\{title\}/g, title.trim());
  return name.replace(/[\\/:*?"<>|#^[\]]/g, "-").replace(/\s+/g, " ").trim();
}

export interface NewProject {
  title: string;
  short: string;
  /** The status's name, as written in the note. */
  status: string;
  colour?: string;
  deadline?: string;
  description?: string;
  group?: string;
  icon?: string;
  /** A stamp style other than Standard. */
  stamp?: string;
}

const yamlString = (s: string) => (/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(s) ? s : JSON.stringify(s));

/** The text of a new project note: properties, a heading and the plan section. */
export function projectNoteContent(p: NewProject, planHeading: string, tag = DEFAULT_PROJECT_TAG): string {
  const lines = ["---", "tags:", `  - ${tag}`, `title: ${yamlString(p.title)}`, `short: ${p.short}`, `status: ${yamlString(p.status)}`];
  if (p.colour) lines.push(`colour: ${yamlString(p.colour)}`);
  if (p.group) lines.push(`group: ${yamlString(p.group)}`);
  if (p.icon) lines.push(`icon: ${JSON.stringify(p.icon)}`);
  if (p.stamp) lines.push(`stamp: ${p.stamp}`);
  if (p.deadline) lines.push(`deadline: ${p.deadline}`);
  if (p.description) lines.push(`description: ${yamlString(p.description)}`);
  lines.push("---", "", `# ${p.title}`, "", `## ${planHeading}`, "", "");
  return lines.join("\n");
}

/** Adds a short name to a project's properties, keeping any it already has. */
export function addShort(frontmatter: Record<string, unknown>, short: string): void {
  const key = Object.keys(frontmatter).find((k) => k.toLowerCase() === "short") ?? "short";
  const current = frontmatter[key];
  const list = Array.isArray(current)
    ? current.map(String)
    : typeof current === "string" && current.trim()
      ? current.split(/[,\s]+/).filter(Boolean)
      : [];
  if (list.some((s) => s.replace(/^\+/, "").toLowerCase() === short.toLowerCase())) return;
  frontmatter[key] = list.length ? [...list, short] : short;
}

/** +markers in a task line that no project answers to (and that you haven't asked to ignore). */
export function unknownShorts(line: string, model: Model, ignored: string[]): string[] {
  const task = parseTaskLine(line);
  if (!task) return [];
  const skip = new Set(ignored.map((s) => s.toLowerCase()));
  const out: string[] = [];
  for (const m of task.projects) {
    const key = m.name.toLowerCase();
    if (model.byShort.has(key) || skip.has(key) || out.some((o) => o.toLowerCase() === key)) continue;
    out.push(m.name);
  }
  return out;
}

/** The most tasks shown as one progress mark each on a project card; past that, a smooth bar (0.8.16). */
export const MAX_MARKS = 40;

/** One mark per task, done ones first; null when there are none, or too many to tell apart. */
export function progressMarks(done: number, total: number): boolean[] | null {
  if (total < 1 || total > MAX_MARKS) return null;
  return Array.from({ length: total }, (_, i) => i < done);
}
