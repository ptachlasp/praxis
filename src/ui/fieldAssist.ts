import { setProjectColour } from "./ink";
import { displayName } from "../model/build";
import { Project } from "../model/types";
import { acceptFieldHint, acceptProject, fieldHint, matchProjects, plusQuery } from "../nl/fieldSuggest";
import { parseQuickAdd, Suggestion } from "../nl/suggest";
import { RemindableTask } from "../task/remind";
import { guideTrigger, GuideTrigger, offerLabel } from "../nl/guide";
import { GuideStrip } from "./guideStrip";
import { projectStamp } from "./iconPicker";
import { projectColour } from "./render";

export interface AssistOptions {
  today: () => string;
  linkDates: () => boolean;
  projects: () => Iterable<Project>;
  /** Offer the date hint (off for the Projects field). */
  dates?: boolean;
  /**
   * Called when a date hint is accepted. Return true if it was handled (the edit window moves the
   * date into its own field); otherwise the phrase is replaced in the text, as in a note.
   */
  onHint?: (hint: Suggestion) => boolean;
  /** Only the fill-in strip: no date hint, no + list (0.8.11, the edit window's When field). */
  stripOnly?: boolean;
  /** The time for date-only reminders, from settings (0.8.7). */
  remindTime?: () => string;
  /** The task's dates held in other fields (the edit window), which reminders count from (0.8.4). */
  remindFrom?: () => RemindableTask;
  /** Whether the task's day is held outside the box: "every monday" then brings no first day (0.8.21). */
  hasDay?: () => boolean;
  /**
   * Whether to offer a hint or strip of this kind (0.8.14: Quick add offers nothing for a field
   * set or cleared by hand). Hints: when, deadline, repeat, remind, gap; strips: repeat, span, remind.
   */
  allow?: (kind: string) => boolean;
}

const MAX_ITEMS = 8;

/**
 * The suggestions a note offers, for a plain text box (0.7.11): the date hint under the box
 * (Tab or tap to use it, Escape to dismiss) and the "+" project list (arrows, Enter or Tab to pick).
 */
export class FieldAssist {
  readonly hintEl: HTMLElement;
  readonly listEl: HTMLElement;
  /** The fill-in strip for repeats and spans (0.8), under the hint row. */
  readonly guideEl: HTMLElement;
  private guide?: GuideTrigger;
  private strip?: GuideStrip;
  private stripKey = "";
  private hint?: Suggestion;
  private items: Project[] = [];
  private selected = 0;
  private plus?: { start: number; query: string };
  private escaping = false;
  private silent = false;
  private readonly onKey = (e: KeyboardEvent) => this.keydown(e);

  constructor(
    private input: HTMLInputElement | HTMLTextAreaElement,
    /** The box the list hangs under (made position: relative). */
    wrap: HTMLElement,
    /** The hint row goes after this element. */
    after: HTMLElement,
    private opts: AssistOptions,
  ) {
    wrap.addClass("praxis-assist-wrap");
    this.listEl = wrap.createDiv({ cls: "praxis-assist-list is-hidden", attr: { role: "listbox", "aria-label": "Projects" } });
    this.hintEl = createDiv();
    this.hintEl.className = "praxis-assist-hint is-hidden";
    after.insertAdjacentElement("afterend", this.hintEl);
    this.guideEl = createDiv();
    this.guideEl.className = "praxis-assist-guide is-hidden";
    this.hintEl.insertAdjacentElement("afterend", this.guideEl);
    // Leaving the strip for somewhere else closes it.
    this.guideEl.addEventListener("focusout", () => window.setTimeout(() => {
      if (!this.strip?.focused && this.input.ownerDocument.activeElement !== this.input) this.hide();
    }, 150));
    input.setAttr("autocomplete", "off");
    input.addEventListener("input", () => {
      if (!this.silent) this.update();
    });
    input.addEventListener("blur", () => window.setTimeout(() => {
      // The cursor moved into the strip, or came straight back to the box: it stays.
      if (!this.strip?.focused && this.input.ownerDocument.activeElement !== this.input) this.hide();
    }, 150));
    // Window, capture phase: runs before the window's own key handling (Escape closing it).
    window.addEventListener("keydown", this.onKey, true);
  }

  /** Stop listening (the window has closed). */
  destroy(): void {
    window.removeEventListener("keydown", this.onKey, true);
  }

