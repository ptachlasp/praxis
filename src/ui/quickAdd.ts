import { remindDefaultTime, remindLabel } from "../nl/remindWords";
import { App, Modal, Platform, setIcon } from "obsidian";
import { displayName } from "../model/build";
import { projectOfLine, TasksGoTo, TaskTarget } from "../model/taskTarget";
import { Model, Project } from "../model/types";
import { applyQuickFields, isMarker, PRIORITY_NAME, QUICK_FIELDS, QUICK_LABELS, QuickField, QuickOverrides, readQuickField, readShorts, removeWords, takeFromLine } from "../nl/quickFields";
import { describeLength, describeSchedule, quickAddSteps, quickAddTask, QuickParseOptions, QuickSteps, unreadSettings } from "../nl/suggest";
import { parseWhenRepeat, parseWhen } from "../nl/when";
import { humanDate, showTime } from "../task/datetime";
import { formatTaskLine, NewTask } from "../task/format";
import { noteLines } from "../task/note";
import { Schedule } from "../task/types";
import { keepAboveKeyboard } from "./aboveKeyboard";
import { segmented } from "./controls";
import { DatePicker } from "./datePicker";
import { FieldAssist } from "./fieldAssist";
import { projectColour } from "./render";
import { scheduleText } from "./taskEditor";

/** One row under the box: a field read from the line or set by hand, or a note (Steps, Not read). */
interface Detail {
  label: string;
  value: string;
  dot: string;
  /** A warning row (0.8.12: "Not read"; 0.8.14: a box that can't be read). */
  warn?: boolean;
  /** The field the row shows, which can be edited and cleared (0.8.14). */
  field?: QuickField;
}

const PRIORITY_DOT: Record<number, string> = {
  1: "var(--color-red)",
  2: "var(--color-orange)",
  3: "color-mix(in srgb, var(--color-blue) 45%, var(--text-faint))",
};
const FIELD_DOT: Record<QuickField, string> = {
  project: "var(--text-faint)",
  when: "var(--interactive-accent)",
  deadline: "var(--color-red)",
  repeat: "var(--interactive-accent)",
  remind: "var(--color-orange)",
  priority: "var(--text-faint)",
  tags: "var(--text-faint)",
};
const PLACEHOLDER: Record<QuickField, string> = {
  project: "+Short",
  when: "e.g. fri 10am, tomorrow 2-3pm",
  deadline: "e.g. fri, 15 dec 5pm",
  repeat: "e.g. weekly, every monday",
  remind: "e.g. 15 min before, tomorrow 9am",
  priority: "",
  tags: "e.g. #admin #home",
};
/** Fields with a day (and time) picker. */
const PICKS: Partial<Record<QuickField, "datetime">> = { when: "datetime", deadline: "datetime", remind: "datetime" };

/** The notes a task can go into (0.9.5). */
export interface QuickTargets {
  /** For a day and the task's project; the usual one first. */
  list(isoDate: string, project?: Project): TaskTarget[];
  /** Opens the menu under "Goes into". */
  choose(button: HTMLElement, targets: TaskTarget[], current: TaskTarget, pick: (kind: TasksGoTo) => void): void;
}

/**
 * One line, typed in plain language, becomes a task in the right daily note:
 * its project's note, else the note for its date, or today's if it has none (0.9.5; a setting changes it). An optional note goes on an
 * indented `note:` line under it.
 *
 * 0.8.14: each detail under the box can be edited (click it), cleared (×) or added (+ When…).
 * A field set or cleared by hand stays as it is while the line is typed on; its words stay in the title.
 */
