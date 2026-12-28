/**
 * Daily note templates, the pure part: Obsidian's own {{…}} variables, spotting Templater code,
 * and finding Templater's template for a new note (by folder, or by file name).
 */

/** A small slice of moment: enough to format a date and step it. */
export interface DayLike {
  format(f: string): string;
  clone(): DayLike;
  add(n: number, unit: string): DayLike;
}

export interface DailyTemplateFormats {
  /** How a bare {{date}} is written (the Templates plugin's setting, else the daily note's format). */
  date: string;
  /** How a bare {{time}} is written. */
  time: string;
  /** The daily note's own format, for {{yesterday}} and {{tomorrow}}. */
  daily: string;
}

const UNITS: Record<string, string> = { y: "years", q: "quarters", m: "months", w: "weeks", d: "days", h: "hours", s: "seconds" };

/**
 * Fills Obsidian's template variables: {{title}}, {{date}}, {{time}}, {{date:FORMAT}}, {{time:FORMAT}},
 * offsets such as {{date+1d:FORMAT}}, and {{yesterday}} / {{tomorrow}}. Anything else is left as written,
 * Templater's <% … %> included.
 */
export function fillDailyTemplate(text: string, day: DayLike, now: DayLike, title: string, formats: DailyTemplateFormats): string {
  return text
    .replace(/\{\{\s*title\s*\}\}/gi, title)
    .replace(/\{\{\s*yesterday\s*\}\}/gi, () => day.clone().add(-1, "days").format(formats.daily))
    .replace(/\{\{\s*tomorrow\s*\}\}/gi, () => day.clone().add(1, "days").format(formats.daily))
    .replace(/\{\{\s*(date|time)\s*(?:([+-]\d+)\s*([yqmwdhs]))?\s*(?::([^}]+?))?\s*\}\}/gi, (_all, kind: string, n?: string, unit?: string, format?: string) => {
      const isDate = kind.toLowerCase() === "date";
      // {{date}} is the note's day; {{time}} is now, on the note's day when a format asks for the date.
      let at = isDate ? day.clone() : now.clone();
      if (n && unit) at = at.add(Number(n), UNITS[unit.toLowerCase()]);
      return at.format(format?.trim() || (isDate ? formats.date : formats.time));
    });
}

/** True when the text has Templater commands in it. */
export function hasTemplaterCode(text: string): boolean {
  return /<%[\s\S]*?%>/.test(text);
}

export interface FolderTemplate {
  folder?: string;
  template?: string;
}

export interface FileTemplate {
  regex?: string;
  template?: string;
}

const clean = (p: string) => p.trim().replace(/^\/+|\/+$/g, "");

/**
 * Templater's folder templates: the deepest listed folder holding the note wins; "/" covers the whole vault.
 * Returns the template's path, or undefined.
 */
export function folderTemplateFor(notePath: string, list: FolderTemplate[] | undefined): string | undefined {
  if (!list?.length) return undefined;
  let dir = notePath.includes("/") ? notePath.slice(0, notePath.lastIndexOf("/")) : "";
  for (;;) {
    const hit = list.find((e) => e.folder !== undefined && e.template && (clean(e.folder) === dir || (dir === "" && e.folder.trim() === "/")));
    if (hit?.template) return hit.template;
    if (dir === "") return undefined;
    dir = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
  }
}

/** Templater's file regex templates: the first pattern matching the note's path wins. */
export function fileTemplateFor(notePath: string, list: FileTemplate[] | undefined): string | undefined {
  for (const e of list ?? []) {
    if (!e.regex || !e.template) continue;
    try {
      if (new RegExp(e.regex).test(notePath)) return e.template;
    } catch {
      // A broken pattern in Templater's settings matches nothing.
    }
  }
  return undefined;
}

/** A template path as written in settings, with ".md" added when missing. */
export function templateNotePath(setting: string): string {
  const p = clean(setting);
  return /\.md$/i.test(p) ? p : `${p}.md`;
}