  /** True while the Escape that closed a hint or the list is being handled, so the window stays open. */
  justEscaped(): boolean {
    return this.escaping;
  }

  private escaped(): void {
    this.escaping = true;
    window.setTimeout(() => (this.escaping = false), 0);
    this.hide();
  }

  get open(): boolean {
    return !!this.hint || this.items.length > 0 || !!this.guide;
  }

  /** Works the suggestions out again from the text and cursor. */
  update(): void {
    const text = this.input.value;
    const cursor = this.input.selectionStart ?? text.length;
    this.plus = this.opts.stripOnly ? undefined : plusQuery(text, cursor);
    this.items = this.plus ? matchProjects(this.opts.projects(), this.plus.query).slice(0, MAX_ITEMS) : [];
    this.selected = 0;
    this.hint = !this.items.length && this.opts.dates !== false && !this.opts.stripOnly ? fieldHint(text, cursor, this.opts.today(), this.opts.linkDates(), this.opts.remindFrom?.(), this.opts.hasDay?.()) : undefined;
    this.guide = !this.items.length && this.opts.dates !== false && !/\n/.test(text) ? guideTrigger(text, cursor, (before) => {
      const t = parseQuickAdd(before, this.opts.today(), false);
      const other = this.opts.remindFrom?.();
      return {
        scheduled: t?.scheduled ?? other?.scheduled,
        deadline: t?.deadline ?? other?.deadline,
        repeat: t?.repeat ?? other?.repeat,
      };
    }) : undefined;
    if (this.opts.allow) {
      if (this.hint && this.hint.kind !== "notice" && (!this.opts.allow(this.hint.kind) || (this.hint.repeat && !this.opts.allow("repeat")))) this.hint = undefined;
      if (this.guide && !this.opts.allow(this.guide.kind)) this.guide = undefined;
    }
    this.render();
  }

  hide(): void {
    this.guide = undefined;
    this.hint = undefined;
    this.items = [];
    this.render();
  }

  private render(): void {
    const hint = this.hintEl;
    hint.empty();
    hint.toggleClass("is-hidden", !this.hint);
    if (this.hint) {
      const pill = hint.createSpan({ cls: "praxis-hint" });
      if (this.hint.kind === "notice") {
        pill.addClass("is-notice");
        pill.setText(this.hint.label);
      } else if (this.hint.label.startsWith("✓")) {
        pill.addClass("is-confirmed");
        pill.setText(this.hint.label);
      } else {
        pill.setAttr("aria-label", "Press Tab (or tap) to use this date");
        pill.createSpan({ cls: "praxis-hint-label", text: `→ ${this.hint.label}` });
        pill.createEl("kbd", { cls: "praxis-hint-key", text: "Tab" });
        pill.addEventListener("mousedown", (e) => {
          e.preventDefault();
          this.acceptHint();
        });
      }
    }
    this.renderGuide();
    const list = this.listEl;
    list.empty();
    list.toggleClass("is-hidden", !this.items.length);
    this.items.forEach((p, i) => {
      const item = list.createDiv({ cls: "praxis-assist-item praxis-project-suggestion", attr: { role: "option", "aria-selected": String(i === this.selected) } });
      item.toggleClass("is-selected", i === this.selected);
      const colour = projectColour(p);
      if (colour) setProjectColour(item, colour);
      projectStamp(item, p).addClass("is-small");
      item.createSpan({ cls: "praxis-suggest-short", text: p.short });
      item.createSpan({ cls: "praxis-suggest-title", text: displayName(p) });
      item.addEventListener("mousedown", (e) => {
        e.preventDefault();
        this.pick(i);
      });
    });
  }

  /** The strip under the box: shown as soon as a repeat or "span" is typed; "from" only offers it. */
  private renderGuide(): void {
    const g = this.guide;
    const key = g ? `${g.kind}|${g.from}|${g.to}|${g.repeat ?? ""}|${g.date ?? ""}|${g.time ?? ""}|${g.offer}` : "";
    if (key === this.stripKey) return;
    this.stripKey = key;
    this.strip = undefined;
    this.guideEl.replaceChildren();
    this.guideEl.classList.toggle("is-hidden", !g);
    if (!g) return;
    if (g.offer) {
      const pill = createSpan();
      pill.className = "praxis-hint is-guide-offer";
      pill.setAttribute("aria-label", g.kind === "remind" ? "Press Tab (or tap) to fill in a reminder" : "Press Tab (or tap) to fill in a span");
      const label = createSpan();
      label.className = "praxis-hint-label";
      label.textContent = offerLabel(g);
      const k = createEl("kbd");
      k.className = "praxis-hint-key";
      k.textContent = "Tab";
      pill.append(label, k);
      pill.addEventListener("mousedown", (e) => {
        e.preventDefault();
        this.openGuide();
      });
      this.guideEl.append(pill);
      return;
    }
    this.mountStrip(g);
  }

