import { App, Modal } from "obsidian";
import type { NoteChange } from "../migrate/itm";
import { isValidShort } from "../model/projectNote";

/** Type a new short name for a project. */
export class ChangeShortModal extends Modal {
  private value: string;

  constructor(
    app: App,
    private projectName: string,
    private current: string | undefined,
    /** The project that already uses a short, if another one does. */
    private takenBy: (short: string) => string | undefined,
    private onSubmit: (short: string) => unknown,
  ) {
    super(app);
    this.value = current ?? "";
  }

  onOpen(): void {
    this.setTitle(this.current ? "Change short name" : "Short name");
    this.contentEl.addClass("praxis-modal", "praxis-change-short");
    this.contentEl.createEl("p", { cls: "praxis-note", text: `${this.projectName}: used in tasks as +Name.` });
    const input = this.contentEl.createEl("input", { type: "text", cls: "praxis-editor-input praxis-short-input", attr: { "aria-label": "Short name", spellcheck: "false" } });
    input.value = this.value;
    const note = this.contentEl.createDiv({ cls: "praxis-note praxis-short-note" });
    const foot = this.contentEl.createDiv({ cls: "praxis-stamp-foot" });
    foot.createEl("button", { text: "Cancel", attr: { type: "button" } }).addEventListener("click", () => this.close());
    const save = foot.createEl("button", { cls: "mod-cta praxis-short-save", text: "Save", attr: { type: "button" } });
    const problem = (): string | undefined => {
      const v = this.value;
      if (!v) return "Give it a short name.";
      if (!isValidShort(v)) return "A short name is one word, starting with a letter (hyphens are fine).";
      const other = this.takenBy(v);
      if (other) return `+${v} is already used by ${other}.`;
      return undefined;
    };
    const refresh = () => {
      const p = problem();
      const same = this.value === (this.current ?? "");
      note.setText(p ?? (same ? "" : `Tasks will use +${this.value}`));
      note.toggleClass("is-error", !!p && !!this.value);
      save.disabled = !!p || same;
    };
    const submit = () => {
      if (save.disabled) return;
      this.close();
      this.onSubmit(this.value);
    };
    input.addEventListener("input", () => {
      this.value = input.value.trim().replace(/^\+/, "");
      refresh();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        submit();
      }
    });
    save.addEventListener("click", submit);
    refresh();
    window.setTimeout(() => input.select(), 0);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export interface ShortChangeInfo {
  projectName: string;
  old: string;
  now: string;
  /** Tasks still written with +Old, and the notes they're in. */
  tasks: number;
  notes: number;
}

/**
 * Asked when a project's short name has changed and tasks still use the old one.
 * Update all tasks: every +Old becomes +New, after a review (backed up first, with a log and undo).
 * Keep both: +Old stays as a second short name; nothing is rewritten. Closing the window keeps both too.
 */
export class ShortChangedModal extends Modal {
  private decided = false;
  private busy = false;

  constructor(
    app: App,
    private info: ShortChangeInfo,
    private actions: {
      plan: () => Promise<NoteChange[]>;
      apply: (changes: NoteChange[]) => Promise<void>;
      keepBoth: () => Promise<void>;
    },
  ) {
    super(app);
  }

  private plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  onOpen(): void {
    this.contentEl.addClass("praxis-modal", "praxis-short-changed");
    this.renderAsk();
  }

  private renderAsk(): void {
    const { old, now, tasks, notes, projectName } = this.info;
    this.setTitle(`+${old} is now +${now}`);
    const el = this.contentEl;
    el.empty();
    el.createEl("p", { text: `${projectName} has a new short name. ${this.plural(tasks, "task")} in ${this.plural(notes, "note")} still use${tasks === 1 ? "s" : ""} +${old}.` });
    const list = el.createDiv({ cls: "praxis-short-choices" });
    const choice = (cls: string, title: string, desc: string, run: () => void, cta = false) => {
      const b = list.createEl("button", { cls: `praxis-short-choice ${cls}${cta ? " mod-cta" : ""}`, attr: { type: "button" } });
      b.createSpan({ cls: "praxis-short-choice-title", text: title });
      b.createSpan({ cls: "praxis-short-choice-desc", text: desc });
      b.addEventListener("click", run);
      return b;
    };
    const update = choice("is-update", "Update all tasks", `Write +${now} in place of +${old} everywhere. You review the changes first.`, () => void this.renderReview(), true);
    choice("is-keep", "Keep both", `+${old} stays as a second short name. Nothing is rewritten.`, () => this.close());
    el.createDiv({ cls: "praxis-note", text: "Closing this window keeps both." });
    window.setTimeout(() => update.focus(), 0);
  }

  private async renderReview(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const { old, now } = this.info;
    const el = this.contentEl;
    el.empty();
    this.setTitle(`Review: +${old} → +${now}`);
    el.createDiv({ cls: "praxis-empty", text: "Reading your vault…" });
    const changes = await this.actions.plan();
    this.busy = false;
    el.empty();
    const count = changes.reduce((n, c) => n + (c.lines?.length ?? 0), 0);
    if (!count) {
      el.createEl("p", { text: `No task uses +${old} any more.` });
    } else {
      el.createEl("p", { cls: "praxis-note", text: `${this.plural(count, "task")} in ${this.plural(changes.length, "note")}. Every note is copied to a backup first; undo from Settings → Praxis → Maintenance.` });
      const box = el.createDiv({ cls: "praxis-short-review" });
      for (const c of changes) {
        const d = box.createEl("details", { cls: "praxis-short-review-note" });
        if (changes.length <= 3) d.setAttr("open", "");
        const s = d.createEl("summary");
        s.createSpan({ cls: "praxis-short-review-path", text: c.path.replace(/\.md$/, "") });
        s.createSpan({ cls: "praxis-short-review-count", text: String(c.lines?.length ?? 0) });
        for (const l of c.lines ?? []) {
          const pair = d.createDiv({ cls: "praxis-short-review-pair" });
          pair.createDiv({ cls: "praxis-short-review-before", text: l.before.trim() });
          pair.createDiv({ cls: "praxis-short-review-after", text: l.after.trim() });
        }
      }
    }
    const foot = el.createDiv({ cls: "praxis-stamp-foot" });
    foot.createEl("button", { text: "Back", attr: { type: "button" } }).addEventListener("click", () => this.renderAsk());
    const go = foot.createEl("button", { cls: "mod-cta praxis-short-apply", text: count ? `Update ${this.plural(count, "task")}` : "Done", attr: { type: "button" } });
    const apply = async () => {
      if (this.busy) return;
      this.busy = true;
      go.disabled = true;
      this.decided = true;
      if (count) await this.actions.apply(changes);
      this.close();
    };
    go.addEventListener("click", () => void apply());
  }

  onClose(): void {
    this.contentEl.empty();
    // Dismissed without choosing: the old short is kept, so no task loses its project.
    if (!this.decided) void this.actions.keepBoth();
  }
}
