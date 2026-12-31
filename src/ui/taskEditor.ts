import { setProjectColour } from "./ink";
import { App, Menu, Modal, Platform, setIcon } from "obsidian";
import { displayName } from "../model/build";
import { IndexedTask, Model, Project } from "../model/types";
import { describeSchedule } from "../nl/suggest";
import { parseRepeatWords, parseWhen, parseWhenRepeat, repeatStart, scheduleOf } from "../nl/when";
import { addDays, humanDate, minutesToTime, timeToMinutes, showTime } from "../task/datetime";
import { formatGap, formatSchedule } from "../task/format";
import { StepEdit } from "../task/steps";
import { describeGap, gapPhrase } from "../nl/suggest";
import { postponePatch } from "../task/postpone";
import { updateTaskLine } from "../task/update";
import { isClosed, ParsedTask, Schedule, STATUS_LABEL, StepGap, TaskPatch, TaskStatus } from "../task/types";
import { removePhrase } from "../nl/fieldSuggest";
import { TitleToken, tokenJustTyped, trailingTokens } from "../nl/titleTokens";
import { Suggestion } from "../nl/suggest";
import { parseRemindWords, remindDefaultTime, remindLabel } from "../nl/remindWords";
import { formatReminders, RemindableTask } from "../task/remind";
import { keepAboveKeyboard } from "./aboveKeyboard";
import { segmented, taskStatusTone, toneColour } from "./controls";
import { DatePicker } from "./datePicker";
import { firstIcon } from "./viewBar";
import { FieldAssist } from "./fieldAssist";
import { projectStamp } from "./iconPicker";
import { projectColour } from "./render";

export interface TaskEdit {
  /** Changes to everything except the status. */
  patch: TaskPatch;
  /** The steps, in order, when they changed (0.8.11). */
  steps?: StepEdit[];
  /** Set when the status changed. */
  status?: TaskStatus;
  /** The whole note, when it changed (empty removes it). */
  note?: string;
}

/** What the window can do besides saving; each button shows only when given. */
export interface TaskEditorActions {
  /** Opens the task's note at its line. */
  open?: () => void;
  /** Deletes the task (it asks first where needed). */
  delete?: () => void;
  /** "Next week" as Praxis reads it, for the Postpone menu. */
  nextWeek?: string;
}

export function scheduleText(t: Pick<ParsedTask, "scheduled" | "durationMinutes">): string {
  const s = t.scheduled;
  if (!s) return "";
  if (s.start && !s.end && !s.endDate && t.durationMinutes) {
    return formatSchedule({ ...s, linked: false, end: minutesToTime(timeToMinutes(s.start) + t.durationMinutes) });
  }
  return formatSchedule({ ...s, linked: false });
}

/** The statuses in the drop-down (0.8.2); Done is also the tick box. */
const STATUSES: TaskStatus[] = ["todo", "doing", "waiting", "done", "cancelled"];
/** Each status's icon in the status control (0.8.15); older and newer Lucide names, first found wins. */
const STATUS_ICONS: Record<string, string[]> = {
  todo: ["circle"],
  doing: ["circle-dot", "target", "circle"],
  waiting: ["circle-pause", "pause-circle", "pause"],
  done: ["circle-check", "check-circle-2", "check-circle", "check"],
  cancelled: ["circle-x", "x-circle", "x"],
};
/** Lowest to highest, left to right (0.8.1); each with rising bars (0 to 3). */
const PRIORITIES: [string, string, number][] = [["", "None", 0], ["3", "Low", 1], ["2", "Medium", 2], ["1", "High", 3]];

/**
 * Edits one task in a small window. Dates and times can be typed in plain
 * language. Only the fields you change are written back.
 */
export class TaskEditorModal extends Modal {
  private fields: Record<string, string> = {};
  private initial: Record<string, string> = {};
  private previews: Record<string, HTMLElement> = {};
  private inputs: Record<string, HTMLInputElement | HTMLTextAreaElement> = {};
  private errors = new Set<string>();
  private saveButton?: HTMLButtonElement;
  private raw?: HTMLElement;
  private rawTimer = 0;
  private saved = false;
  private showPriority?: () => void;
  private picker?: DatePicker;
  private postponeButton?: HTMLButtonElement;
  private assists: FieldAssist[] = [];
  private statusEls: { box?: HTMLInputElement; group?: HTMLElement } = {};
  /** Steps in order (0.8.11): `from` is an existing step's position. */
  private steps: { from?: number; title: string; when: string }[] = [];
  private initialSteps = "[]";
  private stepsEl?: HTMLElement;

  constructor(
    app: App,
    private task: ParsedTask & { note?: string },
    private model: Model,
    private today: string,
    private onSave: (edit: TaskEdit) => void,
    /** Shown after where the task is, e.g. the date of one occurrence. */
    private heading?: string,
    private actions: TaskEditorActions = {},
  ) {
    super(app);
  }

  private stopKeyboard?: () => void;

