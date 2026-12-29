import { setProjectColour } from "./ink";
import { ItemView, Menu, Platform, setIcon, WorkspaceLeaf } from "obsidian";
import { statusName } from "../model/statuses";
import { displayName } from "../model/build";
import { IndexedTask, Project } from "../model/types";
import { parseQuery } from "../query/query";
import { humanDate } from "../task/datetime";
import { isClosed } from "../task/types";
import { addViewOptions, barButton, renderSortButton, renderViewBar } from "./viewBar";
import { FilterBar, NameModal } from "./filterBar";
import { projectStamp, stampButton } from "./iconPicker";
import { progressMarks, projectProgress } from "../model/projectNote";
import { groupKey, NO_GROUP } from "../model/projectGroups";
import { handleLinks, onMiddleClick, openProjectNote, projectColour, renderErrors, renderTask } from "./render";
import type PraxisPlugin from "../main";

export const VIEW_PROJECTS = "praxis-projects";
const DRAG_TYPE = "application/x-praxis-project";
const DRAG_GROUP = "application/x-praxis-group";

/** Where a section puts a project dropped into it. */
type Placement = { kind: "status"; id: string; name: string } | { kind: "group"; name: string | null };

interface Row {
  project: Project;
  tasks: IndexedTask[];
}

interface Section {
  key: string;
  title: string;
  placement: Placement;
  rows: Row[];
  /** Grouping by project group: the group's finished projects, folded at the bottom. */
  finished?: Row[];
  defaultOpen: boolean;
  /** A project group's name (its heading can be dragged and renamed). */
  group?: string;
}


/** Lists projects by status, each with its next step, deadline and open tasks. */
export class ProjectsView extends ItemView {
  /** View options in Obsidian's ⋮ menu for the tab (0.7.10), as in the toolbar. */
  onPaneMenu(menu: Menu, source: string): void {
    super.onPaneMenu(menu, source);
    addViewOptions(menu, this.plugin, this.leaf);
    this.plugin.addCleanupItem(menu);
  }

  private listEl!: HTMLElement;
  private expanded = new Set<string>();
  /** Status groups the user has opened or closed, remembered across refreshes. */
  private groupOpen = new Map<string, boolean>();
  private toolbarEl!: HTMLElement;
  private filterWrap!: HTMLElement;

  constructor(
    leaf: WorkspaceLeaf,
    private plugin: PraxisPlugin,
  ) {
    super(leaf);
  }

  /** Obsidian keeps a back/forward history for views that say they can be navigated. */
  navigation = true;

  /** Zoomed out (0.8.17): every project as an icon and a name, in its project group. */
  private get overview(): boolean {
    return this.plugin.settings.projectsOverview;
  }

  getViewType(): string {
    return VIEW_PROJECTS;
  }
  getDisplayText(): string {
    return "Praxis projects";
  }
  getIcon(): string {
    return "folder-kanban";
  }

