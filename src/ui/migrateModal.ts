import { Modal, Notice, Setting, TFile } from "obsidian";
import { displayName } from "../model/build";
import { defaultAction, findHubs, Hub, HubAction, MigrationPlan, NoteChange, planItmMigration } from "../migrate/itm";
import { applyMigration, readVault, VaultSnapshot } from "../migrate/run";
import { convertTasksNote, switchQueryBlocks } from "../migrate/tasks";
import { toTasksNote } from "../migrate/toTasks";
import { isTaskLine } from "../task/parse";
import { parseQuery } from "../query/query";
import { todayISO } from "../task/datetime";
import type PraxisPlugin from "../main";

/**
 * Migration in three steps: scan, review (nothing written), apply (backed up first).
 */
export class MigrateModal extends Modal {
  private snapshot?: VaultSnapshot;
  private hubs: Hub[] = [];
  private choices = new Map<string, HubAction>();
  private switchQueries = true;
  private plan: MigrationPlan = { changes: [], moves: [] };
  private bodyEl!: HTMLElement;
  private footerEl!: HTMLElement;
  private busy = false;

  constructor(
    private plugin: PraxisPlugin,
    private kind: "itm" | "tasks" | "to-tasks",
  ) {
    super(plugin.app);
  }

  /** Merging project notes needs somewhere to put the old ones. */
  private get needsArchive(): boolean {
    return this.kind === "itm" && !this.plugin.settings.archiveFolder.trim() && this.plan.moves.length > 0;
  }

  private get heading(): string {
    return this.kind === "itm" ? "Migrate from Integrated Task Manager" : this.kind === "tasks" ? "Migrate from Tasks" : "Back to the Tasks format";
  }

  async onOpen(): Promise<void> {
    this.setTitle(this.heading);
    this.modalEl.addClass("praxis-migrate-modal");
    this.contentEl.addClass("praxis-modal", "praxis-migrate");
    this.bodyEl = this.contentEl.createDiv({ cls: "praxis-migrate-body" });
    this.footerEl = this.contentEl.createDiv({ cls: "praxis-migrate-footer" });
    this.bodyEl.createDiv({ cls: "praxis-empty", text: "Reading your vault…" });
    this.snapshot = await readVault(this.app);
    if (this.kind === "itm") {
      this.hubs = findHubs(this.plugin.index.model, this.snapshot.texts);
      for (const h of this.hubs) this.choices.set(h.project.path, defaultAction(h, this.plugin.index.model));
    }
    this.renderReview();
  }

  private resolve = (target: string, from: string): string | undefined =>
    this.app.metadataCache.getFirstLinkpathDest(target, from)?.path;

  // ───────────────────────── planning ─────────────────────────

