/**
 * Brings in what the Praxis phone app left in `Praxis/inbox/` (0.8.6; `Praxis inbox/` before 0.8.7): new tasks go into the daily
 * note of the day they were added (made with your template if it doesn't exist yet), and tasks
 * ticked off on the phone are ticked here. Each file is deleted once applied. A task carries a block
 * id, so two devices bringing in the same file never add it twice.
 */
import { Notice, TFile, TFolder } from "obsidian";
import { IndexedTask } from "../model/types";
import { hasBlockId, readInboxFile, withBlockId } from "../task/phoneInbox";
import { inboxFolders, isPhoneFile, phoneInbox } from "../task/phoneFiles";
import { isClosed } from "../task/types";
import { addLineToNote, dailyNotePath } from "./dailyNotes";
import type { ReminderHost } from "./reminders";

/** What the inbox needs from the plugin: the note a new task goes into, for its project and day. */
interface InboxHost extends ReminderHost {
  noteFor(line: string, date: string): Promise<{ file: TFile; heading: string }>;
}

export class PhoneInbox {
  private timer = 0;
  private running = false;

  constructor(private host: InboxHost) {}

  /** Whether a path is one of the phone app's files (the index leaves these alone). */
  static holds(path: string): boolean {
    return isPhoneFile(path);
  }

  /** Runs a moment after files arrive, so a sync that brings several is handled at once. */
  soon(): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.run(), 1500);
  }

  stop(): void {
    window.clearTimeout(this.timer);
  }

  /** Applies every file in the inbox. Returns how many tasks were added and ticked. */
  async run(): Promise<{ added: number; ticked: number }> {
    const done = { added: 0, ticked: 0 };
    const { app, settings, index } = this.host;
    if (!settings.phoneInbox || !index.ready || this.running) return done;
    // The inbox, and any used before it, in case the app still leaves tasks there.
    const folders = inboxFolders().map((p) => app.vault.getAbstractFileByPath(p)).filter((f): f is TFolder => f instanceof TFolder);
    if (!folders.length) return done;
    this.running = true;
    try {
      const files = folders
        .flatMap((f) => f.children)
        .filter((f): f is TFile => f instanceof TFile && f.path.endsWith(".md"))
        .sort((a, b) => (a.stat?.ctime ?? 0) - (b.stat?.ctime ?? 0) || a.path.localeCompare(b.path));
      for (const file of files) {
        const entry = readInboxFile(await app.vault.read(file));
        if (!entry) continue; // not ours: leave it
        try {
          if (entry.type === "task") {
            const { file: note, heading } = await this.host.noteFor(entry.lines[0], entry.added);
            if (!(await this.isAdded(entry.id, entry.added, note))) {
              await addLineToNote(app, note, withBlockId(entry.lines, entry.id).join("\n"), heading);
              done.added++;
            }
          } else {
            const task = this.find(entry.path, entry.title, entry.line, entry.block);
            if (task) {
              await this.host.toggle(task, entry.occurrence);
              done.ticked++;
            }
          }
          await app.fileManager.trashFile(file);
        } catch (e) {
          console.error("Praxis: couldn't bring in", file.path, e);
        }
      }
      for (const path of inboxFolders().filter((p) => p !== phoneInbox())) {
        const old = app.vault.getAbstractFileByPath(path);
        if (old instanceof TFolder && !old.children.length) await app.fileManager.trashFile(old).catch(() => undefined);
      }
    } finally {
      this.running = false;
    }
    const parts = [done.added ? `${done.added} task${done.added === 1 ? "" : "s"} added` : "", done.ticked ? `${done.ticked} ticked off` : ""].filter(Boolean);
    if (parts.length) new Notice(`Praxis: from your phone, ${parts.join(" and ")}.`);
    return done;
  }

  /**
   * Whether a task from the phone is already in the vault: in the note it would go to, in its daily
   * note (where it went before you chose another note), or anywhere the index has seen it.
   */
  private async isAdded(id: string, added: string, note: TFile): Promise<boolean> {
    const { app, index } = this.host;
    if (index.model.tasks.some((t) => t.blockId === id)) return true;
    const daily = app.vault.getAbstractFileByPath(dailyNotePath(app, added));
    for (const f of new Set([note, daily])) if (f instanceof TFile && hasBlockId(await app.vault.read(f), id)) return true;
    return false;
  }

  /** The open task a phone action names. */
  private find(path: string, title: string, line?: number, block?: string): IndexedTask | undefined {
    const tasks = this.host.index.model.tasks.filter((t) => !isClosed(t.status));
    if (block) {
      const byBlock = tasks.find((t) => t.blockId === block);
      if (byBlock) return byBlock;
    }
    const open = tasks.filter((t) => t.path === path && t.title.trim() === title.trim());
    return open.find((t) => t.lineNo === line) ?? open[0];
  }
}