  async onOpen(): Promise<void> {
    const root = this.contentEl;
    root.empty();
    root.addClass("praxis-view", "praxis-projects-view");
    this.toolbarEl = root.createDiv({ cls: "praxis-toolbar praxis-projects-toolbar" });
    this.filterWrap = root.createDiv({ cls: "praxis-cal-filter" });
    new FilterBar(this.app, this.filterWrap, this.plugin.filterStore("projects"), () => this.render(),
      "Filter, e.g. project status is not Waiting");
    // The filter folds away until it's wanted (or in use).
    this.filterWrap.toggleClass("is-hidden", !(this.plugin.settings.viewQueries.projects ?? "").trim());
    this.renderToolbar();
    this.listEl = root.createDiv({ cls: "praxis-view-body" });
    handleLinks(this.app, this.listEl, () => "");
    this.registerEvent(this.plugin.index.on("changed", () => this.render()));
    // A trackpad pinch arrives as Ctrl + wheel, as in the timeline.
    let wheel = 0;
    this.listEl.addEventListener(
      "wheel",
      (e) => {
        if (!(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        e.stopPropagation();
        wheel += e.deltaY;
        if (Math.abs(wheel) < 40) return;
        const near = (e.target as HTMLElement).closest<HTMLElement>("[data-project]")?.dataset.project;
        this.setOverview(wheel > 0, near);
        wheel = 0;
      },
      { passive: false },
    );
    this.render();
  }

  /** Places a dropped card, and gives it the section's status (or group) if that changed. */
  private async dropProject(p: Project, target: string | null, before: boolean, placement: Placement): Promise<void> {
    await this.plugin.moveProject(p.path, target, before);
    if (placement.kind === "status" && p.status !== placement.id) await this.plugin.setProjectStatus(p, placement.name);
    if (placement.kind === "group" && groupKey(p.group) !== groupKey(placement.name ?? "")) await this.plugin.setProjectGroup(p, placement.name);
  }

  private renderToolbar(): void {
    const bar = this.toolbarEl;
    bar.empty();
    renderViewBar(bar, this.plugin, this.leaf, {
      current: "projects",
      left: (left) => {
        left.createDiv({ cls: "praxis-cal-title", text: "Projects" });
        const add = barButton(left, "plus", "New", "Create a new project", () => this.plugin.newProject());
        add.addClass("mod-cta", "praxis-projects-new");
      },
      extras: (right) => {
        const zoom = barButton(right, "layout-grid", null, this.overview ? "Show the tasks again" : "Overview: icons and names only", () => this.setOverview(!this.overview));
        zoom.addClass("praxis-overview-button");
        zoom.toggleClass("is-active", this.overview);
        renderSortButton(right, this.plugin, { order: true, grouping: !this.overview });
        barButton(right, "search", null, "Search tasks", () => this.plugin.searchTasks()).addClass("praxis-search-button");
        const filter = barButton(right, "filter", null, "Filter", () => this.filterWrap.toggleClass("is-hidden", !this.filterWrap.hasClass("is-hidden")));
        if ((this.plugin.settings.viewQueries.projects ?? "").trim()) filter.addClass("is-active");
        barButton(right, "settings", null, "Project statuses", () => this.plugin.editStatuses()).addClass("praxis-settings-button");
      },
    });
  }

  /** Zooms out to the overview, or back in to the cards (scrolled to `path`, if given). */
  private setOverview(on: boolean, path?: string): void {
    if (on === this.overview) return;
    this.plugin.settings.projectsOverview = on;
    void this.plugin.saveSettings();
    this.render();
    if (path) this.listEl.querySelector(`[data-project="${CSS.escape(path)}"]`)?.scrollIntoView({ block: "center" });
  }

  /** One project in the overview: click to zoom in to its card, Ctrl/Cmd-click to open its note. */
  private renderVignette(parent: HTMLElement, p: Project): void {
    const tile = parent.createEl("button", { cls: "praxis-project-vignette" });
    tile.dataset.project = p.path;
    const colour = projectColour(p);
    if (colour) setProjectColour(tile, colour);
    projectStamp(tile, p);
    tile.createSpan({ cls: "praxis-project-name", text: displayName(p) });
    tile.addEventListener("click", (e) => {
      if (e.ctrlKey || e.metaKey) void openProjectNote(this.app, this.leaf, p.path, true);
      else this.setOverview(false, p.path);
    });
    onMiddleClick(tile, () => void openProjectNote(this.app, this.leaf, p.path, true));
    tile.addEventListener("contextmenu", (e) => this.plugin.projectMenu(e, p));
  }

  private render(): void {
    this.renderToolbar();
    const el = this.listEl;
    el.empty();
    if (!this.plugin.index.ready) {
      el.createDiv({ cls: "praxis-empty", text: "Praxis is reading your tasks…" });
      return;
    }
    const host = this.plugin.host();
    const model = host.model;
    const source = this.plugin.settings.viewQueries.projects ?? "";
    const ctx = { today: host.today, model };
    const query = parseQuery(source, ctx);
    renderErrors(el, query);
    const filtering = query.filters.length > 0;

    const projects = [...model.projects.values()].sort(this.plugin.compareProjects);
    if (!projects.length) {
      el.createDiv({
        cls: "praxis-empty",
        text: "No projects yet. Tag a note with project, or click New project.",
      });
      return;
    }

    // Sections: one per status, or (grouping by project group) one per group with its finished
    // projects folded at the bottom.
    const byGroup = this.overview || this.plugin.settings.groupProjectsBy === "group";
    const rowsOf = (list: Project[]) => {
      const rows: Row[] = [];
      for (const p of list) {
        const open = (model.projectTasks.get(p.path) ?? []).filter((t) => !isClosed(t.status));
        const tasks = open.filter((t) => query.filters.every((f) => f.test(t)));
        if (filtering && !tasks.length) continue;
        rows.push({ project: p, tasks });
      }
      return rows;
    };
    const sections: Section[] = [];
    if (byGroup) {
      const finished = new Set(model.statuses.filter((st) => st.finished).map((st) => st.id));
      const groups: (string | null)[] = [...this.plugin.projectGroups(), null];
      for (const g of groups) {
        const inGroup = projects.filter((p) => (g === null ? !groupKey(p.group) : groupKey(p.group) === groupKey(g)));
        sections.push({
          key: `group:${groupKey(g ?? "")}`,
          title: g ?? NO_GROUP,
          placement: { kind: "group", name: g },
          rows: rowsOf(inGroup.filter((p) => !finished.has(p.status))),
          finished: rowsOf(inGroup.filter((p) => finished.has(p.status))),
          defaultOpen: true,
          group: g ?? undefined,
        });
      }
    } else {
      for (const def of model.statuses) {
        sections.push({
          key: def.id,
          title: def.name,
          placement: { kind: "status", id: def.id, name: def.name },
          rows: rowsOf(projects.filter((p) => p.status === def.id)),
          defaultOpen: !def.finished,
        });
      }
    }

    let shown = 0;
    for (const sec of sections) {
      const all = [...sec.rows, ...(sec.finished ?? [])];
      if (!all.length) continue;
      shown += all.length;
      const section = el.createEl("details", { cls: "praxis-project-group" });
      section.dataset.key = sec.key;
      section.open = this.groupOpen.get(sec.key) ?? sec.defaultOpen;
      section.addEventListener("toggle", () => this.groupOpen.set(sec.key, section.open));
      const summary = section.createEl("summary", { cls: "praxis-group-heading is-level-1" });
      summary.createSpan({ text: sec.title });
      summary.createSpan({ cls: "praxis-count", text: String(sec.rows.length || all.length) });
      if (sec.group !== undefined) this.groupHeading(section, summary, sec.group);
      const grid = section.createDiv({ cls: this.overview ? "praxis-project-overview" : "praxis-project-grid" });
      // Drop a card on the group (not on a card) to put it at the end of the group.
      section.addEventListener("dragover", (e) => {
        if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        // Between cards: the whole group is the target (its end).
        this.clearDrop(".is-card-target, .is-drop-before, .is-drop-after");
        section.addClass("is-drop-target");
      });
      section.addEventListener("dragleave", (e) => {
        if (!section.contains(e.relatedTarget as Node)) section.removeClass("is-drop-target", "is-card-target");
      });
      section.addEventListener("drop", (e) => {
        section.removeClass("is-drop-target");
        const path = e.dataTransfer?.getData(DRAG_TYPE);
        const p = path ? model.projects.get(path) : undefined;
        if (!p) return;
        e.preventDefault();
        const last = sec.rows.filter((r) => r.project.path !== p.path).at(-1)?.project.path ?? null;
        void this.dropProject(p, last, false, sec.placement);
      });
      sec.rows.forEach((row, i) =>
        this.renderProject(grid, row.project, row.tasks, filtering, sec.placement, { above: sec.rows[i - 1]?.project.path, below: sec.rows[i + 1]?.project.path }),
      );
      if (sec.finished?.length) {
        const key = `${sec.key}:finished`;
        const fold = section.createEl("details", { cls: "praxis-project-finished" });
        fold.open = this.groupOpen.get(key) ?? false;
        fold.addEventListener("toggle", () => this.groupOpen.set(key, fold.open));
        const s2 = fold.createEl("summary", { cls: "praxis-group-heading is-level-2" });
        s2.createSpan({ text: "Finished" });
        s2.createSpan({ cls: "praxis-count", text: String(sec.finished.length) });
        const g2 = fold.createDiv({ cls: this.overview ? "praxis-project-overview" : "praxis-project-grid" });
        for (const row of sec.finished) this.renderProject(g2, row.project, row.tasks, filtering, sec.placement);
      }
    }
    if (!shown) el.createDiv({ cls: "praxis-empty", text: "No projects match this filter." });
  }

  private clearDrop(selector = ".is-drop-target, .is-card-target, .is-drop-before, .is-drop-after, .is-group-before, .is-group-after"): void {
    this.contentEl
      .querySelectorAll(selector)
      .forEach((x) => x.removeClass("is-drop-target", "is-card-target", "is-drop-before", "is-drop-after", "is-group-before", "is-group-after"));
  }

  /** A group's heading: drag it to reorder the groups; right-click to rename. ("Other" stays last.) */
  private groupHeading(section: HTMLElement, summary: HTMLElement, group: string): void {
    summary.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const menu = new Menu();
      menu.addItem((i) =>
        i.setTitle("Rename group…").setIcon("pencil").onClick(() => {
          new NameModal(this.app, `Rename ${group}`, (name) => void this.plugin.renameGroup(group, name), group, "Rename").open();
        }),
      );
      menu.showAtMouseEvent(e);
    });
    if (Platform.isMobile) return;
    summary.draggable = true;
    summary.addClass("is-draggable");
    summary.setAttr("aria-label", "Drag to reorder the groups; right-click to rename");
    summary.addEventListener("dragstart", (e) => {
      e.dataTransfer?.setData(DRAG_GROUP, group);
      e.dataTransfer?.setData("text/plain", group);
      section.addClass("is-dragging");
    });
    summary.addEventListener("dragend", () => {
      section.removeClass("is-dragging");
      this.clearDrop();
    });
    const where = (e: DragEvent) => {
      const r = section.getBoundingClientRect();
      return e.clientY < r.top + Math.min(r.height / 2, 60);
    };
    section.addEventListener("dragover", (e) => {
      if (!e.dataTransfer?.types.includes(DRAG_GROUP)) return;
      e.preventDefault();
      this.clearDrop(".is-group-before, .is-group-after");
      section.addClass(where(e) ? "is-group-before" : "is-group-after");
    });
    section.addEventListener("drop", (e) => {
      const name = e.dataTransfer?.getData(DRAG_GROUP);
      if (!name) return;
      e.preventDefault();
      const before = section.hasClass("is-group-before");
      this.clearDrop();
      void this.plugin.moveGroup(name, group, before);
    });
  }