  onOpen(): void {
    this.stopKeyboard = keepAboveKeyboard(this, this.contentEl);
    const t = this.task;
    this.modalEl?.addClass?.("praxis-task-editor-modal");
    this.contentEl.addClass("praxis-modal", "praxis-task-editor");
    this.contentEl.setAttr("aria-label", "Edit task");
    this.initial = {
      title: t.title,
      status: t.status,
      projects: t.projects.filter((p) => p.trailing).map((p) => p.name).join(" "),
      when: scheduleText(t),
      deadline: t.deadline ? `${t.deadline.date}${t.deadline.time ? ` ${t.deadline.time}` : ""}` : "",
      repeat: t.repeat ?? "",
      until: t.until ?? "",
      skip: (t.skip ?? []).join(", "),
      remind: t.reminders?.length ? formatReminders(t.reminders).replace(/^remind /, "") : "",
      priority: t.priority ? String(t.priority) : "",
      note: t.note ?? "",
    };
    this.fields = { ...this.initial };

    this.header();
    this.titleRow();

    const grid = this.contentEl.createDiv({ cls: "praxis-editor-grid praxis-editor-rows" });
    this.statusField(grid);
    this.textField(grid, "when", "When", "e.g. tue 2pm +2h, tomorrow, 3 Nov..7 Nov");
    this.textField(grid, "deadline", "Deadline", "e.g. fri, 15 dec 5pm");
    this.textField(grid, "repeat", "Repeats", "e.g. weekly, every monday");
    // 0.8.11: a repeat's last day and its skipped days, shown once it repeats.
    this.textField(grid, "until", "Until", "e.g. 20 dec");
    this.textField(grid, "skip", "Skipped", "e.g. 10 nov, 17 nov");
    this.syncRepeatRows();
    this.contentEl.addEventListener("input", () => this.syncRepeatRows());
    this.textField(grid, "remind", "Reminder", "e.g. 15 min before, in 2 hours");
    this.projectField(grid);
    this.priorityField(grid);
    this.stepsField(this.contentEl);
    // 0.8.1: the note sits under the panel, as in Quick add, then the line as it will be written.
    this.noteField(this.contentEl);
    this.raw = this.contentEl.createEl("pre", { cls: "praxis-raw praxis-editor-raw", attr: { "aria-label": "The task line as it will be written" } });

    this.footer();
    for (const key of Object.keys(this.previews)) this.refresh(key);
    const later = () => {
      window.clearTimeout(this.rawTimer);
      this.rawTimer = window.setTimeout(() => this.showRaw(), 0);
    };
    this.contentEl.addEventListener("input", later);
    this.contentEl.addEventListener("click", later);
    this.showRaw();
  }

  /** The task line as saving would write it now (0.8.1). Kept as it was while a field can't be read. */
  private showRaw(): void {
    if (!this.raw || this.errors.size) return;
    const edit = this.collect();
    let line = this.task.line;
    try {
      line = updateTaskLine(this.task.line, { ...edit.patch, ...(edit.status ? { status: edit.status } : {}) });
    } catch {
      // Not a task line any more: show it as it was.
    }
    this.raw.setText(line.replace(/^\s*(?:>\s*)*/, ""));
  }

  /** Where the task is, with Open in note. Obsidian's own close button sits to the right. */
  private header(): void {
    const head = this.contentEl.createDiv({ cls: "praxis-editor-head" });
    // 0.8.1: a heading like Quick add's "New task", with where the task is on the right.
    head.createEl("h2", { cls: "praxis-quick-title praxis-editor-heading", text: "Edit" });
    head.createSpan({ cls: "praxis-editor-crumb", text: this.crumb(), attr: { title: this.crumb() } });
    if (this.actions.open) {
      const open = head.createEl("button", { cls: "praxis-editor-open", attr: { type: "button" } });
      setIcon(open.createSpan({ cls: "praxis-editor-open-icon" }), "external-link");
      open.createSpan({ text: "Open in note" });
      open.addEventListener("click", () => {
        this.close();
        this.actions.open!();
      });
    }
  }

  /** "Project › Heading", or the note's name when the task has no project. */
  private crumb(): string {
    const t = this.task as Partial<IndexedTask>;
    const p = t.projectPaths?.length ? this.model.projects.get(t.projectPaths[0]) : undefined;
    const where = p ? displayName(p) : t.basename;
    const parts = [where, t.heading].filter(Boolean) as string[];
    const text = parts.join(" › ") || "Edit task";
    return this.heading ? `${text} · ${this.heading}` : text;
  }

