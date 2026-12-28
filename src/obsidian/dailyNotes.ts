import { App, moment, normalizePath, Notice, TFile } from "obsidian";
import { DayLike, fileTemplateFor, FileTemplate, fillDailyTemplate, folderTemplateFor, FolderTemplate, hasTemplaterCode, templateNotePath } from "../model/dailyTemplate";
import { insertLine } from "../model/insert";

/** Obsidian's copy of moment, typed as the little Praxis uses of it. Now, if nothing is given. */
export const dayOf = moment as unknown as (text?: string, format?: string) => DayLike;

interface DailyConfig {
  folder: string;
  format: string;
  template: string;
}

type Internal = { enabled?: boolean; instance?: { options?: Record<string, unknown> } } | undefined;

const internalPlugin = (app: App, id: string): Internal =>
  (app as unknown as { internalPlugins?: { getPluginById?: (id: string) => Internal } }).internalPlugins?.getPluginById?.(id);

const communityPlugin = (app: App, id: string): Record<string, unknown> | undefined =>
  (app as unknown as { plugins?: { plugins?: Record<string, Record<string, unknown> | undefined> } }).plugins?.plugins?.[id];

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/**
 * Where daily notes go, how they're named and their template: from the core Daily notes plugin,
 * or from Periodic Notes when that runs the daily notes instead.
 */
export function dailyConfig(app: App): DailyConfig {
  // Neither plugin's options are part of the public API, so read them defensively.
  const core = internalPlugin(app, "daily-notes");
  let opts: Record<string, unknown> = core?.instance?.options ?? {};
  const periodic = (communityPlugin(app, "periodic-notes")?.settings as { daily?: Record<string, unknown> } | undefined)?.daily;
  if (periodic?.enabled && core?.enabled === false) opts = periodic;
  return {
    folder: text(opts.folder).replace(/\/$/, ""),
    format: text(opts.format) || "YYYY-MM-DD",
    template: text(opts.template),
  };
}

export function dailyNotePath(app: App, isoDate: string): string {
  const c = dailyConfig(app);
  const name = dayOf(isoDate, "YYYY-MM-DD").format(c.format);
  return normalizePath(c.folder ? `${c.folder}/${name}.md` : `${name}.md`);
}

/** The parts of Templater that Praxis calls. None are documented, so each is checked before use. */
interface Templater {
  overwrite_file_commands?: (file: TFile, activeFile?: boolean) => Promise<void>;
  write_template_to_file?: (template: TFile, file: TFile) => Promise<void>;
  files_with_pending_templates?: Set<string>;
  get_new_file_template_for_folder?: (folder: unknown, extension?: string) => string | undefined;
  get_new_file_template_for_file?: (file: TFile) => string | undefined;
}

interface TemplaterSettings {
  templates_folder?: string;
  /** Newer versions of Templater: which rules fill a new, empty note. */
  trigger_on_file_creation_mode?: "none" | "folder" | "regex";
  /** Older versions: one switch for each kind of rule. */
  enable_folder_templates?: boolean;
  enable_file_templates?: boolean;
  folder_templates?: FolderTemplate[];
  file_templates?: FileTemplate[];
}

/** Templater's own template for a new, empty note: by folder or by file name, as its settings say. */
function templaterTemplateFor(tp: { run: Templater; settings: TemplaterSettings }, file: TFile): string | undefined {
  const s = tp.settings;
  const mode = s.trigger_on_file_creation_mode;
  const byFolder = mode ? mode === "folder" : !!s.enable_folder_templates;
  const byName = mode ? mode === "regex" : !!s.enable_file_templates;
  if (byFolder) {
    // Templater's own lookup when it has one; ours reads the same settings.
    if (tp.run.get_new_file_template_for_folder && file.parent) return tp.run.get_new_file_template_for_folder(file.parent, "md");
    return folderTemplateFor(file.path, s.folder_templates);
  }
  if (byName) {
    if (tp.run.get_new_file_template_for_file) return tp.run.get_new_file_template_for_file(file);
    return fileTemplateFor(file.path, s.file_templates);
  }
  return undefined;
}

function templater(app: App): { run: Templater; settings: TemplaterSettings } | undefined {
  const p = communityPlugin(app, "templater-obsidian");
  const run = p?.templater as Templater | undefined;
  return run ? { run, settings: (p?.settings as TemplaterSettings | undefined) ?? {} } : undefined;
}

/** The folder Templater takes its templates from, if it's installed and one is set. */
export function templaterFolder(app: App): string | undefined {
  return templater(app)?.settings.templates_folder;
}

function noteAt(app: App, setting: string): TFile | undefined {
  if (!setting) return undefined;
  const f = app.vault.getAbstractFileByPath(normalizePath(templateNotePath(setting)));
  return f instanceof TFile ? f : undefined;
}

/**
 * The daily note for a date, created when missing, the way Obsidian would have made it:
 * - the Daily notes template with Obsidian's {{…}} variables filled in;
 * - then Templater, if it's installed and the note has <% … %> code in it;
 * - with no Daily notes template, Templater's own template for that folder or file name.
 * The note is finished before this returns, so a task added next lands in the finished text.
 */
export async function getOrCreateDailyNote(app: App, isoDate: string): Promise<TFile> {
  const path = dailyNotePath(app, isoDate);
  const existing = app.vault.getAbstractFileByPath(path);
  if (existing instanceof TFile) return existing;
  const c = dailyConfig(app);
  const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  if (dir && !app.vault.getAbstractFileByPath(dir)) await app.vault.createFolder(dir);

  let content = "";
  const template = noteAt(app, c.template);
  if (template) {
    const title = path.split("/").pop()!.replace(/\.md$/, "");
    const templates = internalPlugin(app, "templates")?.instance?.options ?? {};
    const day = dayOf(isoDate, "YYYY-MM-DD");
    // {{time}} is the time now, on the note's day.
    const now = dayOf(`${isoDate} ${dayOf().format("HH:mm:ss")}`, "YYYY-MM-DD HH:mm:ss");
    content = fillDailyTemplate(await app.vault.read(template), day, now, title, {
      date: text(templates.dateFormat) || c.format,
      time: text(templates.timeFormat) || "HH:mm",
      daily: c.format,
    });
  }

  const tp = templater(app);
  // Templater may also react to the new file by itself (its "trigger on file creation" setting).
  // Mark the note as ours while we work, so its code runs once, not twice.
  const pending = tp?.run.files_with_pending_templates instanceof Set ? tp.run.files_with_pending_templates : undefined;
  pending?.add(path);
  try {
    const file = await app.vault.create(path, content);
    if (tp) {
      try {
        if (!template) {
          const own = templaterTemplateFor(tp, file);
          const ownFile = own ? noteAt(app, own) : undefined;
          if (ownFile && tp.run.write_template_to_file) await tp.run.write_template_to_file(ownFile, file);
        } else if (hasTemplaterCode(content) && tp.run.overwrite_file_commands) {
          await tp.run.overwrite_file_commands(file);
        }
      } catch (e) {
        console.error("Praxis: Templater failed on the new daily note", e);
        new Notice(`Praxis: Templater couldn't finish ${file.basename}. The note was created as it is.`);
      }
    }
    return file;
  } finally {
    // Templater checks its list a moment after the file appears, so keep the mark a little longer.
    if (pending) window.setTimeout(() => pending.delete(path), 1000);
  }
}

/** Adds a task line to a note, under a heading if given. */
export async function addLineToNote(app: App, file: TFile, line: string, heading?: string): Promise<void> {
  await app.vault.process(file, (data) => insertLine(data, line, heading || undefined));
}
