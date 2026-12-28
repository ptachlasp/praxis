import { DEFAULT_STATUSES } from "../model/statuses";
import { App, CachedMetadata, debounce, Events, getAllTags, TAbstractFile, TFile } from "obsidian";
import { buildModel } from "../model/build";
import { Model, NoteInput } from "../model/types";
import { readNoteBlock } from "../task/note";
import { parseTaskLine } from "../task/parse";
import type { PraxisSettings } from "../settings";

const EMPTY: Model = {
  tasks: [],
  byId: new Map(),
  projects: new Map(),
  byShort: new Map(),
  projectTasks: new Map(),
  projectOrder: new Map(),
  statuses: DEFAULT_STATUSES,
};

/**
 * Keeps a live model of every task and project in the vault.
 * Reads only; never writes. Fires "changed" after each rebuild.
 */
export class PraxisIndex extends Events {
  model: Model = EMPTY;
  ready = false;
  private notes = new Map<string, NoteInput>();
  private initialised = false;
  /** Notes left out of the model altogether, such as the project template. */
  ignore: (path: string) => boolean = () => false;

  constructor(
    private app: App,
    private settings: () => PraxisSettings,
  ) {
    super();
  }

  /** Reads every note. Safe to call again (e.g. once Obsidian has finished indexing). */
  async initialise(): Promise<void> {
    const files = this.app.vault.getMarkdownFiles();
    const next = new Map<string, NoteInput>();
    for (const file of files) {
      const note = await this.readFile(file);
      if (note) next.set(file.path, note);
    }
    this.notes = next;
    this.initialised = true;
    this.rebuild();
  }

  /** Call from the plugin's onload to keep the index current. */
  watch(register: (ref: ReturnType<Events["on"]>) => void): void {
    const mc = this.app.metadataCache;
    const vault = this.app.vault;
    register(
      mc.on("changed", (file: TFile, data: string, cache: CachedMetadata) => {
        if (!this.initialised) return;
        const note = this.noteFrom(file, data, cache);
        if (note) this.notes.set(file.path, note);
        else this.notes.delete(file.path);
        this.scheduleRebuild();
      }),
    );
    register(
      vault.on("delete", (file: TAbstractFile) => {
        if (this.notes.delete(file.path)) this.scheduleRebuild();
      }),
    );
    register(
      vault.on("rename", (file: TAbstractFile, oldPath: string) => {
        this.notes.delete(oldPath);
        if (file instanceof TFile && file.extension === "md") {
          void this.readFile(file).then((note) => {
            if (note) this.notes.set(file.path, note);
            this.scheduleRebuild();
          });
        } else {
          this.scheduleRebuild();
        }
      }),
    );
    // Link targets may resolve only once Obsidian has finished indexing.
    register(mc.on("resolved", () => this.scheduleRebuild()));
  }

  private async readFile(file: TFile): Promise<NoteInput | undefined> {
    const cache = this.app.metadataCache.getFileCache(file);
    if (!cache) return undefined;
    const hasTasks = cache.listItems?.some((i) => i.task !== undefined);
    const data = hasTasks ? await this.app.vault.cachedRead(file) : "";
    return this.noteFrom(file, data, cache);
  }

  private noteFrom(file: TFile, data: string, cache: CachedMetadata): NoteInput | undefined {
    const items = cache.listItems?.filter((i) => i.task !== undefined) ?? [];
    const hasProjectBits = !!cache.frontmatter;
    if (!items.length && !hasProjectBits) return undefined;
    const lines = items.length ? data.split(/\r?\n/) : [];
    const tasks: NoteInput["tasks"] = [];
    for (const item of items) {
      const line = item.position.start.line;
      const parsed = parseTaskLine(lines[line] ?? "");
      if (parsed) tasks.push({ line, parentLine: item.parent, parsed, noteBlock: readNoteBlock(lines, line) });
    }
    return {
      path: file.path,
      basename: file.basename,
      frontmatter: cache.frontmatter,
      tags: getAllTags(cache) ?? [],
      headings: (cache.headings ?? []).map((h) => ({ line: h.position.start.line, level: h.level, text: h.heading })),
      tasks,
    };
  }

  rebuild(): void {
    const s = this.settings();
    this.model = buildModel([...this.notes.values()].filter((n) => !this.ignore(n.path)), {
      planHeading: s.planHeading,
      excludeTag: s.excludeTag,
      resolveLink: (target, source) => this.app.metadataCache.getFirstLinkpathDest(target, source)?.path,
      statuses: s.projectStatuses,
      projectTag: s.projectTag || undefined,
    });
    this.ready = true;
    this.trigger("changed");
  }

  scheduleRebuild = debounce(() => this.rebuild(), 150, true);
}
