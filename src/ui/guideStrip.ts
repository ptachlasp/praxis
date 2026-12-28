import { buildGuide, GuideSlot, guideSlots, guideStart, GuideTrigger, slotPreview } from "../nl/guide";
import { remindOptions } from "../nl/remindOptions";
import { momentOf, reminderMoment } from "../task/remind";
import { DatePicker } from "./datePicker";

/** Lucide's calendar and clock, drawn here as this file has no `obsidian` import (0.8.14). */
const ICONS: Record<"calendar" | "clock", [string, Record<string, string>][]> = {
  calendar: [["rect", { width: "18", height: "18", x: "3", y: "4", rx: "2" }], ["path", { d: "M16 2v4M8 2v4M3 10h18" }]],
  clock: [["circle", { cx: "12", cy: "12", r: "10" }], ["path", { d: "M12 6v6l4 2" }]],
};
function drawIcon(doc: Document, name: "calendar" | "clock"): SVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(NS, "svg");
  for (const [k, v] of Object.entries({ width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
  for (const [tag, attrs] of ICONS[name]) {
    const el = doc.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.appendChild(el);
  }
  return svg;
}

export interface GuideStripOptions {
  today: () => string;
  linkDates: () => boolean;
  /** The slots are filled in: write this text in place of the trigger. */
  onDone: (insert: string) => void;
  /** Escape: close the strip, leave the text as typed. */
  onCancel: () => void;
  /** The time for date-only reminders (0.8.7); 09:00 if not given. */
  remindTime?: () => string;
  /** The clock, for "in 30 minutes" (tests set it). */
  now?: () => Date;
}

/**
 * The fill-in strip (0.8): a row of small boxes under the text, one per part a repeat or a span
 * needs. Tab and Shift+Tab move between the boxes, Enter (or Tab past the last) writes the result,
 * Escape closes it. Plain DOM, so it works in a note (a CodeMirror widget) and in the windows.
 */
export class GuideStrip {
  readonly el: HTMLElement;
  private inputs: { slot: GuideSlot; input: HTMLInputElement; note: HTMLElement }[] = [];
  private resultEl!: HTMLElement;
  private values: Partial<Record<GuideSlot, string>>;
  /** The reminder list (0.8.7), in place of boxes. */
  private list?: HTMLElement;
  /** "pick" opens the day and time picker (0.8.14); null goes back to typing. */
  private choices: { el: HTMLElement; insert: string | null }[] = [];
  private picker?: DatePicker;
  private at = 0;

  constructor(
    private trigger: GuideTrigger,
    private opts: GuideStripOptions,
  ) {
    const doc = activeDocument;
    this.values = guideStart(trigger);
    if (trigger.kind === "remind") {
      this.el = this.remindList(doc);
      this.resultEl = doc.createElement("span");
      return;
    }
    this.el = doc.createElement("div");
    this.el.className = `praxis-guide is-${trigger.kind}`;
    this.el.setAttribute("role", "group");
    this.el.setAttribute("aria-label", trigger.kind === "span" ? "Span: from and to" : "Repeat: from, until and time");
    const head = doc.createElement("span");
    head.className = "praxis-guide-head";
    head.textContent = trigger.kind === "span" ? "Span" : trigger.repeat ?? "Repeat";
    this.el.append(head);
    for (const s of guideSlots(trigger)) {
      const wrap = doc.createElement("label");
      wrap.className = "praxis-guide-slot";
      wrap.dataset.slot = s.slot;
      const name = doc.createElement("span");
      name.className = "praxis-guide-label";
      name.textContent = s.label;
      const input = doc.createElement("input");
      input.type = "text";
      input.className = "praxis-guide-input";
      input.placeholder = s.placeholder;
      input.spellcheck = false;
      input.value = this.values[s.slot] ?? "";
      input.setAttribute("aria-label", s.optional ? `${s.label} (optional)` : s.label);
      const note = doc.createElement("span");
      note.className = "praxis-guide-note";
      wrap.append(name, input);
      // 0.8.14: a day picker on the day boxes and a time picker on "at".
      const kind = s.slot === "at" ? "time" : s.slot === "from" || s.slot === "until" || s.slot === "to" || s.slot === "on" ? "date" : undefined;
      if (kind) {
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.className = "praxis-guide-pick";
        btn.appendChild(drawIcon(doc, kind === "time" ? "clock" : "calendar"));
        btn.setAttribute("aria-label", kind === "time" ? `Pick a time (${s.label})` : `Pick a day (${s.label})`);
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          this.openSlotPicker(wrap, input, s.slot, kind);
        });
        wrap.append(btn);
      }
      wrap.append(note);
      this.el.append(wrap);
      this.inputs.push({ slot: s.slot, input, note });
      input.addEventListener("input", () => {
        this.values[s.slot] = input.value;
        this.refresh();
      });
      input.addEventListener("keydown", (e) => this.keydown(e, input));
    }
    this.resultEl = doc.createElement("span");
    this.resultEl.className = "praxis-guide-result";
    const done = doc.createElement("button");
    done.type = "button";
    done.className = "praxis-guide-done";
    done.textContent = "Done";
    done.addEventListener("mousedown", (e) => e.preventDefault());
    done.addEventListener("click", () => this.finish());
    const keys = doc.createElement("span");
    keys.className = "praxis-guide-keys";
    keys.textContent = "Tab: next · Enter: done · Esc: close";
    this.el.append(this.resultEl, done, keys);
    // A click on the strip's own background mustn't move the cursor in the text behind it.
    this.el.addEventListener("mousedown", (e) => {
      if ((e.target as Element).tagName !== "INPUT") e.preventDefault();
    });
    this.refresh();
  }

  /**
   * The reminder list (0.8.7): ready-made choices that fit the task, each with the time it would go
   * off, then "Pick a day and time…" (0.8.14) and "Type it in words…". ↑ ↓ move, Enter or a click
   * picks, Escape closes. No key hints in the list itself (0.8.15).
   */
  private remindList(doc: Document): HTMLElement {
    const el = doc.createElement("div");
    el.className = "praxis-guide is-remind praxis-remind-menu";
    el.setAttribute("role", "listbox");
    el.setAttribute("aria-label", "Remind me");
    el.tabIndex = -1;
    const head = doc.createElement("div");
    head.className = "praxis-remind-head";
    head.textContent = "Remind me";
    el.append(head);
    const now = momentOf(this.opts.now ? this.opts.now() : new Date());
    const options = remindOptions(this.trigger.task ?? {}, now, this.opts.remindTime?.() ?? "09:00");
    const add = (label: string, when: string, insert: string | null) => {
      const row = doc.createElement("div");
      row.className = `praxis-remind-option${insert === null ? " is-other" : insert === "pick" ? " is-pick" : ""}`;
      row.setAttribute("role", "option");
      const l = doc.createElement("span");
      l.className = "praxis-remind-label";
      l.textContent = label;
      const w = doc.createElement("span");
      w.className = "praxis-remind-when";
      w.textContent = when;
      // Each row leads with an icon (0.8.15): a clock for a ready-made time, a calendar for the picker.
      const icon = doc.createElement("span");
      icon.className = "praxis-remind-icon";
      if (insert !== null) icon.append(drawIcon(doc, insert === "pick" ? "calendar" : "clock"));
      row.append(icon, l, w);
      // The picker and words rows stand apart from the ready-made times.
      if (insert === "pick" || (insert === null && !el.querySelector(".is-pick"))) row.classList.add("is-first-extra");
      const i = this.choices.length;
      row.addEventListener("mousedown", (e) => e.preventDefault());
      row.addEventListener("mousemove", () => this.highlight(i));
      row.addEventListener("click", () => this.pick(i));
      this.choices.push({ el: row, insert });
      el.append(row);
    };
    for (const o of options) add(o.label, o.whenLabel, `remind ${o.text}`);
    // A repeating task needs a reminder that moves with it, so no fixed day for those.
    if (!this.trigger.task?.repeat) add("Pick a day and time…", "", "pick");
    add("Type it in words…", "e.g. 2 days before at 18:00", null);
    el.addEventListener("keydown", (e) => this.listKey(e));
    this.list = el;
    this.highlight(0);
    return el;
  }

  /** A day or time picked for one box (0.8.14). */
  openSlotPicker(wrap: HTMLElement, input: HTMLInputElement, slot: GuideSlot, kind: "date" | "time"): DatePicker {
    this.picker?.close();
    const today = this.opts.today();
    const typed = /^\d{4}-\d{2}-\d{2}$/.test(input.value.trim()) ? input.value.trim() : undefined;
    this.picker = new DatePicker(wrap, {
      today,
      current: typed,
      time: kind === "time" && /^\d{1,2}:\d{2}$/.test(input.value.trim()) ? input.value.trim().padStart(5, "0") : undefined,
      mode: kind,
      onPick: (date, time) => {
        this.picker = undefined;
        input.value = kind === "time" ? time ?? "" : date;
        this.values[slot] = input.value;
        this.refresh();
        input.focus();
      },
      onCancel: () => {
        this.picker = undefined;
        input.focus();
      },
    });
    this.picker.el.classList.add("is-in-strip");
    return this.picker;
  }

  private highlight(i: number): void {
    this.at = Math.max(0, Math.min(i, this.choices.length - 1));
    this.choices.forEach((c, j) => {
      c.el.classList.toggle("is-selected", j === this.at);
      c.el.setAttribute("aria-selected", String(j === this.at));
    });
  }

  private pick(i: number): void {
    const c = this.choices[i];
    if (!c) return;
    // "Type it in words…": back to the text, to carry on in words ("remind me 2 days before at 6pm").
    if (c.insert === null) this.opts.onCancel();
    else if (c.insert === "pick") this.openPicker();
    else this.opts.onDone(c.insert);
  }

  /** "Pick a day and time…" (0.8.14): a small month and a time row in place of the choices. */
  openPicker(): DatePicker | undefined {
    const list = this.list;
    if (!list) return undefined;
    list.classList.add("is-picking");
    const now = momentOf(this.opts.now ? this.opts.now() : new Date());
    const task = this.trigger.task ?? {};
    this.picker = new DatePicker(list, {
      today: now.slice(0, 10),
      current: now.slice(0, 10),
      time: this.opts.remindTime?.() ?? "09:00",
      mode: "datetime",
      needTime: true,
      inline: true,
      check: (date, time) => {
        const when = reminderMoment(task, { kind: "fixed", date, time: time ?? "" }, { defaultTime: "09:00" });
        return !when || when <= now ? "That time has passed." : undefined;
      },
      onPick: (date, time) => this.opts.onDone(`remind ${date} ${time}`),
      onCancel: () => {
        this.picker = undefined;
        list.classList.remove("is-picking");
        list.focus();
      },
    });
    return this.picker;
  }

  private listKey(e: KeyboardEvent): void {
    if (e.isComposing) return;
    // Keys in the picker are its own; they still don't reach the note or window behind.
    if (this.picker?.isOpen && this.picker.el.contains(e.target as Node)) {
      e.stopPropagation();
      return;
    }
    const stop = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.key === "ArrowDown" || (e.key === "Tab" && !e.shiftKey)) {
      stop();
      this.highlight(this.at + 1);
    } else if (e.key === "ArrowUp" || (e.key === "Tab" && e.shiftKey)) {
      stop();
      this.highlight(this.at - 1);
    } else if (e.key === "Enter") {
      stop();
      this.pick(this.at);
    } else if (e.key === "Escape") {
      stop();
      this.opts.onCancel();
    } else {
      e.stopPropagation();
    }
  }

  /** True while one of the strip's boxes (or the reminder list) has the cursor. */
  get focused(): boolean {
    if (this.list) return this.list.contains(this.list.ownerDocument.activeElement);
    const active = this.el.ownerDocument.activeElement;
    return this.inputs.some((i) => i.input === active) || (!!this.picker?.isOpen && this.picker.el.contains(active));
  }

  /** Puts the cursor in the first empty box (or the first one). */
  focusFirst(): void {
    if (this.list) {
      this.list.focus();
      return;
    }
    const first = this.inputs.find((i) => !i.input.value) ?? this.inputs[0];
    first?.input.focus();
  }

  private keydown(e: KeyboardEvent, input: HTMLInputElement): void {
    if (e.isComposing) return;
    const at = this.inputs.findIndex((i) => i.input === input);
    const stop = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.key === "Escape") {
      stop();
      this.opts.onCancel();
    } else if (e.key === "Enter") {
      stop();
      this.finish();
    } else if (e.key === "Tab") {
      stop();
      const next = this.inputs[at + (e.shiftKey ? -1 : 1)];
      if (next) next.input.focus();
      else if (!e.shiftKey) this.finish();
    } else {
      // Typing here is not typing in the note or window behind.
      e.stopPropagation();
    }
  }

  private result() {
    return buildGuide(this.trigger, this.values, this.opts.today(), this.opts.linkDates());
  }

  private refresh(): void {
    const today = this.opts.today();
    for (const { slot, input, note } of this.inputs) {
      const p = slotPreview(slot, input.value, today);
      note.textContent = p.text;
      note.classList.toggle("is-error", !p.ok);
      input.setAttribute("aria-invalid", String(!p.ok));
    }
    const r = this.result();
    this.resultEl.textContent = r.insert ? `→ ${r.insert}` : "";
  }

  /** Writes the result, or moves to the box that stops it. */
  finish(): void {
    if (this.list) {
      this.pick(this.at);
      return;
    }
    const r = this.result();
    if (r.insert) {
      this.opts.onDone(r.insert);
      return;
    }
    const bad = this.inputs.find((i) => i.slot === r.bad);
    if (bad) {
      bad.note.textContent = r.message ?? "";
      bad.note.classList.add("is-error");
      bad.input.setAttribute("aria-invalid", "true");
      bad.input.focus();
    }
  }
}
