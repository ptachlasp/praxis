import { Component, Modal, setIcon } from "obsidian";
import type PraxisPlugin from "../main";
import { IndexedTask } from "../model/types";
import { highlightParts, searchTasks, searchTerms } from "../query/search";
import { todayISO } from "../task/datetime";
import { openAt, renderTask } from "./render";

/** How many results are drawn at once; the rest wait behind "Show more". */
const PAGE = 50;

/**
 * Search the text of every task in the vault: titles, notes, project names and tags.
 * Results are ordinary task rows (tick, click to edit, right-click for the menu).
 * Arrow keys move, Enter edits the task, Ctrl/Cmd+Enter opens its note.
 */
export class SearchModal extends Modal {
  private input!: HTMLInputElement;
  private listEl!: HTMLElement;
  private statusEl!: HTMLElement;
  private rows: { el: HTMLElement; task: IndexedTask }[] = [];
  private selected = 0;
  private shown = PAGE;
  private includeDone = false;
  private rowHost = new Component();
  private offChange?: () => void;

  constructor(
    private plugin: PraxisPlugin,
    private initial = "",
  ) {
    super(plugin.app);
  }

  onOpen(): void {
    this.modalEl.addClass("praxis-search-modal");
    this.contentEl.addClass("praxis-modal", "praxis-search");
    this.rowHost.load();
    const box = this.contentEl.createDiv({ cls: "praxis-search-box" });
    setIcon(box.createSpan({ cls: "praxis-search-icon" }), "search");
    this.input = box.createEl("input", { type: "text", cls: "praxis-search-input", attr: { placeholder: "Search tasks", "aria-label": "Search tasks", spellcheck: "false" } });
    this.input.value = this.initial;
    const done = box.createEl("button", { cls: "praxis-search-done clickable-icon", attr: { type: "button", "aria-label": "Include completed tasks", "aria-pressed": "false" } });
    setIcon(done, "check-circle");
    done.addEventListener("click", () => {
      this.includeDone = !this.includeDone;
      done.toggleClass("is-active", this.includeDone);
      done.setAttr("aria-pressed", String(this.includeDone));
      this.shown = PAGE;
      this.renderResults();
      this.input.focus();
    });
    this.statusEl = this.contentEl.createDiv({ cls: "praxis-search-status praxis-note", attr: { role: "status", "aria-live": "polite" } });
    this.listEl = this.contentEl.createDiv({ cls: "praxis-search-results" });
    this.contentEl.createDiv({ cls: "praxis-search-keys praxis-note", text: "↑↓ to move · ↵ to edit · Ctrl ↵ to open the note · esc to close" });

    this.input.addEventListener("input", () => {
      this.selected = 0;
      this.shown = PAGE;
      this.renderResults();
    });
    this.input.addEventListener("keydown", (e) => this.onKey(e));
    // Ticking or editing a result changes the vault; the list follows.
    const ref = this.plugin.index.on("changed", () => this.renderResults());
    this.offChange = () => this.plugin.index.offref(ref);
    this.renderResults();
    window.setTimeout(() => {
      this.input.focus();
      this.input.select();
    }, 0);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!this.rows.length) return;
      this.select((this.selected + (e.key === "ArrowDown" ? 1 : -1) + this.rows.length) % this.rows.length, true);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const row = this.rows[this.selected];
      if (!row) return;
      this.close();
      if (e.ctrlKey || e.metaKey) void openAt(this.app, row.task.path, row.task.lineNo);
      else this.plugin.editTask(row.task);
    }
  }

  private select(i: number, scroll = false): void {
    this.rows[this.selected]?.el.removeClass("is-selected");
    this.selected = i;
    const row = this.rows[i]?.el;
    row?.addClass("is-selected");
    if (scroll) row?.scrollIntoView?.({ block: "nearest" });
  }

  private renderResults(): void {
    const el = this.listEl;
    const keepScroll = el.scrollTop;
    el.empty();
    this.rows = [];
    const text = this.input.value;
    const terms = searchTerms(text);
    if (!terms.length) {
      this.statusEl.setText("Searches titles, notes, project names and tags. Put a phrase in \"quotes\" to match it whole.");
      return;
    }
    const model = this.plugin.index.model;
    const result = searchTasks(model, text, { includeDone: this.includeDone, today: todayISO() });
    const n = result.tasks.length;
    const hidden = result.hiddenDone ? ` · ${result.hiddenDone} completed not shown` : "";
    this.statusEl.setText(n ? `${n} task${n === 1 ? "" : "s"}${hidden}` : `No ${this.includeDone ? "" : "open "}tasks found${hidden}`);
    if (!n) return;
    const host = this.plugin.host();
    const ul = el.createEl("ul", { cls: "praxis-task-list" });
    for (const task of result.tasks.slice(0, this.shown)) {
      const li = renderTask(host, ul, task, this.rowHost, {});
      const title = li.querySelector<HTMLElement>(".praxis-task-title");
      // Plain titles get their matches marked; titles with links or pills are left as drawn.
      if (title && !title.childElementCount && title.textContent === task.title) {
        title.empty();
        for (const part of highlightParts(task.title, terms)) {
          if (part.hit) title.createEl("mark", { cls: "praxis-search-hit", text: part.text });
          else title.appendText(part.text);
        }
      }
      const i = this.rows.length;
      li.addEventListener("mousemove", () => i !== this.selected && this.select(i));
      this.rows.push({ el: li, task });
    }
    if (n > this.shown) {
      const more = el.createEl("button", { cls: "praxis-rail-more praxis-search-more", text: `Show ${Math.min(PAGE, n - this.shown)} more of ${n}`, attr: { type: "button" } });
      more.addEventListener("click", () => {
        this.shown += PAGE;
        this.renderResults();
        this.input.focus();
      });
    }
    this.selected = Math.min(this.selected, this.rows.length - 1);
    this.select(this.selected);
    el.scrollTop = keepScroll;
  }

  onClose(): void {
    this.offChange?.();
    this.rowHost.unload();
    this.contentEl.empty();
  }
}