export class QuickAddModal extends Modal {
  private value = "";
  private note = "";
  private details!: HTMLElement;
  private dl!: HTMLElement;
  private addBar!: HTMLElement;
  private raw!: HTMLElement;
  private target!: HTMLElement;
  private input!: HTMLTextAreaElement;
  /** The kind of note picked for this task from the menu; undefined for the usual one (0.9.5). */
  private goesInto?: TasksGoTo;
  private stopKeyboard?: () => void;
  private assist?: FieldAssist;
  /** Fields set ("words") or cleared ("") by hand (0.8.14). */
  private overrides: QuickOverrides = {};
  /** The field whose box is open. */
  private editing?: QuickField;
  private editRow?: HTMLElement;
  private editAssist?: FieldAssist;
  private picker?: DatePicker;
  /** The words each field was read from, at the last read. */
  private phrases: QuickParseOptions["phrases"] = {};
  private errors: Partial<Record<QuickField, string>> = {};
  private labels: Partial<Record<QuickField, string>> = {};
  private rowsByKey = new Map<string, HTMLElement>();
  /** An Escape that closed a box or picker, so the window's own Escape leaves it open. */
  private escaping = false;

  constructor(
    app: App,
    private model: Model,
    private today: string,
    private linkDates: boolean,
    private notePathFor: (isoDate: string) => string,
    /** The task line, with its note lines under it when there's a note. */
    private onAdd: (text: string, isoDate: string, target?: TaskTarget) => Promise<void>,
    /** A date and time chosen on the calendar, used unless the text gives its own. */
    private preset?: Schedule,
    /** Text to start with (from the obsidian://praxis-add link). */
    private initialText?: string,
    /** The notes to choose from; without it, the task goes where notePathFor says. */
    private targets?: QuickTargets,
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl?.addClass?.("praxis-quick-add-modal");
    this.contentEl.addClass("praxis-modal", "praxis-quick-add");
    this.contentEl.setAttr("aria-label", "Quick Task");

    const head = this.contentEl.createDiv({ cls: "praxis-quick-head" });
    head.createEl("h2", { cls: "praxis-quick-title", text: this.preset ? `New task · ${describeSchedule(this.preset, this.today)}` : "New task" });
    this.target = head.createSpan({ cls: "praxis-quick-target" });

    const box = this.contentEl.createDiv({ cls: "praxis-quick-box" });
    setIcon(box.createSpan({ cls: "praxis-quick-icon" }), "plus-circle");
    // 0.9.5: a box that wraps and grows, so a long line stays in view.
    const input = box.createEl("textarea", {
      cls: "praxis-quick-input",
      attr: { rows: "1", placeholder: "e.g. Email the team +Survey fri 10am {mon} p1", spellcheck: "false", "aria-label": "Task" },
    });
    this.input = input;
    // Before the assist's own listener: its reminder hint reads the task from this line.
    input.addEventListener("input", () => {
      // A task is one line: pasted line breaks become spaces.
      if (/\n/.test(input.value)) input.value = input.value.replace(/\s*\n\s*/g, " ");
      this.value = input.value;
    });
    // 0.7.11: the same date hint and + list as in a note.
    this.assist = new FieldAssist(input, box, box, {
      today: () => this.today,
      linkDates: () => this.linkDates,
      projects: () => this.model.projects.values(),
      remindTime: () => remindDefaultTime(),
      // Nothing is offered for a field set or cleared by hand (0.8.14): its words stay words.
      allow: (kind) => {
        const o = this.overrides;
        if (kind === "when" || kind === "span") return o.when === undefined;
        if (kind === "repeat") return o.repeat === undefined && o.when === undefined;
        if (kind === "deadline") return o.deadline === undefined;
        if (kind === "remind") return o.remind === undefined;
        return true;
      },
      // The reminder list counts from the dates as they stand, boxes included.
      remindFrom: () => this.parsed() ?? { title: "" },
      hasDay: () => !!this.preset || !!this.overrides.deadline,
    });
    if (this.initialText) {
      input.value = this.initialText;
      this.value = this.initialText;
    }
    input.addEventListener("input", () => this.render());
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        void this.submit();
      }
    });

    this.details = this.contentEl.createDiv({ cls: "praxis-quick-preview" });
    this.dl = this.details.createEl("dl", { cls: "praxis-quick-details" });
    this.addBar = this.details.createDiv({ cls: "praxis-quick-add-fields", attr: { role: "group", "aria-label": "Add a detail" } });

    const notes = this.contentEl.createDiv({ cls: "praxis-field is-wide praxis-quick-notes" });
    const label = notes.createEl("label", { cls: "praxis-field-label", attr: { for: "praxis-quick-note" } });
    label.appendText("Notes ");
    label.createSpan({ cls: "praxis-field-optional", text: "(optional)" });
    const area = notes.createEl("textarea", { cls: "praxis-quick-note", attr: { id: "praxis-quick-note", rows: "2", placeholder: "Anything to remember about this task" } });
    area.addEventListener("input", () => {
      this.note = area.value;
      this.render();
    });
    area.addEventListener("keydown", (e) => {
      // Enter starts a new line here; Ctrl/Cmd+Enter adds the task.
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing) {
        e.preventDefault();
        void this.submit();
      }
    });

    this.raw = this.contentEl.createEl("pre", { cls: "praxis-raw" });

    const foot = this.contentEl.createDiv({ cls: "praxis-quick-foot" });
    const hints = foot.createDiv({ cls: "praxis-quick-hints" });
    if (!Platform.isMobile) {
      for (const [key, what] of [["+", "project"], ["{ }", "deadline"], ["remind", "reminder"], ["p1", "priority"], ["#", "tag"]]) {
        hints.createEl("kbd", { text: key });
        hints.createSpan({ text: what });
      }
    }
    const cancel = foot.createEl("button", { text: "Cancel", attr: { type: "button" } });
    cancel.addEventListener("click", () => this.forceClose());
    const add = foot.createEl("button", { cls: "mod-cta praxis-quick-submit", attr: { type: "button" } });
    add.createSpan({ text: "Add task" });
    if (!Platform.isMobile) add.createSpan({ cls: "praxis-quick-enter", text: "↵" });
    add.addEventListener("click", () => void this.submit());

    this.render();
    this.stopKeyboard = keepAboveKeyboard(this, this.contentEl);
    window.setTimeout(() => {
      input.focus();
      this.fitInput();
    }, 0);
  }

  /** The line's box is as tall as its text. */
  private fitInput(): void {
    const el = this.input;
    el.style.removeProperty("height");
    if (el.scrollHeight > el.clientHeight) el.style.height = `${el.scrollHeight}px`;
  }

  /** The note the task goes into, and the others it could. */
  private targetOf(task: NewTask | undefined, date: string): { all: TaskTarget[]; now?: TaskTarget } {
    const project = task ? projectOfLine(formatTaskLine(task), this.model.byShort) : undefined;
    const all = this.targets?.list(date, project) ?? [];
    return { all, now: all.find((t) => t.kind === this.goesInto) ?? all[0] };
  }

  private drawTarget(task: NewTask | undefined, date: string): void {
    const { all, now } = this.targetOf(task, date);
    this.target.empty();
    this.target.appendText("Goes into ");
    if (!now || all.length < 2) {
      this.target.createEl("b", { text: now?.name ?? this.notePathFor(date).replace(/\.md$/, "") });
      return;
    }
    const b = this.target.createEl("button", { cls: "praxis-quick-target-button", attr: { type: "button", "aria-haspopup": "menu", "aria-label": `Goes into ${now.name}. Choose another note` } });
    b.createSpan({ text: now.name });
    setIcon(b.createSpan({ cls: "praxis-quick-target-caret" }), "chevron-down");
    b.addEventListener("click", () =>
      this.targets?.choose(b, all, now, (kind) => {
        this.goesInto = kind;
        this.render();
        this.input.focus();
      }),
    );
  }

  private parseOptions(): QuickParseOptions {
    return { skip: new Set(Object.keys(this.overrides) as QuickField[]), phrases: {} };
  }

  /** The task as the line and the fields set by hand say, or nothing while there's no title. */
  private parsed(): NewTask | undefined {
    const opts = this.parseOptions();
    const steps = quickAddSteps(this.value, this.today, this.linkDates, this.preset, opts);
    const read = steps?.parent ?? quickAddTask(this.value, this.today, this.linkDates, this.preset, (opts.phrases = {}, opts));
    this.phrases = opts.phrases;
    if (!read) {
      this.errors = {};
      this.labels = {};
      return undefined;
    }
    const applied = applyQuickFields(read, this.overrides, this.today, this.linkDates);
    this.errors = applied.errors;
    this.labels = applied.labels;
    return applied.task;
  }

  /** "Parent: a then b then c" (0.8.11). */
  private withSteps(): QuickSteps | undefined {
    return quickAddSteps(this.value, this.today, this.linkDates, this.preset, this.parseOptions());
  }

  /** What the typed line says, one row each, for the panel under the box. */
  detailRows(task: NewTask): Detail[] {
    const year = Number(this.today.slice(0, 4));
    const rows: Detail[] = [];
    // +Short written mid-title stays there as a mention and still counts (0.8.12: shown here too).
    const mentions = [...(task.title ?? "").matchAll(/(?:^|\s)\+(\p{L}[\p{L}\p{N}_-]*)/gu)].map((m) => m[1]);
    const shorts = [...mentions, ...(task.projects ?? [])].filter((n, i, all) => all.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === i);
    if (shorts.length) {
      const found = shorts.map((n) => ({ n, p: this.model.byShort.get(n.toLowerCase())?.[0] }));
      rows.push({
        label: "Project",
        value: found.map(({ n, p }) => (p ? displayName(p) : `${n} (no project uses this short name)`)).join(", "),
        dot: found.map(({ p }) => projectColour(p)).find(Boolean) ?? "var(--text-faint)",
        field: "project",
      });
    }
    if (task.scheduled) rows.push({ label: "When", value: describeSchedule({ ...task.scheduled, durationMinutes: task.durationMinutes }, this.today), dot: FIELD_DOT.when, field: "when" });
    else if (task.durationMinutes) rows.push({ label: "Length", value: describeLength(task.durationMinutes), dot: "var(--text-faint)", field: "when" });
    if (task.deadline) rows.push({ label: "Deadline", value: `${humanDate(task.deadline.date, year)}${task.deadline.time ? ` ${showTime(task.deadline.time)}` : ""}`, dot: FIELD_DOT.deadline, field: "deadline" });
    if (task.repeat) rows.push({ label: "Repeats", value: task.repeat, dot: FIELD_DOT.repeat, field: "repeat" });
    if (task.reminders?.length) {
      const { label } = remindLabel(task.reminders, task, this.today);
      rows.push({ label: "Reminder", value: label.replace(/^Reminder · /, ""), dot: FIELD_DOT.remind, field: "remind" });
    }
    if (task.priority) rows.push({ label: "Priority", value: PRIORITY_NAME[task.priority], dot: PRIORITY_DOT[task.priority], field: "priority" });
    if (task.tags?.length) rows.push({ label: "Tags", value: task.tags.map((t) => `#${t}`).join(" "), dot: FIELD_DOT.tags, field: "tags" });
    // A box that can't be read (0.8.14): its row says why, in the warning colour.
    for (const f of QUICK_FIELDS) {
      const err = this.errors[f];
      if (err && !rows.some((r) => r.field === f)) rows.push({ label: QUICK_LABELS[f], value: `${this.overrides[f]?.trim()}: ${err}`, dot: "var(--color-orange)", warn: true, field: f });
    }
    rows.sort((a, b) => (a.field ? QUICK_FIELDS.indexOf(a.field) : 99) - (b.field ? QUICK_FIELDS.indexOf(b.field) : 99));
    const steps = this.withSteps()?.steps;
    if (steps) rows.push({ label: "Steps", value: steps.map((s, i) => `${i + 1} ${s.title}`).join(" → "), dot: "var(--text-muted)" });
    // Words that look like settings but weren't read stay in the title: say so (0.8.12).
    const unread = this.overrides.remind !== undefined ? [] : unreadSettings(task.title);
    if (unread.length) rows.push({ label: "Not read", value: `${unread.join(", ")} (stays in the title)`, dot: "var(--color-orange)", warn: true });
    return rows;
  }

  private render(): void {
    const task = this.parsed();
    const date = task?.scheduled?.date ?? (this.overrides.when === undefined ? this.preset?.date : undefined) ?? this.today;
    this.drawTarget(task, date);
    this.fitInput();

    this.raw.empty();
    this.raw.toggleClass("is-empty", !task);
    const rows = task ? this.detailRows(task) : [];
    // The open box keeps its row even while empty.
    if (this.editing && !rows.some((r) => r.field === this.editing)) {
      rows.push({ label: QUICK_LABELS[this.editing], value: "", dot: FIELD_DOT[this.editing], field: this.editing });
      rows.sort((a, b) => (a.field ? QUICK_FIELDS.indexOf(a.field) : 99) - (b.field ? QUICK_FIELDS.indexOf(b.field) : 99));
    }
    this.drawRows(rows);
    this.drawAddBar(rows);
    if (task) this.raw.setText(this.text(task));
  }

  /**
   * Draws the rows in place, keyed by name, so the row being edited is never taken out and put back
   * (that would lose the cursor).
   */
  private drawRows(rows: Detail[]): void {
    const keyOf = (r: Detail) => r.field ?? r.label;
    const want = new Set(rows.map(keyOf));
    for (const [key, el] of this.rowsByKey) {
      if (!want.has(key)) {
        el.remove();
        this.rowsByKey.delete(key);
      }
    }
    let cursor = this.dl.firstElementChild;
    for (const r of rows) {
      const key = keyOf(r);
      let el = this.rowsByKey.get(key);
      if (!el) {
        el = createDiv();
        this.rowsByKey.set(key, el);
      }
      if (el === cursor) cursor = cursor.nextElementSibling;
      else this.dl.insertBefore(el, cursor);
      if (r.field && r.field === this.editing) this.updateEditRow(el, r.field);
      else this.fillRow(el, r);
    }
    this.dl.toggleClass("is-hidden", rows.length === 0);
  }

  private fillRow(el: HTMLElement, r: Detail): void {
    el.empty();
    el.className = `praxis-quick-detail${r.warn ? " is-warning" : ""}${r.field ? " is-editable" : ""}`;
    el.setAttr("data-detail", r.label);
    if (r.field) el.setAttr("data-field", r.field);
    else el.removeAttribute("data-field");
    el.createEl("dt", { text: r.label });
    const dd = el.createEl("dd");
    dd.createSpan({ cls: "praxis-quick-dot" }).style.setProperty("background", r.dot);
    dd.createSpan({ text: r.value });
    const field = r.field;
    if (!field) return;
    // The value is a button: click (or Enter) to change it.
    dd.setAttr("role", "button");
    dd.setAttr("tabindex", "0");
    dd.setAttr("aria-label", `Change ${QUICK_LABELS[field].toLowerCase()}: ${r.value}`);
    dd.addEventListener("click", () => this.startEdit(field));
    dd.addEventListener("keydown", (e) => {
      if ((e.key === "Enter" || e.key === " ") && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        this.startEdit(field);
      }
    });
    const clear = el.createEl("button", { cls: "clickable-icon praxis-quick-clear", attr: { type: "button", "aria-label": `Clear ${QUICK_LABELS[field].toLowerCase()}` } });
    setIcon(clear, "x");
    clear.addEventListener("click", () => this.clearField(field));
  }

  /** "+ When", "+ Deadline"… for the fields with no row. */
  private drawAddBar(rows: Detail[]): void {
    this.addBar.empty();
    const shown = new Set(rows.map((r) => r.field).filter(Boolean));
    const missing = QUICK_FIELDS.filter((f) => !shown.has(f));
    this.addBar.toggleClass("is-hidden", missing.length === 0);
    for (const f of missing) {
      const b = this.addBar.createEl("button", { cls: "praxis-quick-add-field", attr: { type: "button", "data-field": f } });
      setIcon(b.createSpan({ cls: "praxis-quick-add-icon" }), "plus");
      b.createSpan({ text: QUICK_LABELS[f] });
      b.addEventListener("click", () => this.startEdit(f));
    }
  }

  /** Opens a field's box. A field read from the line moves its words into the box. */
  startEdit(field: QuickField): void {
    if (this.editing && this.editing !== field) this.finishEdit(false);
    if (this.overrides[field] === undefined) {
      const phrases = this.phrases?.[field];
      let text = "";
      if (phrases?.length) {
        const moved = takeFromLine(this.value, phrases);
        this.setLine(moved.input);
        text = moved.text;
      } else if (field === "when" && this.preset) {
        text = scheduleText({ scheduled: this.preset });
      }
      this.overrides[field] = text;
    }
    this.editing = field;
    this.editRow = undefined;
    this.assist?.hide();
    this.render();
  }

  /** Builds the box in the row (once), then only updates what it reads as. */
  private updateEditRow(el: HTMLElement, field: QuickField): void {
    if (this.editRow !== el || !el.querySelector(".praxis-quick-field")) {
      this.editRow = el;
      this.buildEditRow(el, field);
    }
    const preview = el.querySelector<HTMLElement>(".praxis-quick-field-preview");
    if (!preview) return;
    const err = this.errors[field];
    const text = this.overrides[field]?.trim() ?? "";
    let label = this.labels[field] ?? "";
    // Projects by name, as in the row.
    if (field === "project" && !err && text) {
      label = (readShorts(text) ?? [])
        .map((n) => {
          const p = this.model.byShort.get(n.toLowerCase())?.[0];
          return p ? displayName(p) : `${n} (no project uses this short name)`;
        })
        .join(", ");
    }
    preview.setText(err ?? (text ? label : "Empty: leave it blank for none"));
    preview.toggleClass("is-error", !!err);
    el.querySelector(".praxis-quick-field")?.setAttribute("aria-invalid", String(!!err));
  }

  private buildEditRow(el: HTMLElement, field: QuickField): void {
    this.editAssist?.destroy();
    this.editAssist = undefined;
    el.empty();
    el.className = "praxis-quick-detail is-editing";
    el.setAttr("data-detail", QUICK_LABELS[field]);
    el.setAttr("data-field", field);
    el.createEl("dt").createEl("label", { text: QUICK_LABELS[field], attr: { for: `praxis-quick-field-${field}` } });
    const dd = el.createEl("dd");
    if (field === "priority") {
      // Three choices, not a box: a segmented control, Low to High with rising bars, as in the edit
      // window (0.8.15).
      const pills = dd.createDiv({ cls: "praxis-quick-pills", attr: { role: "radiogroup", "aria-label": "Priority" } });
      const now = this.overrides.priority?.trim().toLowerCase();
      for (const [n, name, level] of [[3, "Low", 1], [2, "Medium", 2], [1, "High", 3]] as const) {
        const b = pills.createEl("button", { cls: `praxis-quick-pill is-p${n}`, attr: { type: "button", role: "radio", "aria-checked": String(now === name.toLowerCase() || now === `p${n}`) } });
        const bars = b.createSpan({ cls: "praxis-priority-bars", attr: { "aria-hidden": "true" } });
        for (let i = 1; i <= 3; i++) bars.createSpan({ cls: i <= level ? "is-on" : "" });
        b.createSpan({ text: name });
        b.addEventListener("click", () => {
          this.overrides.priority = name;
          this.finishEdit(true);
        });
      }
      pills.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        this.escaped();
        this.finishEdit(true);
      });
      segmented(pills, { full: true });
      window.setTimeout(() => pills.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus() ?? pills.querySelector("button")?.focus(), 0);
      this.clearButton(el, field);
      return;
    }
    const wrap = dd.createDiv({ cls: "praxis-quick-field-wrap" });
    // The box and its picker button; the picker opens under them, in the window's flow.
    const boxEl = wrap.createDiv({ cls: "praxis-quick-field-box" });
    const input = boxEl.createEl("input", { type: "text", cls: "praxis-quick-field", attr: { id: `praxis-quick-field-${field}`, placeholder: PLACEHOLDER[field], spellcheck: "false", autocomplete: "off" } });
    input.value = this.overrides[field] ?? "";
    input.addEventListener("input", () => {
      this.overrides[field] = input.value;
      this.render();
    });
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        e.stopPropagation();
        void this.submit();
      } else if (e.key === "Enter") {
        if (this.editAssist?.open) return;
        e.preventDefault();
        e.stopPropagation();
        this.finishEdit(true);
      } else if (e.key === "Escape") {
        if (this.editAssist?.open || this.editAssist?.justEscaped()) return;
        e.preventDefault();
        e.stopPropagation();
        this.escaped();
        this.finishEdit(true);
      }
    });
    input.addEventListener("blur", () =>
      window.setTimeout(() => {
        // Still in this row (its picker or list), or already closed: leave it.
        if (this.editing !== field || this.picker?.isOpen) return;
        if (el.contains(el.ownerDocument.activeElement)) return;
        this.finishEdit(false);
      }, 150),
    );
    if (field === "project") {
      this.editAssist = new FieldAssist(input, wrap, wrap, { today: () => this.today, linkDates: () => false, projects: () => this.model.projects.values(), dates: false });
    } else if (field === "when") {
      this.editAssist = new FieldAssist(input, wrap, wrap, { today: () => this.today, linkDates: () => false, projects: () => [], stripOnly: true });
    }
    const pick = PICKS[field];
    if (pick) {
      boxEl.addClass("has-picker");
      const btn = boxEl.createEl("button", { cls: "clickable-icon praxis-field-picker", attr: { type: "button", "aria-label": field === "remind" ? "Pick a day and time to be reminded" : `Pick the ${field === "when" ? "day" : "deadline"} and time` } });
      setIcon(btn, "calendar-clock");
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.addEventListener("click", () => this.openPicker(field, wrap, input));
    }
    dd.createDiv({ cls: "praxis-quick-field-preview", attr: { "aria-live": "polite" } });
    this.clearButton(el, field);
    window.setTimeout(() => {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }, 0);
  }

  private clearButton(el: HTMLElement, field: QuickField): void {
    const clear = el.createEl("button", { cls: "clickable-icon praxis-quick-clear", attr: { type: "button", "aria-label": `Clear ${QUICK_LABELS[field].toLowerCase()}` } });
    setIcon(clear, "x");
    clear.addEventListener("mousedown", (e) => e.preventDefault());
    clear.addEventListener("click", () => this.clearField(field));
  }

  /** The day and time picker for When, Deadline and Reminder (0.8.14). */
  openPicker(field: QuickField, wrap: HTMLElement, input: HTMLInputElement): DatePicker {
    this.picker?.close();
    const text = input.value.trim();
    let current: string | undefined;
    let time: string | undefined;
    if (field === "when") {
      const w = text ? parseWhenRepeat(text, this.today, true)?.when : undefined;
      current = w?.date;
      time = w?.start;
    } else if (field === "deadline") {
      const w = text ? parseWhen(text, this.today, true) : undefined;
      current = w?.date;
      time = w?.start;
    } else {
      const fixed = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(text);
      current = fixed?.[1];
      time = fixed?.[2] ?? remindDefaultTime();
    }
    this.picker = new DatePicker(wrap, {
      today: this.today,
      current,
      time,
      mode: "datetime",
      needTime: field === "remind",
      setIcon,
      check: field === "remind" ? (date, t) => (readQuickField("remind", `${date} ${t}`, this.today, this.parsed() ?? { title: "" }).ok ? undefined : "That time has passed, or doesn't suit this task.") : undefined,
      onPick: (date, t) => {
        this.picker = undefined;
        let value = `${date}${t ? ` ${t}` : ""}`;
        // On When, a typed end time or length and a repeat are kept.
        if (field === "when") {
          const both = text ? parseWhenRepeat(text, this.today, true) : undefined;
          const end = both?.when?.end && t ? `-${both.when.end}` : "";
          const repeat = both?.repeat ? ` ${both.repeat}${both.until ? ` until ${both.until}` : ""}` : "";
          value = `${date}${t ? ` ${t}${end}` : ""}${repeat}`;
        }
        input.value = value;
        this.overrides[field] = value;
        this.render();
        input.focus();
      },
      onCancel: () => {
        this.picker = undefined;
        input.focus();
      },
    });
    this.picker.el.addClass("is-under-field");
    return this.picker;
  }

  /** Closes the open box. A box left empty clears its field. */
  finishEdit(focusLine: boolean): void {
    if (!this.editing) return;
    this.picker?.close();
    this.picker = undefined;
    this.editAssist?.destroy();
    this.editAssist = undefined;
    this.editing = undefined;
    this.editRow = undefined;
    this.render();
    if (focusLine) this.input.focus();
  }

  /**
   * ×: the field is empty from now on. Markers (+Short, #tag, p1, {date}) are taken out of the line;
   * words ("next week") stay in the title.
   */
  clearField(field: QuickField): void {
    const phrases = this.overrides[field] === undefined ? this.phrases?.[field] ?? [] : [];
    if (phrases.length && phrases.every(isMarker)) {
      let line = this.value;
      for (const p of phrases) line = removeWords(line, p);
      // A +Short mid-title is a mention that still counts: keep the word, drop the +.
      if (field === "project") line = line.replace(/(^|\s)\+(\p{L}[\p{L}\p{N}_-]*)/gu, "$1$2");
      this.setLine(line);
      delete this.overrides[field];
    } else {
      if (field === "project") this.setLine(this.value.replace(/(^|\s)\+(\p{L}[\p{L}\p{N}_-]*)/gu, "$1$2"));
      this.overrides[field] = "";
    }
    this.editing = undefined;
    this.editRow = undefined;
    this.editAssist?.destroy();
    this.editAssist = undefined;
    this.picker?.close();
    this.picker = undefined;
    this.render();
    // The × that had the focus is gone: back to the line.
    this.input.focus();
    this.refreshAssist();
  }

  /** Changes the typed line from here (a field's words moved out, a marker removed). */
  private setLine(text: string): void {
    this.value = text;
    this.input.value = text;
  }

  /** The line's hint, worked out again once a field is set or cleared. */
  private refreshAssist(): void {
    if (this.input.ownerDocument.activeElement === this.input) this.assist?.update();
    else this.assist?.hide();
  }

  /** Uses each project's own capitalisation of its short name. */
  private normalised(task: NewTask): NewTask {
    return {
      ...task,
      projects: task.projects?.map((n) => this.model.byShort.get(n.toLowerCase())?.[0]?.shorts.find((x) => x.toLowerCase() === n.toLowerCase()) ?? n),
    };
  }

  /** The task line, and its note lines when a note was written. */
  private text(task: NewTask): string {
    const steps = this.withSteps()?.steps ?? [];
    return [formatTaskLine(this.normalised(task)), ...noteLines(this.note, ""), ...steps.map((s) => formatTaskLine(this.normalised(s)))].join("\n");
  }

  private async submit(): Promise<void> {
    const task = this.parsed();
    if (!task) return;
    // A box that can't be read: open it rather than add a task without it.
    const bad = QUICK_FIELDS.find((f) => this.errors[f]);
    if (bad) {
      if (this.editing !== bad) this.startEdit(bad);
      return;
    }
    this.forceClose();
    const date = task.scheduled?.date ?? this.today;
    await this.onAdd(this.text(task), date, this.targetOf(task, date).now);
  }

  private forceClose(): void {
    this.editing = undefined;
    this.picker?.close();
    this.picker = undefined;
    super.close();
  }

  private escaped(): void {
    this.escaping = true;
    window.setTimeout(() => (this.escaping = false), 0);
  }

  /** Escape that only dismissed a hint, the + list, the picker or a field's box leaves the window open. */
  close(): void {
    if (this.escaping || this.assist?.justEscaped() || this.editAssist?.justEscaped()) return;
    if (this.picker?.isOpen) {
      this.picker.cancel();
      this.escaped();
      return;
    }
    if (this.editing) {
      this.finishEdit(true);
      this.escaped();
      return;
    }
    super.close();
  }

  onClose(): void {
    this.stopKeyboard?.();
    this.assist?.destroy();
    this.editAssist?.destroy();
    this.contentEl.empty();
  }
}
