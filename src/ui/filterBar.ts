import { App, debounce, Menu, Modal, setIcon, Setting } from "obsidian";
import type { Model } from "../model/types";
import { Completion, completeQuery, completionStart, isCompleteLine } from "../query/complete";

export interface Preset {
  name: string;
  query: string;
}

export interface FilterStore {
  /** The vault's tasks and projects, for suggestions while typing. */
  model?: () => Model;
  getQuery(): string;
  setQuery(q: string): void;
  getPresets(): Preset[];
  setPresets(p: Preset[]): void;
}

/** Asks for a name. Obsidian has no built-in prompt that works on mobile. */
export class NameModal extends Modal {
  private value: string;
  constructor(
    app: App,
    private titleText: string,
    private onSubmit: (name: string) => void,
    private initial = "",
    private button = "Save",
  ) {
    super(app);
    this.value = initial;
  }
  onOpen(): void {
    this.setTitle(this.titleText);
    new Setting(this.contentEl).setName("Name").addText((t) => {
      t.inputEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter") this.submit();
      });
      t.setValue(this.initial).onChange((v) => (this.value = v));
      window.setTimeout(() => t.inputEl.select(), 0);
    });
    new Setting(this.contentEl).addButton((b) => b.setButtonText(this.button).setCta().onClick(() => this.submit()));
  }
  private submit(): void {
    const name = this.value.trim();
    if (!name) return;
    this.close();
    this.onSubmit(name);
  }
  onClose(): void {
    this.contentEl.empty();
  }
}

/**
 * A query box with saved presets, used at the top of each Praxis view.
 * Calls onChange (debounced) as the query is edited.
 */
export class FilterBar {
  private textarea!: HTMLTextAreaElement;
  /** The preset menu button; shows the preset in use, if any. */
  private presetButton!: HTMLButtonElement;
  private presetLabel!: HTMLElement;
  private clearButton!: HTMLButtonElement;

  constructor(
    private app: App,
    parent: HTMLElement,
    private store: FilterStore,
    private onChange: () => void,
    placeholder = "Filter, e.g. project status is not Waiting",
  ) {
    // A compact panel: a header row (label, preset menu, clear) over a box that grows a line per filter line.
    const wrap = parent.createDiv({ cls: "praxis-filter" });
    const row = wrap.createDiv({ cls: "praxis-filter-row" });
    row.createSpan({ cls: "praxis-filter-label", text: "Filter" });
    this.presetButton = row.createEl("button", { cls: "praxis-preset-button", attr: { "aria-label": "Presets: choose, save or delete" } });
    this.presetLabel = this.presetButton.createSpan({ cls: "praxis-preset-name" });
    setIcon(this.presetButton.createSpan({ cls: "praxis-preset-chevron" }), "chevron-down");
    this.presetButton.addEventListener("click", (e) => this.presetMenu(e));
    // A word, not a ×: in a box that opens and closes, a × would look like Close.
    const clear = (this.clearButton = row.createEl("button", { cls: "praxis-filter-clear", text: "Clear", attr: { "aria-label": "Clear the filter" } }));
    clear.addEventListener("click", () => {
      this.textarea.value = "";
      this.commit();
      this.refreshPresets();
      this.closeSuggest();
      this.textarea.focus();
    });

    this.textarea = wrap.createEl("textarea", { cls: "praxis-filter-input", attr: { rows: "1", spellcheck: "false", placeholder } });
    this.textarea.value = store.getQuery();
    this.textarea.addEventListener("input", () => {
      this.autoSize();
      this.refreshPresets();
      this.debouncedCommit();
      this.suggest();
    });
    // Suggestions: ↑/↓ to choose, Tab or Enter to take one, Escape to close.
    this.popup = wrap.createDiv({ cls: "praxis-query-suggest is-hidden" });
    this.textarea.addEventListener("keydown", (e) => this.onKey(e));
    this.textarea.addEventListener("blur", () => window.setTimeout(() => this.closeSuggest(), 150));
    this.textarea.addEventListener("click", () => this.closeSuggest());
    this.autoSize();
    this.refreshPresets();
  }

  private popup!: HTMLElement;
  private items: Completion[] = [];
  private chosen = 0;

  /** The current line up to the cursor, and where suggestions would replace from. */
  private context(): { lineStart: number; from: number; typed: string } | undefined {
    const ta = this.textarea;
    if (ta.selectionStart !== ta.selectionEnd) return undefined;
    const cursor = ta.selectionStart;
    const value = ta.value;
    // Only at the end of a line.
    const after = value.slice(cursor).split("\n")[0];
    if (after.trim()) return undefined;
    const lineStart = value.lastIndexOf("\n", cursor - 1) + 1;
    const line = value.slice(lineStart, cursor);
    const from = completionStart(line);
    return { lineStart, from: lineStart + from, typed: line.slice(from) };
  }

