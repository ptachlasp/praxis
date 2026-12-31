import { setProjectColour } from "./ink";
import { describeReminder } from "../nl/remindWords";
import { App, Component, MarkdownRenderer, Platform, setIcon, TFile, WorkspaceLeaf } from "obsidian";
import { displayName } from "../model/build";
import { projectMark } from "./iconPicker";
import { colourValue, NAMED_COLOURS } from "./colours";
import { IndexedTask, Model, Project } from "../model/types";
import { isHeldUp } from "../model/sequence";
import { Query, QueryResult, explainQuery, priorityOfHeading } from "../query/query";
import { humanDate, humanRange, minutesToTime, showTime, timeToMinutes } from "../task/datetime";
import { isClosed, STATUS_LABEL } from "../task/types";
import { plainTitle } from "../undo/lines";
import { formatGap } from "../task/format";

export interface RenderHost {
  app: App;
  model: Model;
  today: string;
  toggle: (task: IndexedTask) => void;
  /** Opens the task editor; clicking a task's text calls it. */
  edit?: (task: IndexedTask) => void;
  /** The right-click menu for a task. */
  menu?: (task: IndexedTask, ev: MouseEvent) => void;
  /** Opens the calendar on a date (clicking a date under a task). */
  showDate?: (date: string) => void;
  /** Moves a task to tomorrow (the >> button on a row). */
  /** Postpone a day; `deadline` when the row stands for the task's deadline (0.8.1). */
  postpone?: (task: IndexedTask, opts?: { deadline?: boolean }) => void;
}

/** A project's colour as CSS: a colour name, or a hex/rgb/hsl value as written. */
export function projectColour(p?: Project): string | undefined {
  return colourValue(p?.colour);
}


export { NAMED_COLOURS, colourValue };

/** The name shown on a project pill: its short name without the +, or else its display name. */
export function projectLabel(p: Project): string {
  return p.short ?? displayName(p);
}

/** A coloured, clickable pill for a project. */
function projectPill(host: RenderHost, parent: HTMLElement, p: Project, full = false): HTMLElement {
  // In a title, the short name; on the line under it (0.8.16), the icon and the name in full.
  const pill = chip(parent, "praxis-project-pill", full ? displayName(p) : projectLabel(p), undefined, displayName(p));
  if (full) pill.prepend(projectMark(pill, p));
  const colour = projectColour(p);
  if (colour) setProjectColour(pill, colour);
  pill.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    void openAt(host.app, p.path, undefined, e.ctrlKey || e.metaKey);
  });
  onMiddleClick(pill, () => void openAt(host.app, p.path, undefined, true));
  return pill;
}

/**
 * Recognised +markers in rendered title text become project pills, or, in plain
 * mode, plain names, with the omitted project's marker removed altogether.
 */
function decorateMentions(host: RenderHost, el: HTMLElement, plain = false, omitPath?: string): void {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    const text = node.data;
    const rx = /(^|\s)\+(\p{L}[\p{L}\p{N}_-]*)/gu;
    let m: RegExpExecArray | null;
    let last = 0;
    const parts: (string | HTMLElement)[] = [];
    while ((m = rx.exec(text))) {
      const project = host.model.byShort.get(m[2].toLowerCase())?.[0];
      if (!project) continue;
      const start = m.index + m[1].length;
      const end = start + 1 + m[2].length;
      parts.push(text.slice(last, start));
      if (plain) {
        if (project.path === omitPath) {
          // Drop the marker and one space next to it.
          last = text[end] === " " ? end + 1 : end;
          continue;
        }
        parts.push(m[2]);
      } else {
        const holder = createSpan();
        parts.push(projectPill(host, holder, project));
      }
      last = end;
    }
    if (!parts.length) continue;
    parts.push(text.slice(last));
    node.replaceWith(...parts);
  }
}

/**
 * Calls `open` on a middle click (the wheel button), e.g. to open a note in a new tab. With `skip`,
 * a press on a matching element inside (a link, a button) is left to that element.
 */
export function onMiddleClick(el: HTMLElement, open: () => void, skip?: string): void {
  const skipped = (e: MouseEvent) => !!skip && !!(e.target as HTMLElement | null)?.closest?.(skip);
  // Stops Windows' autoscroll cursor from appearing on the wheel press.
  el.addEventListener("mousedown", (e) => {
    if (e.button === 1 && !skipped(e)) e.preventDefault();
  });
  el.addEventListener("auxclick", (e) => {
    if (e.button !== 1 || skipped(e)) return;
    e.preventDefault();
    e.stopPropagation();
    open();
  });
}