  private renderProject(parent: HTMLElement, p: Project, tasks: IndexedTask[], filtering: boolean, placement: Placement, order?: { above?: string; below?: string }): void {
    if (this.overview) return this.renderVignette(parent, p);
    const host = this.plugin.host();
    const card = parent.createDiv({ cls: "praxis-project-card" });
    card.dataset.project = p.path;
    if (!Platform.isMobile) {
      card.draggable = true;
      card.addEventListener("dragstart", (e) => {
        // Not from the name, buttons or tasks: a click there that moves a little is still a click.
        if ((e.target as HTMLElement).closest("a, input, button")) {
          e.preventDefault();
          return;
        }
        e.dataTransfer?.setData(DRAG_TYPE, p.path);
        e.dataTransfer?.setData("text/plain", displayName(p));
        card.addClass("is-dragging");
        this.contentEl.addClass("is-dragging-card");
      });
      // Dropped on a card: before or after it (by which half), taking that card's status.
      card.addEventListener("dragover", (e) => {
        if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        e.stopPropagation();
        const r = card.getBoundingClientRect();
        const before = e.clientX < r.left + r.width / 2;
        this.contentEl.querySelectorAll(".is-drop-before, .is-drop-after").forEach((x) => x.removeClass("is-drop-before", "is-drop-after"));
        card.addClass(before ? "is-drop-before" : "is-drop-after");
        // Over a card, only the line shows (and the group's name lights up); the outline is for the group itself.
        this.contentEl.querySelectorAll(".is-drop-target, .is-card-target").forEach((x) => x.removeClass("is-drop-target", "is-card-target"));
        card.closest(".praxis-project-group")?.addClass("is-card-target");
      });
      card.addEventListener("dragleave", (e) => {
        if (!card.contains(e.relatedTarget as Node)) card.removeClass("is-drop-before", "is-drop-after");
      });
      card.addEventListener("drop", (e) => {
        const path = e.dataTransfer?.getData(DRAG_TYPE);
        const dragged = path ? this.plugin.index.model.projects.get(path) : undefined;
        if (!dragged) return;
        e.preventDefault();
        e.stopPropagation();
        const before = card.hasClass("is-drop-before");
        this.clearDrop();
        if (dragged.path === p.path) return;
        void this.dropProject(dragged, p.path, before, placement);
      });
      card.addEventListener("dragend", () => {
        card.removeClass("is-dragging");
        this.contentEl.removeClass("is-dragging-card");
        this.clearDrop();
      });
    }
    const colour = projectColour(p);
    if (colour) setProjectColour(card, colour);
    card.addEventListener("contextmenu", (e) => {
      if ((e.target as HTMLElement).closest(".praxis-task, a")) return;
      this.plugin.projectMenu(e, p, order);
    });

    const head = card.createDiv({ cls: "praxis-project-head" });
    const toggle = head.createSpan({ cls: "praxis-project-toggle clickable-icon" });
    const isOpen = this.expanded.has(p.path);
    setIcon(toggle, isOpen ? "chevron-down" : "chevron-right");
    toggle.setAttr("aria-label", isOpen ? "Hide tasks" : "Show tasks");
    toggle.addEventListener("click", () => {
      if (this.expanded.has(p.path)) this.expanded.delete(p.path);
      else this.expanded.add(p.path);
      this.render();
    });
    // The stamp (icon, or initials): click to choose its style, icon and colour.
    stampButton(head, p, "Customise", () => this.plugin.pickStamp(p));
    // The name has the head row to itself and may wrap; the facts sit under it.
    const titleCol = head.createDiv({ cls: "praxis-project-titles" });
    const name = titleCol.createEl("a", { cls: "praxis-project-name", text: displayName(p), href: "#" });
    name.draggable = false;
    name.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void openProjectNote(this.app, this.leaf, p.path, e.ctrlKey || e.metaKey);
    });
    onMiddleClick(name, () => void openProjectNote(this.app, this.leaf, p.path, true));
    // Ctrl/Cmd + hover: Obsidian's note preview (Page preview core plugin).
    name.addEventListener("mouseover", (e) =>
      this.app.workspace.trigger("hover-link", { event: e, source: VIEW_PROJECTS, hoverParent: this, targetEl: name, linktext: p.path }),
    );
    // The status: click for a menu of your statuses.
    const status = head.createEl("button", { cls: "praxis-project-status", text: statusName(host.model.statuses, p.status), attr: { "aria-label": "Change status" } });
    status.addEventListener("click", (e) => {
      e.preventDefault();
      const menu = new Menu();
      for (const st of host.model.statuses) {
        menu.addItem((i) => {
          i.setTitle(st.name).onClick(() => void this.plugin.setProjectStatus(p, st.name));
          if (st.id === p.status) i.setChecked?.(true);
        });
      }
      menu.showAtMouseEvent(e);
    });
    const colourHint = p.colour && !colour ? p.colour : undefined;
    if (colourHint) {
      const warn = head.createSpan({ cls: "praxis-warning" });
      setIcon(warn, "palette");
      warn.setAttr("aria-label", `Unknown colour "${colourHint}"`);
    }
    if (p.duplicateShort) {
      const warn = head.createSpan({ cls: "praxis-warning" });
      setIcon(warn, "alert-triangle");
      warn.setAttr("aria-label", `+${p.short} is used by another project too`);
    }

    const facts = titleCol.createDiv({ cls: "praxis-project-facts" });
    if (p.short) facts.createSpan({ cls: "praxis-project-short", text: p.shorts.map((s) => `+${s}`).join(" · ") });
    facts.createSpan({ text: `${tasks.length} ${filtering ? "matching" : "open"}` });
    if (p.deadline) {
      const d = facts.createSpan({ cls: "praxis-project-deadline", text: `Deadline ${humanDate(p.deadline, Number(host.today.slice(0, 4)))}` });
      if (p.deadline < host.today) d.addClass("is-overdue");
    }
    if (p.description) card.createDiv({ cls: "praxis-project-description", text: p.description });

    // Progress: done out of all its tasks (cancelled ones aside).
    const { done, total } = projectProgress(host.model.projectTasks.get(p.path) ?? []);
    if (total) {
      const prog = card.createDiv({ cls: "praxis-progress" });
      const bar = prog.createDiv({ cls: "praxis-progress-bar" });
      // One mark per task (0.8.16); too many to tell apart become a smooth bar.
      const marks = progressMarks(done, total);
      if (marks) {
        bar.addClass("is-marks");
        bar.toggleClass("is-many", marks.length > 20);
        for (const on of marks) bar.createSpan({ cls: on ? "is-on" : "" });
      } else bar.createDiv({ cls: "praxis-progress-fill" }).style.width = `${Math.round((done / total) * 100)}%`;
      facts.createSpan({ cls: "praxis-progress-text", text: `${done} of ${total} done` });
    }

    // The next tasks on a bright panel, framed by the card's colour (0.8.16).
    const panel = card.createDiv({ cls: "praxis-project-panel" });
    if (!tasks.length) {
      panel.createDiv({ cls: "praxis-empty is-small", text: "No open tasks" });
      return;
    }
    const list = panel.createEl("ul", { cls: "praxis-task-list" });
    // Tasks arrive in next-step order: earliest date first, then the plan's order.
    const limit = isOpen ? tasks.length : Math.max(1, this.plugin.settings.cardTasks);
    for (const t of tasks.slice(0, limit)) {
      // A task in the project's own note doesn't need a link back to it.
      const hidden = t.path === p.path ? new Set(["backlink"]) : undefined;
      renderTask(host, list, t, this, { omitProject: p.path, plainProjects: true, hidden });
    }
    if (tasks.length > limit) {
      const more = panel.createEl("a", { cls: "praxis-project-more", href: "#", text: `${tasks.length - limit} more` });
      more.addEventListener("click", (e) => {
        e.preventDefault();
        this.expanded.add(p.path);
        this.render();
      });
    }
  }
}