  private suggest(): void {
    const model = this.store.model?.();
    const ctx = this.context();
    this.items = model && ctx ? completeQuery(ctx.typed, model, 8) : [];
    this.chosen = 0;
    this.renderSuggest();
  }

  private renderSuggest(): void {
    const el = this.popup;
    el.empty();
    el.toggleClass("is-hidden", !this.items.length);
    const ctx = this.context();
    this.items.forEach((item, i) => {
      const row = el.createDiv({ cls: `praxis-query-suggest-item${i === this.chosen ? " is-selected" : ""}` });
      const typed = ctx?.typed.replace(/\s+/g, " ").trimStart() ?? "";
      const same = item.insert.toLowerCase().startsWith(typed.toLowerCase()) ? typed.length : 0;
      row.createSpan({ cls: "praxis-query-suggest-typed", text: item.insert.slice(0, same) });
      row.createSpan({ text: item.insert.slice(same) });
      row.addEventListener("mousedown", (e) => {
        e.preventDefault();
        this.chosen = i;
        this.accept();
      });
    });
  }

  private lineComplete(): boolean {
    const model = this.store.model?.();
    const ctx = this.context();
    return !!model && !!ctx && isCompleteLine(ctx.typed, model);
  }

  private closeSuggest(): void {
    this.items = [];
    this.renderSuggest();
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.items.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      this.chosen = (this.chosen + (e.key === "ArrowDown" ? 1 : this.items.length - 1)) % this.items.length;
      this.renderSuggest();
    } else if ((e.key === "Tab" && !e.shiftKey) || (e.key === "Enter" && !e.shiftKey && !e.isComposing && !this.lineComplete())) {
      e.preventDefault();
      this.accept();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this.closeSuggest();
    } else if (e.key === "Enter") this.closeSuggest();
  }

  /** Puts the chosen suggestion in, then suggests what can follow it. */
  private accept(): void {
    const item = this.items[this.chosen];
    const ctx = this.context();
    if (!item || !ctx) return;
    const ta = this.textarea;
    const cursor = ta.selectionStart;
    const insert = item.insert + (item.more ? " " : "");
    ta.value = ta.value.slice(0, ctx.from) + insert + ta.value.slice(cursor);
    const at = ctx.from + insert.length;
    ta.setSelectionRange(at, at);
    this.autoSize();
    this.debouncedCommit();
    if (item.more) this.suggest();
    else this.closeSuggest();
  }

  get query(): string {
    return this.textarea.value;
  }

  private debouncedCommit = debounce(() => this.commit(), 400, true);

  private commit(): void {
    this.store.setQuery(this.textarea.value);
    this.autoSize();
    this.refreshPresets();
    this.onChange();
  }

  /** A row for each line, and more where a long line wraps, up to eight. */
  autoSize(): void {
    const box = this.textarea;
    box.rows = Math.max(1, Math.min(8, box.value.split("\n").length));
    while (box.value && box.rows < 8 && box.scrollHeight > box.clientHeight + 2) box.rows++;
  }

  /** The preset whose query is the one in the box, if any. */
  private current(): Preset | undefined {
    return this.store.getPresets().find((p) => p.query === this.textarea.value);
  }

  private refreshPresets(): void {
    const current = this.current();
    this.clearButton.toggleClass("is-hidden", !this.textarea.value);
    this.presetLabel.setText(current?.name ?? "Presets");
    this.presetButton.toggleClass("is-set", !!current);
  }

  /** Presets to choose from, then Save as preset… and Delete. */
  private presetMenu(e: MouseEvent): void {
    const menu = new Menu();
    const current = this.current();
    const presets = this.store.getPresets();
    for (const p of presets) {
      menu.addItem((i) => {
        i.setTitle(p.name).onClick(() => {
          this.textarea.value = p.query;
          this.commit();
          this.refreshPresets();
        });
        if (p === current) i.setChecked?.(true);
      });
    }
    if (presets.length) menu.addSeparator();
    menu.addItem((i) =>
      i
        .setTitle("Save as preset…")
        .setIcon("save")
        .setDisabled(!this.textarea.value.trim())
        .onClick(() => this.savePreset()),
    );
    if (current) menu.addItem((i) => i.setTitle(`Delete "${current.name}"`).setIcon("trash-2").onClick(() => this.deletePreset(current.name)));
    menu.showAtMouseEvent(e);
  }

  private savePreset(): void {
    if (!this.textarea.value.trim()) return;
    new NameModal(this.app, "Save filter as preset", (name) => {
      const presets = this.store.getPresets().filter((p) => p.name !== name);
      presets.push({ name, query: this.textarea.value });
      presets.sort((a, b) => a.name.localeCompare(b.name));
      this.store.setPresets(presets);
      this.refreshPresets();
    }).open();
  }

  private deletePreset(name: string): void {
    this.store.setPresets(this.store.getPresets().filter((p) => p.name !== name));
    this.refreshPresets();
  }
}