  private makePlan(): MigrationPlan {
    const snap = this.snapshot!;
    if (this.kind === "itm") {
      return planItmMigration(this.plugin.index.model, snap.texts, snap.frontmatter, this.hubs, this.choices, {
        planHeading: this.plugin.settings.planHeading,
        projectTag: this.plugin.settings.projectTag,
        archiveFolder: this.plugin.settings.archiveFolder,
        resolveLink: this.resolve,
      });
    }
    const exclude = `#${this.plugin.settings.excludeTag}`.toLowerCase();
    const changes: NoteChange[] = [];
    if (this.kind === "to-tasks") {
      for (const [path, text] of snap.texts) {
        if (this.plugin.settings.excludeTag && (snap.tags.get(path) ?? []).some((t) => t.toLowerCase() === exclude)) continue;
        if (path.includes("/Praxis migration ")) continue;
        const r = toTasksNote(text);
        if (!r.changes.length) continue;
        const isQuery = (c: { notes: string[]; before: string }) => !isTaskLine(c.before);
        const taskCount = r.changes.filter((c) => !isQuery(c)).length;
        const blocks = r.changes.filter((c) => c.notes.includes("query block back to Tasks")).length;
        const summary: string[] = [];
        if (taskCount) summary.push(`${taskCount} task line${taskCount === 1 ? "" : "s"} converted`);
        if (blocks) summary.push(`${blocks} query block${blocks === 1 ? "" : "s"} back to Tasks`);
        const notes = [...new Set(r.changes.filter((c) => !isQuery(c)).flatMap((c) => c.notes))];
        if (notes.length) summary.push(`Kept as text: ${notes.join("; ")}`);
        const queryNotes = r.changes.filter((c) => isQuery(c) && !c.notes.includes("query block back to Tasks")).flatMap((c) => c.notes);
        if (queryNotes.length) summary.push(`In queries: ${queryNotes.join("; ")}`);
        changes.push({ path, text: r.text, summary, lines: r.changes.map((c) => ({ before: c.before, after: c.after })) });
      }
      return { changes, moves: [] };
    }
    for (const [path, text] of snap.texts) {
      if (this.plugin.settings.excludeTag && (snap.tags.get(path) ?? []).some((t) => t.toLowerCase() === exclude)) continue;
      if (path.includes("/Praxis migration ")) continue;
      const r = convertTasksNote(text);
      const queries = this.switchQueries ? r.queries : [];
      if (!r.changes.length && !queries.length) continue;
      const summary: string[] = [];
      if (r.changes.length) summary.push(`${r.changes.length} task line${r.changes.length === 1 ? "" : "s"} converted`);
      for (const q of queries) {
        const errors = parseQuery(q.source.join("\n"), { today: todayISO(), model: this.plugin.index.model, queryPath: path }).errors;
        summary.push(
          errors.length
            ? `A tasks query block (line ${q.line + 1}) becomes a praxis block; ${errors.length} line${errors.length === 1 ? "" : "s"} in it Praxis won't understand: ${errors.map((e) => `"${e.line}"`).join(", ")}`
            : `A tasks query block (line ${q.line + 1}) becomes a praxis block`,
        );
      }
      const notes = [...new Set(r.changes.flatMap((c) => c.notes))];
      if (notes.length) summary.push(`Kept or adjusted: ${notes.join("; ")}`);
      changes.push({
        path,
        text: queries.length ? switchQueryBlocks(r.text, queries) : r.text,
        summary,
        lines: r.changes.map((c) => ({ before: c.before, after: c.after })),
      });
    }
    return { changes, moves: [] };
  }

  // ───────────────────────── review ─────────────────────────

  private renderReview(): void {
    const el = this.bodyEl;
    el.empty();
    el.createEl("p", {
      cls: "praxis-migrate-intro",
      text:
        this.kind === "itm"
          ? "Merge each project note into a Praxis project: its tasks move under the plan heading and the note is archived. Nothing changes until you confirm, and every note is backed up first."
          : this.kind === "tasks"
            ? "Task lines in Tasks' style (📅 ⏳ 🛫 🔁 ⏫ or [due:: …]) are rewritten for Praxis. Nothing changes until you confirm, and every note is backed up first."
            : "Praxis task lines are rewritten in the Tasks plugin's format: a date becomes ⏳, a span becomes 🛫 and 📅 (its last day), a deadline 📅. Times, lengths, until, skip and +Short have no Tasks equivalent and stay as text. Praxis query blocks become Tasks query blocks; lines only Praxis understands (projects, steps, reminders) are kept as comments. Project notes are left as they are. Nothing changes until you confirm, and every note is backed up first.",
    });
    if (this.kind === "itm") {
      // 0.8: the archive folder starts empty, so it's asked for here.
      new Setting(el)
        .setName("Archive folder")
        .setDesc("Merged project notes are moved here (never deleted).")
        .addText((t) => {
          t.setPlaceholder("e.g. Archive/Old project notes").setValue(this.plugin.settings.archiveFolder);
          t.inputEl.addClass("praxis-migrate-archive");
          t.inputEl.addEventListener("change", () => {
            this.plugin.settings.archiveFolder = t.getValue().trim().replace(/^\/+|\/+$/g, "");
            void this.plugin.saveSettings();
            this.renderReview();
          });
        });
      this.renderHubChoices(el);
    }
    else if (this.kind === "tasks") this.renderTasksOptions(el);
    this.plan = this.makePlan();
    this.renderChanges(el);
    this.renderFooter();
  }

