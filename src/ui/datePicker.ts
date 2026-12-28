import { miniMonthDays } from "../calendar/agenda";
import { humanDate, startOfMonth, weekOrder } from "../task/datetime";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export interface DatePickerOptions {
  today: string;
  /** The task's current day, marked in the grid. */
  current?: string;
  /**
   * Called with the picked day (and, with a time row, the time; none for "No time").
   * In "time" mode the day is "".
   */
  onPick: (date: string, time?: string) => void;
  /**
   * 0.8.14: "date" (a click picks the day, as before), "datetime" (a day and a time row, then Set)
   * or "time" (only the time row).
   */
  mode?: "date" | "datetime" | "time";
  /** The time to start with in the time row. */
  time?: string;
  /** A time must be given (reminders, snooze): no "No time" choice. */
  needTime?: boolean;
  /** Ready-made times as small buttons; four through the day if not given. */
  timeChoices?: string[];
  /** Drawn in place, not as a popover; a click outside doesn't close it. */
  inline?: boolean;
  /** No Set or Cancel: the host reads `value()` (Snooze → Custom…). */
  bare?: boolean;
  /** Checks a choice before it's taken: return the problem to show, or nothing. */
  check?: (date: string, time?: string) => string | undefined;
  /** Called when the picker closes without a pick (Escape, a click outside). */
  onCancel?: () => void;
  /** Obsidian's setIcon, passed in so this file needs no `obsidian` import. */
  setIcon?: (el: HTMLElement, icon: string) => void;
}

