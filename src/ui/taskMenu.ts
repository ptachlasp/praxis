import { Menu } from "obsidian";
import { IndexedTask } from "../model/types";
import { openAt } from "./render";
import { displayName } from "../model/build";
import { isFinishedStatus } from "../model/statuses";
import type PraxisPlugin from "../main";

export interface TaskMenuOptions {
  /** The item clicked was the task's deadline (offer to remove that rather than its date). */
  deadline?: boolean;
  /** Leave out the jump to the view the menu was opened from. */
  from?: "calendar" | "timeline";
  /** The occurrence clicked, for a repeating task drawn on a later date. */
  occurrence?: string;
}

type Item = { setTitle(t: string): Item; setIcon(i: string): Item; onClick(f: () => unknown): Item; setDisabled?(d: boolean): Item; setWarning?(w: boolean): Item };

/** The right-click menu for a task, the same in every view. */
export function showTaskMenu(plugin: PraxisPlugin, task: IndexedTask, ev: MouseEvent, opts: TaskMenuOptions = {}): void {
  const menu = new Menu();
  const add = (title: string, icon: string, run: () => unknown, extra?: (i: Item) => void) =>
    menu.addItem((raw) => {
      const i = raw as unknown as Item;
      i.setTitle(title).setIcon(icon).onClick(run);
      extra?.(i);
    });
  const closed = task.status === "done" || task.status === "cancelled";
  const dated = !!(task.scheduled || task.deadline);

  const occ = opts.occurrence;
  const later = !!plugin.laterOccurrence(task, occ);
  add("Edit task…", "pencil", () => plugin.editTask(task, occ));
  add("Show in note", "file-text", () => void openAt(plugin.app, task.path, task.lineNo));
  add("Open note in new tab", "file-plus", () => void openAt(plugin.app, task.path, task.lineNo, true));
  menu.addSeparator();
  if (later) add("Mark this one complete", "check-square", () => void plugin.toggle(task, occ));
  else add(closed ? "Mark not done" : "Mark complete", closed ? "square" : "check-square", () => void plugin.toggle(task));
  if (opts.deadline && task.deadline) add("Remove deadline", "calendar-x", () => void plugin.reschedule(task, { deadline: null }, occ));
  else if (task.scheduled) add("Remove date", "calendar-x", () => void plugin.reschedule(task, { scheduled: null }, occ));
  if (!closed) {
    add(opts.deadline ? "Postpone the deadline a day" : "Postpone a day", "chevrons-right", () => void plugin.postponeDay(task, { deadline: opts.deadline, occurrence: occ }));
    add("Postpone to next week", "calendar-clock", () => void plugin.postpone(task, plugin.nextWeek(), occ));
  }
  // Quick changes without the edit window (0.8.12). Each opens a short list where the menu was.
  add("Priority…", "signal", () => showPriorityMenu(plugin, task, ev));
  add("Project…", "folder-kanban", () => showProjectMenu(plugin, task, ev));
  if (!task.step) add("Duplicate", "copy", () => void plugin.duplicateTask(task));
  menu.addSeparator();
  if (opts.from !== "calendar") {
    add(dated ? "View in calendar" : "View in calendar (no date)", "calendar-days", () => void plugin.showInCalendar(task), (i) => i.setDisabled?.(!dated));
  }
  if (opts.from !== "timeline") {
    const can = dated && task.projectPaths.length > 0;
    const why = !dated ? " (no date)" : !task.projectPaths.length ? " (no project)" : "";
    add(`View on timeline${why}`, "gantt-chart", () => void plugin.showOnTimeline(task), (i) => i.setDisabled?.(!can));
  }
  menu.addSeparator();
  add(task.repeat ? "Delete…" : "Delete task", "trash-2", () => void plugin.deleteTask(task, occ), (i) => i.setWarning?.(true));
  menu.showAtMouseEvent(ev);
}

type Choice = { setTitle(t: string): Choice; setIcon(i: string): Choice; onClick(f: () => unknown): Choice; setChecked?(c: boolean | null): Choice };

function choices(ev: MouseEvent, items: { title: string; icon: string; checked: boolean; run: () => unknown }[]): void {
  const menu = new Menu();
  for (const it of items) {
    menu.addItem((raw) => {
      const i = raw as unknown as Choice;
      i.setTitle(it.title).setIcon(it.icon).onClick(it.run);
      i.setChecked?.(it.checked);
    });
  }
  menu.showAtMouseEvent(ev);
}

/** High, Medium, Low, None (0.8.12). */
export function showPriorityMenu(plugin: PraxisPlugin, task: IndexedTask, ev: MouseEvent): void {
  const now = task.priority ?? null;
  choices(
    ev,
    ([[1, "High"], [2, "Medium"], [3, "Low"], [null, "No priority"]] as [1 | 2 | 3 | null, string][]).map(([p, title]) => ({
      title,
      icon: p ? "flag" : "x",
      checked: now === p,
      run: () => void plugin.setTaskPriority(task, p),
    })),
  );
}

/**
 * Open projects by name, then "No project" (0.8.12). Only projects with a short name can be named
 * on a line. The tick shows the project named at the end of the line.
 */
export function showProjectMenu(plugin: PraxisPlugin, task: IndexedTask, ev: MouseEvent): void {
  const model = plugin.index.model;
  const trailing = task.projects.filter((p) => p.trailing).map((p) => p.name.toLowerCase());
  const open = [...model.projects.values()]
    .filter((p) => p.shorts.length && !isFinishedStatus(model.statuses, p.status))
    .sort((a, b) => displayName(a).localeCompare(displayName(b)));
  const items = open.map((p) => ({
    title: `${displayName(p)} (+${p.shorts[0]})`,
    icon: "folder",
    checked: p.shorts.some((sh) => trailing.includes(sh.toLowerCase())),
    run: () => void plugin.setTaskProject(task, p.shorts[0]),
  }));
  items.push({ title: "No project", icon: "x", checked: !trailing.length, run: () => void plugin.setTaskProject(task, null) });
  choices(ev, items);
}
