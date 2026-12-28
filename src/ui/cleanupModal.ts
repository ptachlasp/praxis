import { App, Modal } from "obsidian";
import type { Model } from "../model/types";
import { CleanupItem, daysBefore, doneTasksBefore } from "../task/cleanup";
import { humanDate } from "../task/datetime";

/**
 * "Delete tasks before <date>" (0.8): finished tasks listed with tick boxes; untick any to keep,
 * then delete the rest. Notes are backed up first, like a migration.
 */
export class CleanupModal extends Modal {
  private before: string;
  private items: CleanupItem[] = [];
  private picked = new Set<string>();
  private listEl!: HTMLElement;
  private go!: HTMLButtonElement;
  private busy = false;

  constructor(
    app: App,
    private model: () => Model,
    private today: string,
    private onDelete: (items: CleanupItem[]) => Promise<void>,
  ) {
    super(app);
    this.before = daysBefore(today, 30);
  }

  onOpen(): void {
    this.setTitle("Delete old done tasks");
    this.contentEl.addClass("praxis-modal", "praxis-cleanup");
    const top = this.contentEl.createDiv({ cls: "praxis-cleanup-top" });
    top.createEl("label", { text: "Delete tasks finished before", attr: { for: "praxis-cleanup-date" } });
    const date = top.createEl("input", { type: "date", cls: "praxis-cleanup-date", attr: { id: "praxis-cleanup-date", max: this.today } });
    date.value = this.before;
    date.addEventListener("change", () => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) return;
      this.before = date.value;
      this.load();
    });
    const tools = this.contentEl.createDiv({ cls: "praxis-cleanup-tools" });
    const all = tools.createEl("button", { text: "Tick all", cls: "praxis-cleanup-all", attr: { type: "button" } });
    const none = tools.createEl("button", { text: "Untick all", cls: "praxis-cleanup-none", attr: { type: "button" } });
    all.addEventListener("click", () => {
      this.picked = new Set(this.items.map((i) => i.id));
      this.renderList();
    });
    none.addEventListener("click", () => {
      this.picked.clear();
      this.renderList();
    });
    this.listEl = this.contentEl.createDiv({ cls: "praxis-cleanup-list" });
    this.contentEl.createDiv({ cls: "praxis-note", text: "Every note is copied to a backup first. Undo from Settings → Praxis → Maintenance." });
    const foot = this.contentEl.createDiv({ cls: "praxis-stamp-foot" });
    foot.createEl("button", { text: "Cancel", attr: { type: "button" } }).addEventListener("click", () => this.close());
    this.go = foot.createEl("button", { cls: "mod-warning praxis-cleanup-go", attr: { type: "button" } });
    this.go.addEventListener("click", () => {
      if (this.busy || !this.picked.size) return;
      this.busy = true;
      this.go.disabled = true;
      const items = this.items.filter((i) => this.picked.has(i.id));
      this.close();
      void this.onDelete(items);
    });
    this.load();
  }

  private load(): void {
    this.items = doneTasksBefore(this.model(), this.before);
    this.picked = new Set(this.items.filter((i) => i.ticked).map((i) => i.id));
    this.renderList();
  }

  private renderList(): void {
    const el = this.listEl;
    el.empty();
    const year = Number(this.today.slice(0, 4));
    if (!this.items.length) el.createDiv({ cls: "praxis-empty", text: `No finished tasks from before ${humanDate(this.before, year)}.` });
    let path = "";
    let group: HTMLElement = el;
    for (const item of this.items) {
      if (item.path !== path) {
        path = item.path;
        el.createDiv({ cls: "praxis-cleanup-note", text: path.replace(/\.md$/, "") });
        group = el.createDiv({ cls: "praxis-cleanup-group" });
      }
      const row = group.createEl("label", { cls: "praxis-cleanup-row", attr: { "data-id": item.id } });
      const box = row.createEl("input", { type: "checkbox" });
      box.checked = this.picked.has(item.id);
      box.addEventListener("click", () => {
        if (box.checked) this.picked.add(item.id);
        else this.picked.delete(item.id);
        this.count();
      });
      row.createSpan({ cls: "praxis-cleanup-title", text: item.title || "(no title)" });
      const facts = [item.status === "cancelled" ? "cancelled" : "", item.completed ? humanDate(item.completed, year) : "no completion date", item.subtasks ? `${item.subtasks} subtask${item.subtasks === 1 ? "" : "s"}` : ""].filter(Boolean);
      row.createSpan({ cls: "praxis-cleanup-facts", text: facts.join(" · ") });
    }
    this.count();
  }

  private count(): void {
    const n = this.picked.size;
    this.go.setText(n ? `Delete ${n} task${n === 1 ? "" : "s"}` : "Nothing ticked");
    this.go.disabled = !n;
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