/** The first of the month `by` months on from `month`'s. */
export function shiftMonth(month: string, by: number): string {
  const d = new Date(`${startOfMonth(month)}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 10);
}

/**
 * A small month calendar in a popover (0.8.1), for Postpone → Pick a date… in the edit window.
 * Days before today can't be picked. Arrow keys move between days, Enter picks, Escape closes.
 */
export class DatePicker {
  readonly el: HTMLElement;
  private month: string;
  private focusDate: string;
  /** The day chosen so far (datetime mode). */
  private chosen?: string;
  private gridEl!: HTMLElement;
  private timeInput?: HTMLInputElement;
  private errorEl?: HTMLElement;
  private readonly mode: "date" | "datetime" | "time";
  private outside = (e: MouseEvent) => {
    if (!this.el.contains(e.target as Node)) this.cancel();
  };

  constructor(private parent: HTMLElement, private opts: DatePickerOptions) {
    this.mode = opts.mode ?? "date";
    const start = opts.current && opts.current >= opts.today ? opts.current : opts.today;
    this.month = startOfMonth(start);
    this.focusDate = start;
    this.chosen = this.mode === "datetime" ? start : undefined;
    const doc = parent.ownerDocument;
    this.el = doc.createElement("div");
    this.el.className = `${opts.inline ? "praxis-date-inline" : "praxis-date-popover"} praxis-mini-month is-${this.mode}`;
    this.el.setAttribute("role", opts.inline ? "group" : "dialog");
    this.el.setAttribute("aria-label", this.mode === "time" ? "Pick a time" : this.mode === "datetime" ? "Pick a day and time" : "Pick a date");
    parent.appendChild(this.el);
    this.el.addEventListener("keydown", (e) => this.key(e));
    this.gridEl = this.make(this.el, "div", "praxis-picker-month");
    if (this.mode === "time") this.gridEl.remove();
    else this.draw();
    if (this.mode !== "date") this.timeRow();
    // Wait a tick so the click that opened the picker doesn't close it.
    if (!opts.inline) window.setTimeout(() => doc.addEventListener("mousedown", this.outside, true), 0);
    // Keep it in view when the window scrolls (a field low down, a phone).
    if (!opts.bare) window.setTimeout(() => this.el.scrollIntoView?.({ block: "nearest" }), 0);
    if (this.mode === "time") window.setTimeout(() => this.timeInput?.focus(), 0);
    else if (!opts.bare) this.focusDay();
  }

  /** The day and time as they stand (datetime and time modes). */
  value(): { date: string; time?: string } {
    return { date: this.mode === "time" ? "" : this.chosen ?? this.focusDate, time: this.timeInput?.value || undefined };
  }

  /** The time row (0.8.14): a time box (the system's clock on phones), ready-made times, then Set. */
  private timeRow(): void {
    const row = this.make(this.el, "div", "praxis-picker-time");
    const label = this.make(row, "label", "praxis-picker-time-label");
    this.make(label, "span", "praxis-picker-time-name", "Time");
    const input = this.make(label, "input", "praxis-picker-time-input");
    input.type = "time";
    input.value = this.opts.time ?? "";
    this.timeInput = input;
    const chips = this.make(row, "div", "praxis-picker-chips");
    const choices = this.opts.timeChoices ?? ["09:00", "12:00", "15:00", "18:00"];
    const mark = () => chips.querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.classList.toggle("is-on", (b.dataset.time ?? "") === input.value));
    const chip = (text: string, value: string) => {
      const b = this.make(chips, "button", "praxis-picker-chip", text);
      b.type = "button";
      b.dataset.time = value;
      b.addEventListener("click", () => {
        input.value = value;
        mark();
        this.showError("");
        // In time mode a ready-made time is the choice.
        if (this.mode === "time" && value && !this.opts.bare) this.commit();
      });
    };
    for (const t of choices) chip(t, t);
    if (!this.opts.needTime && this.mode === "datetime") chip("No time", "");
    input.addEventListener("input", () => {
      mark();
      this.showError("");
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !this.opts.bare) {
        e.preventDefault();
        e.stopPropagation();
        this.commit();
      }
    });
    mark();
    this.errorEl = this.make(this.el, "div", "praxis-picker-error");
    if (this.opts.bare) return;
    const foot = this.make(this.el, "div", "praxis-picker-foot");
    const cancel = this.make(foot, "button", "praxis-picker-cancel", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("click", () => this.cancel());
    const set = this.make(foot, "button", "mod-cta praxis-picker-set", "Set");
    set.type = "button";
    set.addEventListener("click", () => this.commit());
  }

  /** Shows a problem under the time row. */
  showError(text: string): void {
    if (this.errorEl) this.errorEl.textContent = text;
  }

  /** Takes the day and time (Set, Enter in the time box). */
  commit(): void {
    const { date, time } = this.value();
    if (this.opts.needTime && !time) return this.showError("Pick a time.");
    if (this.mode === "time" && !time) return this.showError("Pick a time.");
    const problem = this.opts.check?.(date, time);
    if (problem) return this.showError(problem);
    this.close();
    this.opts.onPick(date, time);
  }

  get isOpen(): boolean {
    return !!this.el.parentElement;
  }

  close(): void {
    this.parent.ownerDocument.removeEventListener("mousedown", this.outside, true);
    this.el.remove();
  }

  cancel(): void {
    if (!this.isOpen) return;
    this.close();
    this.opts.onCancel?.();
  }

  private pick(date: string): void {
    if (date < this.opts.today) return;
    if (this.mode === "datetime") {
      // A day and a time: the click chooses the day; Set (or Enter in the time box) takes both.
      this.chosen = date;
      this.focusDate = date;
      if (startOfMonth(date) !== this.month) this.month = startOfMonth(date);
      this.draw();
      this.focusDay();
      return;
    }
    this.close();
    this.opts.onPick(date);
  }

  private make<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
    const el = parent.ownerDocument.createElement(tag);
    el.className = cls;
    if (text !== undefined) el.textContent = text;
    parent.appendChild(el);
    return el;
  }

  private draw(): void {
    const el = this.gridEl;
    while (el.firstChild) el.removeChild(el.firstChild);
    const { today } = this.opts;
    const current = this.mode === "datetime" ? this.chosen : this.opts.current;
    const year = Number(today.slice(0, 4));
    const head = this.make(el, "div", "praxis-mini-month-head");
    this.make(head, "span", "praxis-mini-month-title", `${MONTHS[Number(this.month.slice(5, 7)) - 1]} ${this.month.slice(0, 4)}`);
    for (const [icon, label, by] of [["chevron-left", "Previous month", -1], ["chevron-right", "Next month", 1]] as const) {
      const b = this.make(head, "button", "clickable-icon praxis-mini-month-nav");
      b.type = "button";
      b.setAttribute("aria-label", label);
      if (this.opts.setIcon) this.opts.setIcon(b, icon);
      else b.textContent = by < 0 ? "‹" : "›";
      b.addEventListener("click", () => {
        this.month = shiftMonth(this.month, by);
        this.focusDate = this.month < startOfMonth(today) ? today : this.month === startOfMonth(today) ? today : this.month;
        this.draw();
      });
    }
    const grid = this.make(el, "div", "praxis-mini-month-grid");
    grid.setAttribute("role", "grid");
    for (const w of weekOrder(["S", "M", "T", "W", "T", "F", "S"])) this.make(grid, "span", "praxis-mini-month-weekday", w).setAttribute("aria-hidden", "true");
    for (const date of miniMonthDays(this.month)) {
      const b = this.make(grid, "button", "praxis-mini-day", String(Number(date.slice(8))));
      b.type = "button";
      b.dataset.date = date;
      b.setAttribute("aria-label", humanDate(date, year));
      b.tabIndex = date === this.focusDate ? 0 : -1;
      if (date.slice(0, 7) !== this.month.slice(0, 7)) b.classList.add("is-other-month");
      if (date === today) b.classList.add("is-today");
      if (date === current) b.classList.add("is-current");
      if (date < today) {
        b.classList.add("is-past");
        b.disabled = true;
      }
      b.addEventListener("click", () => this.pick(date));
    }
  }

  private focusDay(): void {
    const b = this.gridEl.querySelector<HTMLButtonElement>(`button[data-date="${this.focusDate}"]`);
    b?.focus();
  }

  private key(e: KeyboardEvent): void {
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key === "Escape" && !this.opts.bare) {
      e.preventDefault();
      e.stopPropagation();
      this.cancel();
      return;
    }
    // Keys in the time box are its own.
    if (e.target === this.timeInput) return;
    const by = moves[e.key];
    if (by === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const d = new Date(`${this.focusDate}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + by);
    const next = d.toISOString().slice(0, 10);
    if (next < this.opts.today) return;
    this.focusDate = next;
    if (startOfMonth(next) !== this.month) {
      this.month = startOfMonth(next);
      this.draw();
    } else {
      this.el.querySelectorAll<HTMLButtonElement>("button.praxis-mini-day").forEach((b) => (b.tabIndex = b.dataset.date === next ? 0 : -1));
    }
    this.focusDay();
  }
}