export async function openAt(app: App, path: string, line?: number, newLeaf = false): Promise<void> {
  const file = app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) return;
  const leaf = leafForNote(app, path, newLeaf);
  await leaf.openFile(file, line !== undefined ? { eState: { line } } : undefined);
}

/**
 * Opens a project note from a Praxis view: in the view's own tab (Back returns to the view),
 * or in a new tab with Ctrl/Cmd-click or middle-click.
 */
export async function openProjectNote(app: App, leaf: WorkspaceLeaf, path: string, newLeaf = false): Promise<void> {
  const file = app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) return;
  const target = newLeaf ? app.workspace.getLeaf("tab") : leaf;
  await target.openFile(file, { active: true });
  if (!newLeaf) app.workspace.setActiveLeaf?.(target, { focus: true });
}

const isPraxisLeaf = (leaf: WorkspaceLeaf | null | undefined) => !!leaf?.view?.getViewType?.().startsWith("praxis-");

/**
 * Where to open a note. From a note, as Obsidian would. From a Praxis view, never in place of the
 * view (they keep a back/forward history, so Obsidian would otherwise reuse their tab): a tab
 * already showing the note, else the note tab used most recently, else a new tab.
 */
export function leafForNote(app: App, path: string, newLeaf: boolean): WorkspaceLeaf {
  const ws = app.workspace;
  if (newLeaf) return ws.getLeaf("tab");
  const active = ws.getMostRecentLeaf?.() ?? null;
  if (!isPraxisLeaf(active)) return ws.getLeaf(false);
  let showing: WorkspaceLeaf | undefined;
  let recent: WorkspaceLeaf | undefined;
  const time = (l: WorkspaceLeaf) => (l as unknown as { activeTime?: number }).activeTime ?? 0;
  const visit = (l: WorkspaceLeaf) => {
    if (isPraxisLeaf(l) || l.getRoot?.() !== ws.rootSplit) return;
    const file = (l.view as unknown as { file?: TFile }).file;
    if (file?.path === path && !showing) showing = l;
    if (l.view?.getViewType?.() === "markdown" && !(l as unknown as { pinned?: boolean }).pinned && (!recent || time(l) > time(recent))) recent = l;
  };
  if (ws.iterateAllLeaves) ws.iterateAllLeaves(visit);
  return showing ?? recent ?? ws.getLeaf("tab");
}

/** Opens a link from a Praxis view or query block (see leafForNote for which tab). */
function openLink(app: App, href: string, sourcePath: string, newLeaf: boolean): void {
  const active = app.workspace.getMostRecentLeaf?.() ?? null;
  if (newLeaf || !isPraxisLeaf(active)) {
    void app.workspace.openLinkText(href, sourcePath, newLeaf);
    return;
  }
  const dest = app.metadataCache.getFirstLinkpathDest(href.split("#")[0], sourcePath);
  if (!dest) {
    void app.workspace.openLinkText(href, sourcePath, "tab");
    return;
  }
  void leafForNote(app, dest.path, false).openFile(dest);
}

/** Lets rendered [[links]] and tags inside our views work like they do in notes. */
export function handleLinks(app: App, el: HTMLElement, sourcePath: () => string): void {
  el.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a.internal-link");
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    const href = a.dataset.href ?? a.getAttribute("href") ?? "";
    openLink(app, href, sourcePath(), e.ctrlKey || e.metaKey);
  });
  // 0.8.13: a middle click on a link opens it in a new tab, as in a note.
  el.addEventListener("auxclick", (e) => {
    if (e.button !== 1) return;
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a.internal-link");
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    openLink(app, a.dataset.href ?? a.getAttribute("href") ?? "", sourcePath(), true);
  });
}

/** What a middle click on a task row leaves to the element under it (0.8.13). */
export const MIDDLE_SKIP = "a, button, input, .praxis-project-pill";

/** Makes a date chip clickable (opens the calendar on that day). */
function dateLink(el: HTMLElement, open: () => void): void {
  el.addClass("is-clickable");
  el.addEventListener("mousedown", (e) => e.stopPropagation());
  el.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    open();
  });
}

