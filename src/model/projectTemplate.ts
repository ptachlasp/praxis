/**
 * New projects can start from a note in the user's templates folder. The template is filled in
 * with the details from the New project window; Praxis then sets the project's properties
 * itself, so the template only needs to say what else the note should contain.
 */

/** The tag that makes a note a project, unless the settings say otherwise. */
export const DEFAULT_PROJECT_TAG = "project";

export const TEMPLATE_NAME = "Praxis project.md";

export interface TemplateValues {
  title: string;
  short: string;
  status: string;
  deadline?: string;
  description?: string;
  colour?: string;
  group?: string;
}

/**
 * The template made by the Create template button. It has no properties: Praxis adds them when
 * it makes a project (any the template does have are kept, and those it sets are filled in).
 */
export function defaultProjectTemplate(planHeading: string): string {
  return ["# {{title}}", "", "{{description}}", "", `## ${planHeading}`, "", ""].join("\n");
}

/**
 * Fills {{title}}, {{short}}, {{status}}, {{group}}, {{deadline}}, {{description}}, {{colour}}, {{date}} and
 * {{time}} (also {{date:FORMAT}} and {{time:FORMAT}}, as in Obsidian's own templates). Anything
 * else, such as Templater code, is left as it is.
 */
export function fillProjectTemplate(text: string, v: TemplateValues, formatNow: (format: string) => string): string {
  const values: Record<string, string> = {
    title: v.title,
    short: v.short,
    status: v.status,
    deadline: v.deadline ?? "",
    description: v.description ?? "",
    colour: v.colour ?? "",
    color: v.colour ?? "",
    group: v.group ?? "",
  };
  return text.replace(/\{\{\s*([A-Za-z]+)\s*(?::\s*([^}]*?)\s*)?\}\}/g, (m, key: string, format?: string) => {
    const k = key.toLowerCase();
    if (k === "date") return formatNow(format || "YYYY-MM-DD");
    if (k === "time") return formatNow(format || "HH:mm");
    return k in values && format === undefined ? values[k] : m;
  });
}

/** The template's path: the setting if given, otherwise "Praxis project.md" in the templates folder. */
export function projectTemplatePath(setting: string, templatesFolder: string): string {
  const s = setting.trim().replace(/^\/+/, "");
  if (s) return /\.md$/i.test(s) ? s : `${s}.md`;
  const folder = templatesFolder.trim().replace(/^\/+|\/+$/g, "") || "Templates";
  return `${folder}/${TEMPLATE_NAME}`;
}

/** Makes sure the tags include the project tag (keeping whatever else is there). */
export function addProjectTag(fm: Record<string, unknown>, tag = DEFAULT_PROJECT_TAG): void {
  const key = Object.keys(fm).find((k) => k.toLowerCase() === "tags" || k.toLowerCase() === "tag") ?? "tags";
  const cur = fm[key];
  const list = Array.isArray(cur) ? cur.map(String) : typeof cur === "string" && cur.trim() ? cur.split(/[,\s]+/).filter(Boolean) : [];
  if (!list.some((t) => t.replace(/^#/, "").toLowerCase() === tag.toLowerCase())) list.unshift(tag);
  fm[key] = list;
}

/**
 * The folders whose notes are templates (0.8.17): the ones set in Obsidian's Templates and in
 * Templater, and the project template's own folder when its name says it holds templates. A project
 * template kept elsewhere, say beside the projects, must not hide that whole folder, and the top of
 * the vault is never skipped. Folders inside another one listed are left out.
 */
export function skippedTemplateFolders(templatePath: string, set: (string | undefined)[]): string[] {
  const clean = (f: string | undefined) => (f ?? "").trim().replace(/^\/+|\/+$/g, "");
  const own = templatePath.includes("/") ? templatePath.slice(0, templatePath.lastIndexOf("/")) : "";
  const named = /templat/i.test(own.slice(own.lastIndexOf("/") + 1)) ? own : "";
  const all = [...new Set([named, ...set].map(clean).filter(Boolean))];
  return all.filter((f) => !all.some((g) => g !== f && isInFolder(f, [g])));
}

/** Whether a path is somewhere inside one of these folders. */
export function isInFolder(path: string, folders: string[]): boolean {
  return folders.some((f) => path.startsWith(`${f}/`));
}