  private mountStrip(g: GuideTrigger): GuideStrip {
    this.strip = new GuideStrip(g, {
      today: this.opts.today,
      linkDates: this.opts.linkDates,
      onDone: (insert) => this.guideDone(g, insert),
      remindTime: this.opts.remindTime,
      onCancel: () => {
        this.escaped();
        this.input.focus();
      },
    });
    this.guideEl.replaceChildren(this.strip.el);
    return this.strip;
  }

  /** Tab (or a tap on the offer): the cursor goes into the strip's first box. */
  openGuide(): void {
    if (!this.guide) return;
    (this.strip ?? this.mountStrip(this.guide)).focusFirst();
  }

  /** The strip is filled in: its text replaces the words that opened it, like an accepted hint. */
  private guideDone(g: GuideTrigger, insert: string): void {
    const kind = g.kind === "remind" ? "remind" : /^(?:\[\[)?\d{4}-/.test(insert) ? "when" : "repeat";
    const hint: Suggestion = { kind, from: g.from, to: g.to, insert, label: insert };
    this.hide();
    if (this.opts.onHint?.(hint)) return;
    const next = acceptFieldHint(this.input.value, g.to, hint);
    const text = /\s$/.test(next.text) ? next.text : `${next.text} `;
    this.setText(text, text.length);
  }

  private keydown(e: KeyboardEvent): void {
    // Any other key means the Escape is over (its timer may not have run yet).
    if (e.key !== "Escape") this.escaping = false;
    // Escape inside the strip closes the strip, not the window.
    if (e.key === "Escape" && this.guideEl.contains(e.target as Node | null)) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      this.escaped();
      this.input.focus();
      return;
    }
    if (e.target !== this.input || e.isComposing || !this.open) return;
    const stop = () => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    };
    if (this.items.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        stop();
        const n = this.items.length;
        this.selected = (this.selected + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
        this.render();
      } else if ((e.key === "Enter" || e.key === "Tab") && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        stop();
        this.pick(this.selected);
      } else if (e.key === "Escape") {
        stop();
        this.escaped();
      }
      return;
    }
    if (e.key === "Tab" && !e.shiftKey && this.guide) {
      stop();
      this.openGuide();
    } else if (e.key === "Tab" && !e.shiftKey && this.hint && this.hint.kind !== "notice") {
      stop();
      this.acceptHint();
    } else if (e.key === "Escape") {
      stop();
      this.escaped();
    } else if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
      this.hide();
    }
  }

  /** Uses the hint: the phrase becomes Praxis's form, or the window takes it into a field. */
  acceptHint(): void {
    const hint = this.hint;
    if (!hint || hint.kind === "notice") return;
    this.hide();
    if (this.opts.onHint?.(hint)) return;
    const cursor = this.input.selectionStart ?? this.input.value.length;
    const next = acceptFieldHint(this.input.value, cursor, hint);
    this.setText(next.text, next.cursor);
  }

  /** Puts "+Short " in place of the "+" being typed. */
  pick(i: number): void {
    const p = this.items[i];
    if (!p || !this.plus) return;
    const cursor = this.input.selectionStart ?? this.input.value.length;
    const next = acceptProject(this.input.value, this.plus.start, cursor, p.short!);
    this.hide();
    this.setText(next.text, next.cursor);
  }

  /** Changes the text as if typed (the window's own listeners see it), without re-suggesting. */
  setText(text: string, cursor: number): void {
    this.input.value = text;
    this.input.setSelectionRange(cursor, cursor);
    this.silent = true;
    try {
      this.input.dispatchEvent(new Event("input", { bubbles: true }));
    } finally {
      this.silent = false;
    }
    this.input.focus();
  }
}