function chip(parent: HTMLElement, cls: string, text: string, icon?: string, title?: string): HTMLElement {
  const el = parent.createSpan({ cls: `praxis-chip ${cls}` });
  if (icon) setIcon(el.createSpan({ cls: "praxis-chip-icon" }), icon);
  el.createSpan({ text });
  if (title) el.setAttr("aria-label", title);
  return el;
}

export interface TaskRenderOptions {
  hidden?: Set<string>;
  shortMode?: boolean;
  /** Don't show these project pills (e.g. inside that project's own card). */
  omitProject?: string;
  /** No project pills at all; markers in the title show as plain names (project cards). */
  plainProjects?: boolean;
  /** The day this row is listed under (the agenda): its single-day date isn't repeated, only its time. */
  dayContext?: string;
  /** The row stands for the task's deadline (agenda deadline rows, Deadlines coming up): >> moves the deadline. */
  deadlineRow?: boolean;
}

const PRIORITY_LABEL: Record<number, string> = { 1: "High priority", 2: "Medium priority", 3: "Low priority" };

/** One task row: checkbox, title, then its details as chips. */
export function renderTask(
  host: RenderHost,
  parent: HTMLElement,
  task: IndexedTask,
  component: Component,
  opts: TaskRenderOptions = {},
): HTMLElement {
  const hidden = opts.hidden ?? new Set<string>();
  const short = !!opts.shortMode;
  const closed = isClosed(task.status);
  const year = Number(host.today.slice(0, 4));

  // Deliberately not Obsidian's "task-list-item" class: inside a note, Obsidian's
  // own task-list styling shifts that checkbox out of view.
  const li = parent.createEl("li", { cls: "praxis-task" });
  li.dataset.task = task.statusChar;
  if (closed) li.addClass("is-checked");
  li.toggleClass(`praxis-status-${task.status}`, true);
  // The first of its projects with a colour tints the row (in Praxis views; see styles.css).
  const tint = task.projectPaths.map((p) => projectColour(host.model.projects.get(p))).find(Boolean);
  if (tint) {
    li.addClass("has-project-colour");
    setProjectColour(li, tint);
  }

  // 0.8.13: a middle click anywhere on the row opens the task's note in a new tab.
  onMiddleClick(li, () => void openAt(host.app, task.path, task.lineNo, true), MIDDLE_SKIP);

  const box = li.createEl("input", { type: "checkbox", cls: "task-list-item-checkbox" });
  box.checked = closed;
  box.dataset.task = task.statusChar;
  box.setAttr("aria-label", closed ? "Mark as not done" : "Mark as done");
  // Stop the click reaching the editor, which would otherwise open the query block for editing.
  box.addEventListener("mousedown", (e) => e.stopPropagation());
  box.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    host.toggle(task);
  });

  if (host.menu) {
    li.addEventListener("contextmenu", (e) => {
      // Links inside the text keep Obsidian's own menu.
      if ((e.target as HTMLElement).closest("a.internal-link, a.external-link")) return;
      e.preventDefault();
      e.stopPropagation();
      host.menu!(task, e);
    });
  }

  const body = li.createDiv({ cls: "praxis-task-body" });
  const line = body.createDiv({ cls: "praxis-task-line" });
  const title = line.createSpan({ cls: "praxis-task-title" });
  const text = task.title || "(untitled)";
  if (!/[[\]*_`~=$<>#!|\\]|https?:/.test(text)) {
    // Plain text needs no Markdown rendering; drawing it at once avoids a flicker on refresh.
    title.setText(text);
    decorateMentions(host, title, opts.plainProjects, opts.omitProject);
  } else {
    const scratch = createDiv();
    void MarkdownRenderer.render(host.app, text, scratch, task.path, component).then(() => {
      // Rendered Markdown arrives wrapped in a paragraph; keep only its inline content.
      const first = scratch.firstElementChild;
      const source = first && first.tagName === "P" ? first : scratch;
      title.append(...Array.from(source.childNodes));
      decorateMentions(host, title, opts.plainProjects, opts.omitProject);
    });
  }
  if (host.edit) {
    title.addClass("is-editable");
    // Keeps the editor from opening the query block for editing when the text is clicked in Live Preview.
    title.addEventListener("mousedown", (e) => {
      if (e.button === 0) e.stopPropagation();
    });
    title.addEventListener("click", (e) => {
      // Links and project pills inside the text keep their own behaviour.
      if ((e.target as HTMLElement).closest("a, .praxis-project-pill")) return;
      e.preventDefault();
      e.stopPropagation();
      host.edit!(task);
    });
  }
  if (task.note) {
    // A small grey note icon; the note shows on hover, and a tap (or click) opens it under the row.
    const icon = line.createSpan({ cls: "praxis-note-icon", attr: { "aria-label": task.note, "data-tooltip-position": "top", role: "button", tabindex: "0" } });
    setIcon(icon, "sticky-note");
    const note = task.note;
    const toggleNote = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      const open = li.querySelector(":scope > .praxis-task-note");
      if (open) {
        open.remove();
        li.removeClass("has-open-note");
        icon.removeClass("is-open");
        return;
      }
      const el = li.createDiv({ cls: "praxis-task-note" });
      for (const line of note.split("\n")) el.createDiv({ text: line });
      icon.addClass("is-open");
      li.addClass("has-open-note");
    };
    icon.addEventListener("mousedown", (e) => e.stopPropagation());
    icon.addEventListener("click", toggleNote);
    icon.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") toggleNote(e);
    });
  }
  if (task.status === "doing" || task.status === "waiting") {
    chip(line, `praxis-status-chip is-${task.status}`, STATUS_LABEL[task.status]);
  }

  // 0.8.16: the project and steps under the title; priority and dates at the end of the row (under
  // the title when the list is narrow); the rest are details, which the agenda shows on hover.
  const meta = body.createDiv({ cls: "praxis-task-meta" });
  const side = li.createDiv({ cls: "praxis-task-side" });
  const details = meta.createSpan({ cls: "praxis-task-details" });

  // Sequences (0.8.11): which step this is, and what it's waiting on.
  if (task.step && !hidden.has("steps")) {
    const parentTask = host.model.byId.get(task.step.parentId);
    const live = parentTask?.sequence?.liveId ? host.model.byId.get(parentTask.sequence.liveId) : undefined;
    const name = parentTask ? plainTitle(parentTask.title) : "";
    chip(meta, "praxis-step", `${name ? `${name} · ` : ""}${task.step.index}/${task.step.count}`, "list-ordered", `Step ${task.step.index} of ${task.step.count}${name ? ` of ${name}` : ""}`);
    if (!closed && task.step.state === "waiting") {
      const held = isHeldUp(task, host.today);
      li.addClass(held ? "is-held-up" : "is-waiting-step");
      const on = live ? plainTitle(live.title) : "an earlier step";
      if (held) chip(meta, "praxis-held", `Held up · waiting on ${on}`, "hourglass", "Its day has come, but a step from an earlier day is still open");
      else {
        const when = !task.scheduled && task.step.expected ? ` · expected ${humanDate(task.step.expected, year)}` : "";
        chip(meta, "praxis-waiting-step", `After ${on}${when}`, "hourglass", task.after ? `Comes up ${formatGap(task.after)} the step before` : "Comes up when the step before is done");
      }
    }
  } else if (task.sequence && !hidden.has("steps")) {
    chip(meta, "praxis-step is-parent", `${task.sequence.done}/${task.sequence.stepIds.length} steps`, "list-ordered", "Steps done, in order");
  }

  if (!hidden.has("project") && !opts.plainProjects) {
    // Projects already shown as a pill inside the title aren't repeated here.
    const inTitle = new Set(
      task.projects
        .filter((m) => !m.trailing)
        .map((m) => host.model.byShort.get(m.name.toLowerCase())?.[0]?.path)
        .filter((x): x is string => !!x),
    );
    for (const path of task.projectPaths) {
      if (path === opts.omitProject || inTitle.has(path)) continue;
      const p = host.model.projects.get(path);
      if (p) projectPill(host, meta, p, true);
    }
    for (const name of task.unknownProjects) {
      if (task.projects.some((m) => m.name === name && !m.trailing)) continue;
      chip(meta, "praxis-project-pill is-unknown", name, undefined, `No project has the short name ${name}`);
    }
  }

  const s = task.scheduled;
  const underItsDay = !!s && !s.endDate && opts.dayContext === s.date;
  if (s && !hidden.has("scheduled date") && !(underItsDay && (!s.start || hidden.has("time")))) {
    let text: string;
    if (s.endDate) text = humanRange(s.date, s.endDate, year);
    else text = underItsDay ? "" : humanDate(s.date, year);
    if (s.start && !hidden.has("time")) {
      // An old ITM duration ("14:00 2h") is shown as the range it implies.
      const end = s.end ?? (task.durationMinutes ? minutesToTime(timeToMinutes(s.start) + task.durationMinutes) : undefined);
      const time = end ? `${showTime(s.start)}–${showTime(end)}` : showTime(s.start);
      text = text ? `${text} · ${time}` : time;
    }
    const end = s.endDate ?? s.date;
    const el = chip(side, "praxis-date", text, "calendar", task.step?.derived ? "Worked out from the step before" : host.showDate ? "Scheduled: open this day in the calendar" : "Scheduled");
    if (task.step?.derived) el.addClass("is-derived");
    if (host.showDate) dateLink(el, () => host.showDate!(s.date));
    if (!closed && end < host.today) el.addClass("is-overdue");
    else if (!closed && s.date <= host.today && end >= host.today) el.addClass("is-today");
  } else if (!s && task.durationMinutes && !hidden.has("time")) {
    chip(side, "praxis-date", `${task.durationMinutes} min`, "timer", "Duration");
  }

  if (task.deadline && !hidden.has("due date")) {
    const d = task.deadline;
    const el = chip(side, "praxis-deadline", `${humanDate(d.date, year)}${d.time ? ` ${showTime(d.time)}` : ""}`, "flag", host.showDate ? "Deadline: open this day in the calendar" : "Deadline");
    // The flag says "due"; the word is there to be read out.
    el.lastElementChild?.prepend(el.createSpan({ cls: "praxis-spoken", text: "Due " }));
    if (host.showDate) dateLink(el, () => host.showDate!(d.date));
    if (!closed && d.date < host.today) el.addClass("is-overdue");
    else if (!closed && d.date === host.today) el.addClass("is-today");
  }

  if (task.repeat && !hidden.has("recurrence rule")) {
    const until = task.until ? ` until ${humanDate(task.until, year)}` : "";
    const skipped = task.skip?.length ? ` · ${task.skip.length} skipped` : "";
    const tip = task.skip?.length ? `Repeats. Skipped: ${task.skip.map((d) => humanDate(d, year)).join(", ")}` : "Repeats";
    chip(details, "praxis-repeat", `${task.repeat}${until}${skipped}`, "repeat", tip);
  }
  if (task.reminders?.length && !hidden.has("reminder") && !closed) {
    const words = task.reminders.map((r) => describeReminder(r, host.today)).join(", ");
    chip(side, "praxis-remind", "", "bell", `Reminder: ${words}`);
  }
  if (task.priority && !hidden.has("priority")) {
    // The rising bars of the priority buttons (p1 is all three); "p1" is still there to be read out.
    const el = chip(side, `praxis-priority is-p${task.priority}`, `p${task.priority}`, undefined, PRIORITY_LABEL[task.priority]);
    const bars = el.createSpan({ cls: "praxis-priority-bars", attr: { "aria-hidden": "true" } });
    for (let i = 1; i <= 3; i++) bars.createSpan({ cls: i <= 4 - task.priority ? "is-on" : "" });
    el.prepend(bars);
    side.prepend(el);
  }
  if (!short && !hidden.has("tags")) {
    for (const tag of task.tags) chip(details, "praxis-tag", `#${tag}`);
  }
  if (task.completion && !hidden.has("done date")) {
    chip(side, "praxis-done", humanDate(task.completion.date, year), "check", "Completed");
  }
  if (!short && !hidden.has("backlink")) {
    const link = details.createEl("a", {
      cls: "praxis-backlink",
      text: task.heading ? `${task.basename} › ${task.heading}` : task.basename,
      href: "#",
    });
    link.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void openAt(host.app, task.path, task.lineNo, e.ctrlKey || e.metaKey);
    });
    onMiddleClick(link, () => void openAt(host.app, task.path, task.lineNo, true));
  }
  if (details.childElementCount) meta.append(details);
  else details.remove();
  li.toggleClass("has-meta", !!meta.childElementCount);
  if (!meta.childElementCount) meta.remove();
  else if (meta.childElementCount === 1 && meta.firstElementChild === details) {
    meta.addClass("is-details-only");
    body.addClass("has-details-only");
  }
  if (!side.childElementCount) side.remove();
  // Phones and tablets: the task's menu (Postpone, Edit, Delete…) from a tap, as there's no hover
  // and a long press is easy to miss (0.7.10).
  if (host.menu && Platform.isMobile) {
    const more = li.createEl("button", { cls: "praxis-task-more clickable-icon", attr: { "aria-label": "Task options" } });
    setIcon(more, "more-vertical");
    more.addEventListener("mousedown", (e) => e.stopPropagation());
    more.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      host.menu!(task, e);
    });
  }
  // Postpone to tomorrow: shows when the row is hovered (on phones and tablets it's in the menu instead).
  if (host.postpone && !closed && !Platform.isMobile && !hidden.has("postpone button")) {
    const later = li.createEl("button", { cls: "praxis-postpone clickable-icon", attr: { "aria-label": opts.deadlineRow ? "Postpone the deadline a day" : "Postpone a day" } });
    setIcon(later, "chevrons-right");
    later.addEventListener("mousedown", (e) => e.stopPropagation());
    later.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      host.postpone!(task, { deadline: opts.deadlineRow });
    });
  }
  return li;
}

