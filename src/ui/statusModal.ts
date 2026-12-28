import { Modal, Notice, setIcon, Setting, TFile } from "obsidian";
import { displayName } from "../model/build";
import { defaultStatus, findStatus, ProjectStatusDef, renameStatus, statusName } from "../model/statuses";
import type PraxisPlugin from "../main";

/**
 * Rename, add, order and remove project statuses. Saved only when you click Save. Notes still
 * using an older name keep working; an optional button rewrites them to the new names.
 */
export class StatusModal extends Modal {
  private list: ProjectStatusDef[];
  private listEl!: HTMLElement;
  private oldEl!: HTMLElement;
  private errorEl!: HTMLElement;

  constructor(private plugin: PraxisPlugin) {
    super(plugin.app);
    this.list = plugin.settings.projectStatuses.map((s) => ({ ...s, matches: [...s.matches] }));
  }

  onOpen(): void {
    this.setTitle("Project statuses");
    this.contentEl.addClass("praxis-modal", "praxis-status-modal");
    this.contentEl.createEl("p", {
      cls: "praxis-note",
      text: "This order is used in the project list and timeline. Finished statuses are folded away.",
    });
    this.listEl = this.contentEl.createDiv({ cls: "praxis-status-list" });
    new Setting(this.contentEl).addButton((b) =>
      b.setButtonText("Add a status").onClick(() => {
        this.list.push({ id: `s${Date.now().toString(36)}`, name: "New status", matches: [], finished: false });
        this.renderList();
        const inputs = this.listEl.querySelectorAll<HTMLInputElement>("input[type=text]");
        inputs[inputs.length - 1]?.select();
      }),
    );
    this.oldEl = this.contentEl.createDiv({ cls: "praxis-status-old" });
    this.errorEl = this.contentEl.createDiv({ cls: "praxis-editor-preview is-error" });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText("Save")
          .setCta()
          .onClick(async () => {
            if (await this.save()) this.close();
          }),
      );
    this.renderList();
  }

  private projectsWith(id: string): number {
    return [...this.plugin.index.model.projects.values()].filter((p) => p.status === id).length;
  }

  private renderList(): void {
    const el = this.listEl;
    el.empty();
    this.list.forEach((st, i) => {
      const row = el.createDiv({ cls: "praxis-status-row" });
      const move = row.createDiv({ cls: "praxis-status-move" });
      const up = move.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Move up" } });
      setIcon(up, "chevron-up");
      up.disabled = i === 0;
      up.addEventListener("click", () => {
        [this.list[i - 1], this.list[i]] = [this.list[i], this.list[i - 1]];
        this.renderList();
      });
      const down = move.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Move down" } });
      setIcon(down, "chevron-down");
      down.disabled = i === this.list.length - 1;
      down.addEventListener("click", () => {
        [this.list[i + 1], this.list[i]] = [this.list[i], this.list[i + 1]];
        this.renderList();
      });
      const name = row.createEl("input", { type: "text", cls: "praxis-status-name" });
      name.value = st.name;
      name.addEventListener("input", () => {
        this.list[i] = { ...this.list[i], name: name.value };
        this.renderOld();
      });
      const fin = row.createEl("label", { cls: "praxis-status-finished" });
      const box = fin.createEl("input", { type: "checkbox" });
      box.checked = st.finished;
      box.addEventListener("change", () => (this.list[i] = { ...this.list[i], finished: box.checked }));
      fin.append(" Finished");
      const n = this.projectsWith(st.id);
      row.createSpan({ cls: "praxis-status-count", text: n ? `${n} project${n === 1 ? "" : "s"}` : "" });
      const del = row.createEl("button", { cls: "clickable-icon", attr: { "aria-label": n ? `Remove (its ${n} project${n === 1 ? "" : "s"} will count as the default status)` : "Remove" } });
      setIcon(del, "trash-2");
      del.disabled = this.list.length <= 1;
      del.addEventListener("click", () => {
        this.list.splice(i, 1);
        this.renderList();
      });
    });
    this.renderOld();
  }

  /** The statuses as they'd be saved: renamed ones keep answering to their old names. */
  private finalList(): ProjectStatusDef[] {
    const before = new Map(this.plugin.settings.projectStatuses.map((s) => [s.id, s]));
    return this.list.map((st) => {
      const old = before.get(st.id);
      return old && old.name !== st.name.trim() ? renameStatus({ ...old, finished: st.finished }, st.name) : { ...st, name: st.name.trim() };
    });
  }

  /** Project notes whose status text is an older name than the (new) status name. */
  private outdated(list: ProjectStatusDef[]): { path: string; from: string; to: string }[] {
    const out: { path: string; from: string; to: string }[] = [];
    for (const p of this.plugin.index.model.projects.values()) {
      const text = p.statusText?.trim();
      if (!text) continue;
      const st = findStatus(list, text);
      if (st && st.name !== text) out.push({ path: p.path, from: text, to: st.name });
    }
    return out;
  }

  private renderOld(): void {
    const el = this.oldEl;
    el.empty();
    const list = this.finalList();
    const old = this.outdated(list);
    if (!old.length) return;
    const pairs = [...new Set(old.map((o) => `"${o.from}" → ${o.to}`))];
    new Setting(el)
      .setName(`${old.length} project note${old.length === 1 ? "" : "s"} use${old.length === 1 ? "s" : ""} an older name`)
      .setDesc(`${pairs.join(", ")}. They still work; updating rewrites them.`)
      .addButton((b) =>
        b.setButtonText("Save and update the notes").onClick(async () => {
          if (!(await this.save())) return;
          let n = 0;
          for (const o of this.outdated(this.plugin.settings.projectStatuses)) {
            const f = this.app.vault.getAbstractFileByPath(o.path);
            if (!(f instanceof TFile)) continue;
            await this.app.fileManager.processFrontMatter(f, (fm: Record<string, unknown>) => {
              const key = Object.keys(fm).find((k) => k.toLowerCase() === "status") ?? "status";
              fm[key] = o.to;
            });
            n++;
          }
          new Notice(`Praxis: updated the status in ${n} project note${n === 1 ? "" : "s"}.`);
          this.close();
        }),
      );
    const names = old.slice(0, 6).map((o) => displayName(this.plugin.index.model.projects.get(o.path)!));
    el.createDiv({ cls: "praxis-note", text: `${names.join(", ")}${old.length > 6 ? `, and ${old.length - 6} more` : ""}` });
  }

  private async save(): Promise<boolean> {
    const list = this.finalList();
    const names = list.map((s) => s.name.toLowerCase());
    if (list.some((s) => !s.name)) {
      this.errorEl.setText("Every status needs a name.");
      return false;
    }
    if (new Set(names).size !== names.length) {
      this.errorEl.setText("Two statuses have the same name.");
      return false;
    }
    if (!list.some((s) => !s.finished)) {
      this.errorEl.setText("At least one status needs to be unfinished.");
      return false;
    }
    const settings = this.plugin.settings;
    const known = new Set(settings.projectStatuses.map((s) => s.id));
    const ids = new Set(list.map((s) => s.id));
    // New unfinished statuses show on the timeline; removed ones are forgotten.
    settings.timelineStatuses = [
      ...settings.timelineStatuses.filter((id) => ids.has(id)),
      ...list.filter((s) => !known.has(s.id) && !s.finished).map((s) => s.id),
    ];
    settings.projectStatuses = list;
    await this.plugin.saveSettings();
    this.plugin.index.scheduleRebuild();
    new Notice(`Praxis: statuses saved. Projects without one count as ${statusName(list, defaultStatus(list).id)}.`);
    return true;
  }
}