  private renderHubChoices(el: HTMLElement): void {
    if (!this.hubs.length) {
      el.createDiv({ cls: "praxis-empty", text: "Nothing to merge: every project already has a short name." });
      return;
    }
    el.createEl("h4", { text: `Project notes to merge (${this.hubs.length})` });
    const masters = [...this.plugin.index.model.projects.values()]
      .filter((p) => p.shorts.length > 0)
      .sort((a, b) => displayName(a).localeCompare(displayName(b)));
    for (const hub of this.hubs) {
      const h = hub.project;
      const choice = this.choices.get(h.path)!;
      const row = new Setting(el).setName(displayName(h)).setDesc(`${h.path} · ${hub.tasks} task${hub.tasks === 1 ? "" : "s"}${h.description ? ` · "${h.description}"` : ""}`);
      row.settingEl.addClass("praxis-migrate-hub");
      row.addDropdown((d) => {
        for (const m of masters) d.addOption(`merge:${m.path}`, `Merge into ${displayName(m)}${hub.suggestion === m.path ? " (suggested)" : ""}`);
        d.addOption("keep", "Keep as its own project");
        d.addOption("skip", "Skip (leave as it is)");
        d.setValue(choice.kind === "merge" ? `merge:${choice.into}` : choice.kind);
        d.onChange((v) => {
          if (v.startsWith("merge:")) this.choices.set(h.path, { kind: "merge", into: v.slice(6), description: "project" });
          else if (v === "keep") this.choices.set(h.path, defaultAction({ ...hub, suggestion: undefined }, this.plugin.index.model));
          else this.choices.set(h.path, { kind: "skip" });
          this.renderReview();
        });
      });
      if (choice.kind === "keep") {
        row.addText((t) =>
          t
            .setPlaceholder("short name")
            .setValue(choice.short)
            .onChange((v) => {
              this.choices.set(h.path, { kind: "keep", short: v.trim().replace(/^\+/, "") });
              this.plan = this.makePlan();
            }),
        );
      }
      if (choice.kind === "merge") {
        const target = this.plugin.index.model.projects.get(choice.into);
        if (target?.description && h.description && target.description !== h.description) {
          row.addDropdown((d) => {
            d.addOption("project", "Keep the project's description");
            d.addOption("hub", "Use the hub's description");
            d.addOption("both", "Use both");
            d.setValue(choice.description);
            d.onChange((v) => {
              this.choices.set(h.path, { ...choice, description: v as "project" | "hub" | "both" });
              this.renderReview();
            });
          });
        }
      }
    }
  }