/** Renders a query result: errors, explanation, groups and tasks. */
export function renderResult(
  host: RenderHost,
  parent: HTMLElement,
  query: Query,
  result: QueryResult,
  component: Component,
  opts: { emptyText?: string; extraHidden?: string[]; omitProject?: string; emptyHint?: string; errorsIn?: HTMLElement } = {},
): void {
  const hidden = new Set([...query.hidden, ...(opts.extraHidden ?? [])]);
  renderErrors(opts.errorsIn ?? parent, query);
  if (query.explain) {
    const ex = parent.createDiv({ cls: "praxis-explain" });
    ex.createDiv({ cls: "praxis-explain-title", text: "Explanation of this query" });
    const ul = ex.createEl("ul");
    for (const line of explainQuery(query)) ul.createEl("li", { text: line });
  }
  if (!result.shown) {
    parent.createDiv({ cls: "praxis-empty", text: opts.emptyText ?? "No matching tasks." });
    if (opts.emptyHint) {
      // Backticks in the hint become inline code.
      const hint = parent.createDiv({ cls: "praxis-empty-hint" });
      opts.emptyHint.split(/(`[^`]+`)/).forEach((part) => {
        if (part.startsWith("`")) hint.createEl("code", { text: part.slice(1, -1) });
        else hint.append(part);
      });
    }
    return;
  }
  for (const group of result.groups) {
    const box = groupBox(parent, group.headings);
    group.headings.forEach((h, depth) => {
      const el = box.createDiv({ cls: `praxis-group-heading is-level-${Math.min(depth + 1, 3)}` });
      el.createSpan({ text: h });
      if (depth === group.headings.length - 1 && !hidden.has("task count")) {
        el.createSpan({ cls: "praxis-count", text: String(group.tasks.length) });
      }
    });
    const ul = box.createEl("ul", { cls: "praxis-task-list" });
    for (const t of group.tasks) {
      renderTask(host, ul, t, component, { hidden, shortMode: query.shortMode, omitProject: opts.omitProject });
    }
  }
  if (!hidden.has("task count")) {
    const more = result.matched > result.shown ? ` (of ${result.matched})` : "";
    parent.createDiv({ cls: "praxis-footer", text: `${result.shown} ${result.shown === 1 ? "task" : "tasks"}${more}` });
  }
}

/**
 * A group of results. When it's grouped by priority, it carries a coloured bar down its side
 * (p1 red, p2 amber, p3 blue-grey; tasks without a priority have none).
 */
export function groupBox(parent: HTMLElement, headings: string[]): HTMLElement {
  if (!headings.length) return parent;
  const box = parent.createDiv({ cls: "praxis-result-group" });
  const priority = headings.map(priorityOfHeading).filter(Boolean).pop();
  if (priority) box.addClass("praxis-priority-group", `is-p${priority}`);
  return box;
}

export function renderErrors(parent: HTMLElement, query: Query): void {
  if (!query.errors.length) return;
  const box = parent.createDiv({ cls: "praxis-errors" });
  box.createDiv({ cls: "praxis-errors-title", text: query.errors.some((e) => e.filter) ? "No tasks show until this is fixed:" : "Some lines of this query were ignored:" });
  const ul = box.createEl("ul");
  for (const e of query.errors) {
    const li = ul.createEl("li");
    li.createEl("code", { text: e.line });
    li.createSpan({ text: ` — ${e.message}` });
  }
}