  private titleRow(): void {
    // 0.8.1: in the same bordered box as Quick add's input, the tick box where its ⊕ is.
    const row = this.contentEl.createDiv({ cls: "praxis-editor-title-row praxis-quick-box" });
    const box = row.createEl("input", { type: "checkbox", cls: "task-list-item-checkbox praxis-editor-done", attr: { "aria-label": "Mark as done" } });
    box.checked = this.fields.status === "done";
    box.addEventListener("click", () => this.setStatus(box.checked ? "done" : this.initial.status === "done" ? "todo" : this.initial.status));
    this.statusEls.box = box;
    const area = row.createEl("textarea", { cls: "praxis-editor-title", attr: { rows: "1", "aria-label": "Title", placeholder: "What needs doing", spellcheck: "true" } });
    area.value = this.fields.title;
    // 0.7.11: the date hint and + list as in a note. A date taken from the title goes into its field.
    this.assists.push(
      new FieldAssist(area, row, row, {
        today: () => this.today,
        linkDates: () => false,
        projects: () => this.model.projects.values(),
        onHint: (hint) => this.takeFromTitle(area, hint),
        remindFrom: () => this.remindTask(),
        hasDay: () => !this.canStart(this.fields),
      }),
    );
    const fit = () => {
      area.style.removeProperty("height");
      if (area.scrollHeight) area.style.height = `${area.scrollHeight}px`;
    };
    area.addEventListener("input", () => {
      // A title is one line: pasted line breaks become spaces.
      if (/\n/.test(area.value)) area.value = area.value.replace(/\s*\n\s*/g, " ");
      // 0.8.1: p1, +Short or {deadline} finished with a space at the end goes into its field.
      const took = tokenJustTyped(area.value, area.selectionStart ?? area.value.length, this.today);
      if (took) {
        area.value = took.text;
        area.setSelectionRange(took.cursor, took.cursor);
        this.applyToken(took.token);
      }
      this.fields.title = area.value;
      fit();
    });
    area.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        this.save();
      }
    });
    this.inputs.title = area;
    window.setTimeout(() => {
      fit();
      area.focus();
    }, 0);
  }

  /**
   * Accepting a date hint in the title: the phrase leaves the title and goes into When, Deadline
   * or Repeats, the way the task line keeps them apart.
   */
  private takeFromTitle(area: HTMLTextAreaElement, hint: Suggestion): boolean {
    // "today by fri" gives a date and a deadline together: each goes into its own field.
    const brace = /\{([^{}]*)\}/.exec(hint.insert);
    const rest = hint.insert.replace(/\s*\{[^{}]*\}\s*/, " ").trim();
    const set = (key: string, value: string) => {
      const input = this.inputs[key];
      if (!input) return;
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    if (hint.kind === "remind") {
      // A reminder from the title joins any already in the field.
      const now = this.fields.remind.trim();
      const added = hint.insert.replace(/^remind\s+/i, "");
      set("remind", now ? `${now}, ${added}` : added);
    } else {
      if (brace) set("deadline", brace[1]);
      if (rest) set(hint.kind === "repeat" ? "repeat" : "when", rest);
    }
    const next = removePhrase(area.value, hint);
    area.value = next.text;
    area.setSelectionRange(next.cursor, next.cursor);
    area.dispatchEvent(new Event("input", { bubbles: true }));
    area.focus();
    return true;
  }

  /** Puts a marker taken from the title into its field (0.8.1). */
  private applyToken(token: TitleToken): void {
    const set = (key: string, value: string) => {
      const input = this.inputs[key];
      if (!input) return;
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    if (token.kind === "priority") {
      this.fields.priority = String(token.value);
      this.showPriority?.();
    } else if (token.kind === "deadline") {
      set("deadline", token.value);
    } else {
      const have = this.fields.projects.split(/[\s,]+/).map((n) => n.replace(/^\+/, "").toLowerCase());
      if (!have.includes(token.value.toLowerCase())) set("projects", `${this.fields.projects.trim()} +${token.value}`.trim());
    }
    this.flash(token.kind === "project" ? "projects" : token.kind);
  }

  /** A short highlight on a field that was just filled from the title. */
  private flash(key: string): void {
    const el = this.contentEl.querySelector<HTMLElement>(`.praxis-field[data-field="${key}"]`);
    if (!el) return;
    el.removeClass("is-filled");
    void el.offsetWidth;
    el.addClass("is-filled");
    window.setTimeout(() => el.removeClass("is-filled"), 900);
  }

  /**
   * The status: a segmented control (0.8.15; a drop-down from 0.8.2), the first row of the panel.
   * Each status has its own icon and colour; in a narrow window only the chosen one shows its name.
   */
  private statusField(parent: HTMLElement): void {
    const el = this.field(parent, "status", "Status");
    el.querySelector("label")?.removeAttribute("for");
    const group = el.createDiv({ cls: "praxis-status-seg", attr: { id: "praxis-edit-status", role: "radiogroup", "aria-label": "Status" } });
    for (const s of STATUSES) this.statusButton(group, s);
    segmented(group, { full: true });
    this.statusEls.group = group;
    this.showStatus();
  }

  private statusButton(group: HTMLElement, s: string): HTMLButtonElement {
    const label = STATUS_LABEL[s as TaskStatus] ?? s;
    const b = group.createEl("button", { cls: "praxis-status-option", attr: { type: "button", role: "radio", "data-value": s, "aria-label": label, title: label } });
    b.style.setProperty("--praxis-tone", toneColour(taskStatusTone(s)));
    setIcon(b.createSpan({ cls: "praxis-seg-icon" }), firstIcon(...(STATUS_ICONS[s] ?? ["circle-dashed", "circle"])));
    b.createSpan({ cls: "praxis-seg-label", text: label });
    b.addEventListener("click", () => this.setStatus(s));
    return b;
  }

  private setStatus(s: string): void {
    this.fields.status = s;
    this.showStatus();
  }

  private showStatus(): void {
    const s = this.fields.status as TaskStatus;
    if (this.statusEls.box) this.statusEls.box.checked = s === "done";
    const group = this.statusEls.group;
    if (group) {
      // A status Praxis doesn't list (a custom marker) shows as itself until changed.
      const buttons = () => Array.from(group.querySelectorAll<HTMLButtonElement>("button.praxis-status-option"));
      if (!buttons().some((b) => b.dataset.value === s)) this.statusButton(group, s);
      for (const b of buttons()) {
        const on = b.dataset.value === s;
        b.toggleClass("is-active", on);
        b.setAttr("aria-checked", String(on));
      }
      group.dataset.status = s;
    }
  }

  /** A labelled field: the label, the control and a line saying how it's read. */
  private field(parent: HTMLElement, key: string, label: string, wide = false): HTMLElement {
    const el = parent.createDiv({ cls: "praxis-field", attr: { "data-field": key } });
    if (wide) el.addClass("is-wide");
    el.createEl("label", { cls: "praxis-field-label", text: label, attr: { for: `praxis-edit-${key}` } });
    return el;
  }

  private textField(parent: HTMLElement, key: string, label: string, placeholder: string, wide = false): HTMLInputElement {
    const el = this.field(parent, key, label, wide);
    const input = el.createEl("input", { type: "text", cls: "praxis-editor-input", attr: { id: `praxis-edit-${key}`, placeholder, spellcheck: "false" } });
    input.value = this.fields[key];
    input.addEventListener("input", () => {
      this.fields[key] = input.value;
      this.refresh(key);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        this.save();
      }
    });
    this.inputs[key] = input;
    this.previews[key] = el.createDiv({ cls: "praxis-editor-preview" });
    // 0.8.11: a small month to pick the day from, on When and Deadline.
    // 0.8.14: a day and time on When, Deadline and Reminder; a day on Until and Skipped.
    if (key === "when" || key === "deadline" || key === "remind" || key === "until" || key === "skip") this.pickerButton(el, input, key);
    // 0.8.11: the fill-in strip on When ("every week", "span"…), as in a note and Quick add.
    if (key === "when") {
      this.assists.push(new FieldAssist(input, el, this.previews[key], { today: () => this.today, linkDates: () => false, projects: () => [], stripOnly: true }));
    }
    return input;
  }

  /**
   * A calendar button beside a date field (0.8.11). Since 0.8.14 When, Deadline and Reminder pick a
   * day and a time (a typed end time, length and repeat are kept); Until picks a day; Skipped adds one.
   */
  private pickerButton(field: HTMLElement, input: HTMLInputElement, key: "when" | "deadline" | "remind" | "until" | "skip"): void {
    field.addClass("has-picker");
    const labels = { when: "Pick a day and time", deadline: "Pick the deadline's day and time", remind: "Pick a day and time to be reminded", until: "Pick the last day", skip: "Pick a day to skip" };
    const btn = field.createEl("button", { cls: "clickable-icon praxis-field-picker", attr: { type: "button", "aria-label": labels[key] } });
    setIcon(btn, key === "until" || key === "skip" ? "calendar" : "calendar-clock");
    btn.addEventListener("click", () => {
      this.picker?.close();
      const value = this.fields[key].trim();
      const both = key === "when" && value ? parseWhenRepeat(value, this.today, true) : undefined;
      const typed = key === "when" ? both?.when : key === "deadline" && value ? parseWhen(value, this.today, true) : undefined;
      const fixed = key === "remind" ? /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(value) : null;
      const until = key === "until" && value ? this.readDays(value)?.[0] : undefined;
      const current = typed?.date ?? fixed?.[1] ?? until ?? (key === "when" ? this.task.scheduled?.date : key === "deadline" ? this.task.deadline?.date : undefined);
      const withTime = key === "when" || key === "deadline" || key === "remind";
      this.picker = new DatePicker(field, {
        today: this.today,
        current,
        mode: withTime ? "datetime" : "date",
        time: typed?.start ?? fixed?.[2] ?? (key === "remind" ? remindDefaultTime() : undefined),
        needTime: key === "remind",
        setIcon,
        check:
          key === "remind"
            ? (date, t) => {
                const list = parseRemindWords(`remind ${date} ${t}`, this.today);
                const problem = list ? remindLabel(list, this.remindTask(), this.today).problem : "Pick a time.";
                return problem;
              }
            : undefined,
        onPick: (date, t) => {
          this.picker = undefined;
          if (key === "when") {
            const end = typed?.end && t ? `-${typed.end}` : "";
            const repeat = both?.repeat ? ` ${both.repeat}${both.until ? ` until ${both.until}` : ""}` : "";
            input.value = `${date}${t ? ` ${t}${end}` : ""}${repeat}`;
          } else if (key === "skip") {
            input.value = value ? `${value}, ${date}` : date;
          } else {
            input.value = `${date}${t ? ` ${t}` : ""}`;
          }
          this.fields[key] = input.value;
          this.refresh(key);
          this.syncRepeatRows();
          this.showRaw();
          input.focus();
        },
        onCancel: () => {
          this.picker = undefined;
          btn.focus();
        },
      });
      this.picker.el.addClass("is-under-field");
    });
  }

  /** Until and Skipped show only while the task repeats (0.8.11). */
  private syncRepeatRows(): void {
    const repeats = !!this.fields.repeat?.trim() || !!(this.fields.when?.trim() && parseWhenRepeat(this.fields.when, this.today, true)?.repeat);
    for (const key of ["until", "skip"]) {
      const row = this.inputs[key]?.closest(".praxis-field");
      row?.toggleClass("is-hidden", !repeats && !this.fields[key]?.trim());
    }
  }

  /** Days written in words, separated by commas ("10 nov, 17 nov"), or undefined if one can't be read. */
  private readDays(text: string): string[] | undefined {
    const out: string[] = [];
    for (const part of text.split(/\s*,\s*/).filter(Boolean)) {
      const w = parseWhen(part, this.today, true);
      if (!w || w.endDate) return undefined;
      out.push(w.date);
    }
    return [...new Set(out)].sort();
  }

  /** The project the task belongs to through its note (or parent), then a box for +shorts. */
  private projectField(parent: HTMLElement): void {
    const el = this.field(parent, "projects", "Project");
    const inherited = this.inherited();
    if (inherited) {
      const box = el.createDiv({ cls: "praxis-editor-project" });
      setProjectColour(box, projectColour(inherited.project) ?? "var(--text-muted)");
      projectStamp(box, inherited.project).addClass("is-small");
      box.createSpan({ cls: "praxis-editor-project-name", text: displayName(inherited.project) });
      box.createSpan({ cls: "praxis-editor-project-how", text: inherited.how });
    }
    const input = el.createEl("input", {
      type: "text",
      cls: "praxis-editor-input",
      attr: { id: "praxis-edit-projects", placeholder: inherited ? "Add another, e.g. +Stats" : "Short names, e.g. +Survey", spellcheck: "false" },
    });
    input.value = this.fields.projects;
    this.assists.push(new FieldAssist(input, el, input, { today: () => this.today, linkDates: () => false, projects: () => this.model.projects.values(), dates: false }));
    input.addEventListener("input", () => {
      this.fields.projects = input.value;
      this.refresh("projects");
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        this.save();
      }
    });
    this.inputs.projects = input;
    this.previews.projects = el.createDiv({ cls: "praxis-editor-preview" });
    const mentioned = this.task.projects.filter((p) => !p.trailing).map((p) => p.name);
    if (mentioned.length) el.createDiv({ cls: "praxis-editor-preview", text: `Also in the title: ${mentioned.join(", ")}` });
  }

  private priorityField(parent: HTMLElement): void {
    const el = this.field(parent, "priority", "Priority");
    el.querySelector("label")?.removeAttribute("for");
    const group = el.createDiv({ cls: "praxis-segmented", attr: { role: "radiogroup", "aria-label": "Priority" } });
    segmented(group, { full: true });
    const buttons: HTMLButtonElement[] = [];
    const show = () => {
      for (const b of buttons) {
        const on = b.dataset.value === this.fields.priority;
        b.toggleClass("is-active", on);
        b.setAttr("aria-checked", String(on));
      }
    };
    for (const [value, text, level] of PRIORITIES) {
      const b = group.createEl("button", { cls: "praxis-segment", attr: { type: "button", role: "radio", "data-value": value } });
      const bars = b.createSpan({ cls: "praxis-priority-bars", attr: { "aria-hidden": "true", "data-level": String(level) } });
      for (let i = 1; i <= 3; i++) bars.createSpan({ cls: i <= level ? "is-on" : "" });
      b.createSpan({ text });
      if (value) b.addClass(`is-p${value}`);
      b.addEventListener("click", () => {
        this.fields.priority = value;
        show();
      });
      buttons.push(b);
    }
    this.showPriority = show;
    show();
  }

  /**
   * Steps in order (0.8.11): a list under the fields for a task with steps, or an "Add steps"
   * button for any other task that isn't a step itself. Each step has a title and a "when": a date,
   * a gap ("1 week after") or nothing (straight after the step before).
   */
  private stepsField(parent: HTMLElement): void {
    const t = this.task as Partial<IndexedTask>;
    if (t.step || this.task.repeat) return;
    const ids = t.sequence?.stepIds ?? [];
    this.steps = ids.map((id, i) => {
      const s = this.model.byId.get(id)!;
      const own = s.step?.derived ? "" : scheduleText(s);
      return { from: i, title: s.title, when: own || (s.after ? formatGap(s.after) : "") };
    });
    this.initialSteps = JSON.stringify(this.steps);
    const el = parent.createDiv({ cls: "praxis-field is-wide praxis-editor-steps", attr: { "data-field": "steps" } });
    this.stepsEl = el;
    this.drawSteps();
  }

  private drawSteps(): void {
    const el = this.stepsEl!;
    el.empty();
    if (!this.steps.length) {
      const add = el.createEl("button", { cls: "praxis-steps-add", text: "+ Add steps", attr: { type: "button" } });
      add.addEventListener("click", () => {
        this.steps.push({ title: "", when: "" });
        this.drawSteps();
        el.querySelector<HTMLInputElement>(".praxis-step-title")?.focus();
      });
      return;
    }
    const head = el.createDiv({ cls: "praxis-steps-head" });
    head.createSpan({ cls: "praxis-field-label", text: "Steps, in order" });
    const list = el.createEl("ol", { cls: "praxis-steps-list" });
    this.steps.forEach((step, i) => {
      const row = list.createEl("li", { cls: "praxis-steps-row" });
      row.createSpan({ cls: "praxis-steps-num", text: String(i + 1) });
      const title = row.createEl("input", { type: "text", cls: "praxis-step-title", attr: { "aria-label": `Step ${i + 1}`, placeholder: "What to do" } });
      title.value = step.title;
      title.addEventListener("input", () => (step.title = title.value));
      const when = row.createEl("input", { type: "text", cls: "praxis-step-when", attr: { "aria-label": `When step ${i + 1} comes up`, placeholder: i ? "Straight after" : "With the task" } });
      when.value = step.when;
      const hint = row.createDiv({ cls: "praxis-step-hint" });
      const showHint = () => {
        const read = this.readStepWhen(step.when, i);
        hint.setText(read.label);
        hint.toggleClass("is-error", !!read.error);
      };
      when.addEventListener("input", () => {
        step.when = when.value;
        showHint();
      });
      showHint();
      const tools = row.createDiv({ cls: "praxis-steps-tools" });
      const button = (icon: string, label: string, run: () => void, disabled = false) => {
        const b = tools.createEl("button", { cls: "clickable-icon", attr: { type: "button", "aria-label": label } });
        setIcon(b, icon);
        b.disabled = disabled;
        b.addEventListener("click", () => {
          run();
          this.drawSteps();
        });
      };
      button("arrow-up", "Move up", () => this.steps.splice(i - 1, 0, ...this.steps.splice(i, 1)), i === 0);
      button("arrow-down", "Move down", () => this.steps.splice(i + 1, 0, ...this.steps.splice(i, 1)), i === this.steps.length - 1);
      button("x", "Remove step", () => this.steps.splice(i, 1));
    });
    const add = el.createEl("button", { cls: "praxis-steps-add", text: "+ Add step", attr: { type: "button" } });
    add.addEventListener("click", () => {
      this.steps.push({ title: "", when: "" });
      this.drawSteps();
      const all = el.querySelectorAll<HTMLInputElement>(".praxis-step-title");
      all[all.length - 1]?.focus();
    });
  }

  /** A step's "when": nothing, a gap after the step before, or a date. */
  private readStepWhen(text: string, i: number): { label: string; error?: boolean; scheduled?: Schedule | null; after?: StepGap | null } {
    const words = text.trim();
    if (!words) return { label: i ? "Straight after the step before" : "On the task's day", scheduled: null, after: null };
    const gap = gapPhrase(words);
    if (gap && !words.slice(0, gap.start).trim()) {
      if (!i) return { label: "The first step can't come after another", error: true };
      return { label: `${describeGap(gap.gap)[0].toUpperCase()}${describeGap(gap.gap).slice(1)}`, scheduled: null, after: gap.gap };
    }
    const w = parseWhen(words, this.today);
    if (!w) return { label: "Can't read that date", error: true };
    const sched = scheduleOf(w);
    return { label: describeSchedule(sched, this.today), scheduled: sched, after: null };
  }

  /** The steps as edits, or undefined when nothing about them changed. */
  private stepEdits(): StepEdit[] | undefined {
    const kept = this.steps.filter((s) => s.title.trim());
    if (JSON.stringify(kept) === this.initialSteps) return undefined;
    if (!kept.length && this.initialSteps === "[]") return undefined;
    const before = JSON.parse(this.initialSteps) as { from?: number; when: string }[];
    return kept.map((s, i) => {
      const edit: StepEdit = { title: s.title.trim() };
      if (s.from !== undefined) edit.from = s.from;
      const was = s.from !== undefined ? before[s.from]?.when : undefined;
      if (was === undefined || was.trim() !== s.when.trim()) {
        const read = this.readStepWhen(s.when, i);
        if (!read.error) {
          edit.scheduled = read.scheduled;
          edit.after = read.after;
        }
      }
      return edit;
    });
  }

  private noteField(parent: HTMLElement): void {
    const el = parent.createDiv({ cls: "praxis-field is-wide praxis-quick-notes", attr: { "data-field": "note" } });
    const label = el.createEl("label", { cls: "praxis-field-label", attr: { for: "praxis-edit-note" } });
    label.appendText("Notes ");
    label.createSpan({ cls: "praxis-field-optional", text: "(optional)" });
    const area = el.createEl("textarea", { cls: "praxis-editor-note-input praxis-quick-note", attr: { id: "praxis-edit-note", rows: "2", placeholder: "Anything to remember about this task" } });
    area.value = this.fields.note;
    area.addEventListener("input", () => (this.fields.note = area.value));
    this.inputs.note = area;
  }

  private footer(): void {
    const foot = this.contentEl.createDiv({ cls: "praxis-editor-foot" });
    if (this.actions.delete) {
      // 0.8.2: icon only, so the row fits a phone.
      const del = foot.createEl("button", { cls: "praxis-editor-delete is-icon", attr: { type: "button", "aria-label": "Delete" } });
      setIcon(del.createSpan(), "trash-2");
      del.addEventListener("click", () => {
        this.close();
        this.actions.delete!();
      });
    }
    if (!["done", "cancelled"].includes(this.task.status)) {
      const post = foot.createEl("button", { cls: "praxis-editor-postpone is-icon", attr: { type: "button", "aria-haspopup": "menu", "aria-label": "Postpone" } });
      setIcon(post.createSpan(), "clock");
      setIcon(post.createSpan({ cls: "praxis-editor-caret" }), "chevron-down");
      post.addEventListener("click", (ev) => this.postponeMenu(ev));
      this.postponeButton = post;
    }
    // The space between the left and right buttons (the "Ctrl ↵ to save" text went in 0.8.1).
    foot.createSpan({ cls: "praxis-editor-hint" });
    const cancel = foot.createEl("button", { text: "Cancel", attr: { type: "button" } });
    cancel.addEventListener("click", () => this.close());
    // 0.8.1: "Save ↵", as Quick add's "Add task ↵".
    const save = foot.createEl("button", { cls: "mod-cta praxis-quick-submit praxis-editor-save", attr: { type: "button", "aria-label": `Save (Enter, or ${Platform.isMacOS ? "⌘" : "Ctrl"}+Enter from the note)` } });
    // The ↵ is drawn by CSS (has-enter), so the button's text stays "Save".
    save.setText("Save");
    if (!Platform.isMobile) save.addClass("has-enter");
    save.addEventListener("click", () => this.save());
    this.saveButton = save;

    // Ctrl/Cmd+Enter saves from anywhere in the window, the note included.
    this.contentEl.addEventListener("keydown", (e) => {
      // A field that already saved on Enter has marked the event handled.
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing && !e.defaultPrevented) {
        e.preventDefault();
        this.save();
      }
    });
  }

  /** Tomorrow and Next week move the task and save; Pick a date… opens a small month above Postpone. */
  postponeMenu(ev: MouseEvent): Menu {
    const menu = new Menu();
    const nextWeek = this.actions.nextWeek;
    const add = (title: string, icon: string, run: () => void) => menu.addItem((i) => i.setTitle(title).setIcon(icon).onClick(run));
    add("Tomorrow", "chevrons-right", () => this.postponeTo(addDays(this.today, 1)));
    if (nextWeek) add("Next week", "calendar-clock", () => this.postponeTo(nextWeek));
    // Wait for the menu to close, so its own focus handling doesn't pull focus from the picker.
    add("Pick a date…", "calendar", () => window.setTimeout(() => this.openPicker(), 0));
    menu.showAtMouseEvent(ev);
    return menu;
  }

  /** The month picker for Postpone (0.8.1): a day picked moves the task there and saves. */
  openPicker(): DatePicker {
    this.picker?.close();
    const foot = this.contentEl.querySelector<HTMLElement>(".praxis-editor-foot") ?? this.contentEl;
    const typed = this.fields.when.trim() ? parseWhenRepeat(this.fields.when, this.today, true)?.when : undefined;
    const current = typed?.date ?? this.task.scheduled?.date;
    this.picker = new DatePicker(foot, {
      today: this.today,
      current,
      setIcon,
      onPick: (date) => {
        this.picker = undefined;
        this.postponeTo(date);
      },
      onCancel: () => {
        this.picker = undefined;
        this.postponeButton?.focus();
      },
    });
    // Sit just above the Postpone button.
    const b = this.postponeButton;
    // On a phone it fills the window's width instead (see .praxis-date-popover).
    if (b && !Platform.isPhone) this.picker.el.style.left = `${Math.max(0, b.offsetLeft)}px`;
    return this.picker;
  }

  /** Moves the task to a day (keeping its time and length) and saves with any other changes. */
  postponeTo(date: string): void {
    // Start from what the When field says now, so a time typed meanwhile is kept.
    const typed = this.fields.when.trim() ? parseWhenRepeat(this.fields.when, this.today, true)?.when : undefined;
    const base = typed ? { scheduled: scheduleOf(typed), durationMinutes: typed.durationMinutes } : { scheduled: this.task.scheduled, durationMinutes: this.task.durationMinutes };
    const moved = postponePatch(base, date).scheduled ?? undefined;
    this.fields.when = scheduleText({ scheduled: moved, durationMinutes: base.durationMinutes });
    (this.inputs.when as HTMLInputElement).value = this.fields.when;
    this.refresh("when");
    this.save();
  }

  /** Shows how a field will be read, or why it can't be. */
  private refresh(key: string): void {
    const el = this.previews[key];
    if (!el) return;
    const value = this.fields[key].trim();
    el.empty();
    this.errors.delete(key);
    this.inputs[key]?.removeAttribute("aria-invalid");
    const fail = (msg: string) => {
      el.setText(msg);
      el.addClass("is-error");
      this.errors.add(key);
      this.inputs[key]?.setAttribute("aria-invalid", "true");
      if (this.saveButton) this.saveButton.disabled = true;
    };
    el.removeClass("is-error");
    el.parentElement?.toggleClass("is-empty", !value);
    if (!value) {
      el.setText(key === "projects" && !this.inherited() ? "No project" : "");
    } else if (key === "projects") {
      const names = value.split(/[\s,]+/).map((n) => n.replace(/^\+/, "")).filter(Boolean);
      const bad = names.filter((n) => !/^\p{L}[\p{L}\p{N}_-]*$/u.test(n));
      if (bad.length) return fail(`Not a valid short name: ${bad.join(", ")}`);
      el.setText(
        names
          .map((n) => {
            const p = this.model.byShort.get(n.toLowerCase())?.[0];
            return p ? `${p.short} = ${displayName(p)}` : `${n} (no project uses this short name)`;
          })
          .join("; "),
      );
    } else if (key === "when") {
      // A repeat may come with the date ("tomorrow every week"): it goes in Repeats when saved.
      const both = parseWhenRepeat(value, this.today, true);
      if (!both) return fail("Can't read this date or time");
      const first = both.when ?? { date: this.firstDay(this.fields, both.repeat) ?? "" };
      const date = first.date ? describeSchedule(first, this.today) : "No date";
      const until = both.until ? ` until ${humanDate(both.until, Number(this.today.slice(0, 4)))}` : "";
      el.setText(both.repeat ? `${date} · repeats ${both.repeat}${until}` : date);
    } else if (key === "deadline") {
      const s = parseWhen(value, this.today, true);
      if (!s || s.end || s.endDate) return fail("A deadline is one date, with an optional time");
      el.setText(`Due ${humanDate(s.date, Number(this.today.slice(0, 4)))}${s.start ? ` ${showTime(s.start)}` : ""}`);
    } else if (key === "repeat") {
      const r = parseRepeatWords(value);
      if (!r) return fail("Try e.g. weekly, every 2 weeks, every monday");
      const first = value.trim() !== this.initial.repeat.trim() ? this.firstDay(this.fields, r) : undefined;
      el.setText(first ? `${r}, from ${humanDate(first, Number(this.today.slice(0, 4)))}` : r);
    } else if (key === "until") {
      const d = this.readDays(value);
      if (!d || d.length !== 1) return fail("One date, e.g. 20 dec");
      el.setText(`Last time ${humanDate(d[0], Number(this.today.slice(0, 4)))}`);
    } else if (key === "skip") {
      const d = this.readDays(value);
      if (!d) return fail("Dates with commas between, e.g. 10 nov, 17 nov");
      el.setText(d.map((x) => humanDate(x, Number(this.today.slice(0, 4)))).join(", "));
    } else if (key === "remind") {
      const list = parseRemindWords(`remind ${value.replace(/^remind(?:\s+me)?\s+/i, "")}`, this.today);
      if (!list) return fail("Try e.g. 15 min before, in 2 hours, at 8:30");
      const { label, problem } = remindLabel(list, this.remindTask(), this.today);
      if (problem) return fail(problem);
      el.setText(label.replace(/^Reminder · /, "First: "));
    }
    // A repeat starts by itself only while the task has no day of its own.
    if ((key === "when" || key === "deadline") && this.previews.repeat) this.refresh("repeat");
    // The reminder counts from the dates: check it again when they change.
    if ((key === "when" || key === "deadline" || key === "repeat") && this.previews.remind) this.refresh("remind");
    // 0.8.1: no line that only repeats what was typed ("every 2 days" under "every 2 days").
    const plain = (x: string) => x.toLowerCase().replace(/\s+/g, " ").trim();
    if (plain(el.textContent ?? "") === plain(value)) el.setText("");
    if (this.saveButton) this.saveButton.disabled = this.errors.size > 0;
  }

  /** The project a task with no +markers belongs to through its note or parent task. */
  private inherited(): { project: Project; how: string } | undefined {
    const t = this.task as Partial<IndexedTask>;
    const path = t.projectSource && t.projectSource !== "marker" ? t.projectPaths?.[0] : undefined;
    const project = path ? this.model.projects.get(path) : undefined;
    if (!project) return undefined;
    return { project, how: t.projectSource === "parent" ? "from its parent task" : "from its note" };
  }

  private save(): void {
    if (this.errors.size || this.saved) return;
    this.saved = true;
    const edit = this.collect();
    const steps = this.stepEdits();
    if (steps) edit.steps = steps;
    this.close();
    if (Object.keys(edit.patch).length || edit.status || edit.note !== undefined || edit.steps) this.onSave(edit);
  }

  /** What saving now would write: the fields as they stand, the title's end markers read. Changes nothing. */
  private collect(): TaskEdit {
    const f = { ...this.fields };
    // Markers left at the end of a changed title (no space typed after them) go into their fields too.
    if (f.title.trim() !== this.initial.title.trim()) {
      const read = trailingTokens(f.title, this.today);
      for (const token of read.tokens) {
        if (token.kind === "priority") f.priority = String(token.value);
        else if (token.kind === "deadline") f.deadline = token.value;
        else if (!f.projects.split(/[\s,]+/).some((n) => n.replace(/^\+/, "").toLowerCase() === token.value.toLowerCase())) f.projects = `${f.projects.trim()} +${token.value}`.trim();
      }
      f.title = read.title;
    }
    const changed = (k: string) => f[k].trim() !== this.initial[k].trim();
    const patch: TaskPatch = {};
    if (changed("title") && f.title.trim()) patch.title = f.title.trim();
    if (changed("projects")) {
      patch.projects = f.projects
        .split(/[\s,]+/)
        .map((n) => n.replace(/^\+/, ""))
        .filter(Boolean)
        .map((n) => this.model.byShort.get(n.toLowerCase())?.[0]?.shorts.find((x) => x.toLowerCase() === n.toLowerCase()) ?? n);
    }
    let whenRepeat: string | undefined;
    let whenUntil: string | undefined;
    if (changed("when")) {
      const both = f.when.trim() ? parseWhenRepeat(f.when, this.today, true) : undefined;
      const s = both?.when;
      whenRepeat = both?.repeat;
      whenUntil = both?.until;
      if (s || !whenRepeat) patch.scheduled = s ? scheduleOf(s) : null;
      if (s?.durationMinutes) patch.durationMinutes = s.durationMinutes;
      else if (s && !s.start) patch.durationMinutes = null;
    }
    if (changed("deadline")) {
      const s = f.deadline.trim() ? parseWhen(f.deadline, this.today, true) : null;
      patch.deadline = s ? { date: s.date, time: s.start } : null;
    }
    if (changed("repeat")) patch.repeat = f.repeat.trim() ? parseRepeatWords(f.repeat)! : null;
    // A repeat typed with the date counts, unless the Repeats field was changed too.
    else if (whenRepeat) patch.repeat = whenRepeat;
    // "every day for 2 weeks" in the When field ends the repeat.
    if (whenUntil && (patch.repeat || !changed("repeat"))) patch.until = whenUntil;
    // 0.8.11: the Until and Skipped fields.
    if (changed("until")) patch.until = f.until.trim() ? (this.readDays(f.until)?.[0] ?? null) : null;
    if (changed("skip")) patch.skip = f.skip.trim() ? (this.readDays(f.skip) ?? null) : null;
    if (patch.repeat && !patch.scheduled) {
      const date = this.firstDay(f, patch.repeat);
      if (date) patch.scheduled = { date };
    }
    if (changed("remind")) {
      const list = f.remind.trim() ? parseRemindWords(`remind ${f.remind.trim().replace(/^remind(?:\s+me)?\s+/i, "")}`, this.today) : undefined;
      patch.reminders = list ?? null;
    }
    if (changed("priority")) patch.priority = f.priority ? (Number(f.priority) as 1 | 2 | 3) : null;
    const status = f.status !== this.initial.status ? (f.status as TaskStatus) : undefined;
    const note = changed("note") ? f.note.trim() : undefined;
    return { patch, status, note };
  }

  /**
   * Whether a repeat on named days brings its own first day (0.8.21): not when the task has a day or
   * deadline, or its day was cleared just now, and not for a step or a task that's done.
   */
  private canStart(f: Record<string, string>): boolean {
    if ((this.task as Partial<IndexedTask>).step || isClosed(f.status as TaskStatus) || f.deadline?.trim() || this.initial.when?.trim()) return false;
    return !f.when?.trim() || !parseWhenRepeat(f.when, this.today, true)?.when;
  }

  /** The day "every monday" starts on when the task has none: the nearest Monday. */
  private firstDay(f: Record<string, string>, repeat: string | undefined): string | undefined {
    return repeat && this.canStart(f) ? repeatStart(repeat, this.today) : undefined;
  }

  /** The task's dates as the fields stand, for working out reminders (0.8.4). */
  private remindTask(): RemindableTask {
    const f = this.fields;
    const both = f.when?.trim() ? parseWhenRepeat(f.when, this.today, true) : undefined;
    const dl = f.deadline?.trim() ? parseWhen(f.deadline, this.today, true) : undefined;
    const typed = f.repeat?.trim() ? parseRepeatWords(f.repeat) : undefined;
    const repeat = typed ?? both?.repeat;
    const first = f.repeat === this.initial.repeat && !both?.repeat ? undefined : this.firstDay(f, repeat);
    return {
      scheduled: both?.when ? scheduleOf(both.when) : first ? { date: first } : undefined,
      deadline: dl ? { date: dl.date, time: dl.start } : undefined,
      repeat,
    };
  }

  /** Escape that only dismissed a hint or the + list leaves the window open. */
  close(): void {
    if (this.assists.some((a) => a.justEscaped())) return;
    // Escape with the date picker open closes only the picker.
    if (this.picker?.isOpen && !this.saved) {
      this.picker.cancel();
      return;
    }
    super.close();
  }

  onClose(): void {
    this.stopKeyboard?.();
    this.picker?.close();
    for (const a of this.assists) a.destroy();
    this.contentEl.empty();
  }
}