  private renderTasksOptions(el: HTMLElement): void {
    const blocks = [...this.snapshot!.texts.values()].reduce((n, t) => n + (t.match(/^\s*(`{3,}|~{3,})\s*tasks\s*$/gim)?.length ?? 0), 0);
    new Setting(el)
      .setName("Switch tasks query blocks to praxis")
      .setDesc(blocks ? `${blocks} found. Lines Praxis can't read are listed below.` : "No ```tasks blocks found.")
      .addToggle((t) =>
        t.setValue(this.switchQueries).onChange((v) => {
          this.switchQueries = v;
          this.renderReview();
        }),
      );
  }

  private renderChanges(el: HTMLElement): void {
    const { changes, moves } = this.plan;
    el.createEl("h4", { text: "What will change" });
    if (!changes.length && !moves.length) {
      el.createDiv({ cls: "praxis-empty", text: this.kind === "tasks" ? "Nothing to convert: no Tasks-style task lines found." : this.kind === "to-tasks" ? "Nothing to convert: no task lines with dates, repeats or priorities found." : "Nothing, with the choices above." });
      return;
    }
    const lines = changes.reduce((n, c) => n + (c.lines?.length ?? 0), 0);
    el.createDiv({
      cls: "praxis-migrate-totals",
      text: `${changes.length} note${changes.length === 1 ? "" : "s"} changed${lines ? `, ${lines} line${lines === 1 ? "" : "s"}` : ""}${moves.length ? `, ${moves.length} archived` : ""}.`,
    });
    const list = el.createDiv({ cls: "praxis-migrate-changes" });
    for (const c of changes) {
      const item = list.createEl("details", { cls: "praxis-migrate-change" });
      const summary = item.createEl("summary");
      summary.createSpan({ cls: "praxis-migrate-path", text: c.path.replace(/\.md$/, "") });
      summary.createSpan({ cls: "praxis-migrate-brief", text: c.summary[0] ?? "" });
      const ul = item.createEl("ul");
      for (const s of c.summary) ul.createEl("li", { text: s });
      if (c.lines?.length) {
        const pre = item.createDiv({ cls: "praxis-migrate-lines" });
        for (const l of c.lines.slice(0, 300)) {
          if (l.before) pre.createDiv({ cls: "praxis-migrate-before", text: l.before.trim() });
          pre.createDiv({ cls: "praxis-migrate-after", text: l.after.trim() });
        }
        if (c.lines.length > 300) pre.createDiv({ text: `…and ${c.lines.length - 300} more` });
      }
    }
  }

  private renderFooter(): void {
    const f = this.footerEl;
    f.empty();
    const n = this.plan.changes.length + this.plan.moves.length;
    new Setting(f)
      .setDesc(this.needsArchive ? "Choose an archive folder first." : n ? "Backed up first; undo from Praxis's settings." : "")
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) => {
        b.setButtonText(this.busy ? "Working…" : "Make these changes").setCta();
        b.setDisabled(!n || this.busy || this.needsArchive);
        b.onClick(() => void this.apply());
      });
  }

  // ───────────────────────── apply ─────────────────────────

  private async apply(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.renderFooter();
    try {
      const planned = new Map(this.plan.changes.map((c) => [c.path, this.snapshot!.texts.get(c.path) ?? ""]));
      const r = await applyMigration(this.app, this.kind, this.plan.changes, this.plan.moves, {
        archiveFolder: this.plugin.settings.archiveFolder,
        planned,
        title: this.heading,
        resolveLink: this.resolve,
      });
      if (r.changedSince?.length) {
        // Nothing was written. Read the vault again and show the review afresh.
        this.snapshot = await readVault(this.app);
        this.busy = false;
        this.renderReview();
        const warn = createEl("p");
        warn.className = "praxis-migrate-warning";
        warn.textContent = (`Nothing changed: ${r.changedSince.map((p) => p.replace(/\.md$/, "")).join(", ")} was edited meanwhile. The review is updated; check it and try again.`);
        this.bodyEl.prepend(warn);
        return;
      }
      const el = this.bodyEl;
      el.empty();
      el.createEl("h4", { text: "Done" });
      el.createEl("p", {
        text: `${r.changed} note${r.changed === 1 ? "" : "s"} changed${r.moved ? ` and ${r.moved} archived` : ""}. The backup and a log are in "${r.folder}".`,
      });
      if (r.skipped.length) {
        el.createEl("p", { cls: "praxis-migrate-warning", text: `Left alone because they changed while this window was open: ${r.skipped.join(", ")}. Run the migration again to include them.` });
      }
      this.footerEl.empty();
      new Setting(this.footerEl)
        .addButton((b) =>
          b.setButtonText("Open the log").onClick(async () => {
            const log = this.app.vault.getAbstractFileByPath(r.logPath);
            if (log instanceof TFile) await this.app.workspace.getLeaf("tab").openFile(log);
            this.close();
          }),
        )
        .addButton((b) => b.setButtonText("Close").setCta().onClick(() => this.close()));
      new Notice(`Praxis: migration done (${r.changed} note${r.changed === 1 ? "" : "s"} changed).`);
    } catch (e) {
      console.error("Praxis migration failed", e);
      new Notice("Praxis: the migration stopped with an error. Use Undo the last change in Settings → Praxis → Maintenance to restore.");
    } finally {
      this.busy = false;
    }
  }
}
