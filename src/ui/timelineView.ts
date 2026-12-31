import { setProjectColour } from "./ink";
import { chip, statusTone } from "./controls";
import { ItemView, Menu, Platform, Scope, setIcon, ViewStateResult, WorkspaceLeaf } from "obsidian";
import { shortTitleFor, titleFor } from "../calendar/layout";
import { displayName } from "../model/build";
import { IndexedTask, Project } from "../model/types";
import { parseQuery } from "../query/query";
import type { PageKind } from "./pageIcons";
import { addDays, daysBetween, humanDate, humanRange, startOfWeek, todayISO, showTime } from "../task/datetime";
import { isClosed, Schedule, TaskPatch } from "../task/types";
import { statusName } from "../model/statuses";
import { groupKey, NO_GROUP } from "../model/projectGroups";
import { addViewOptions, barButton, renderSortButton, renderViewBar } from "./viewBar";
import {
  Bar,
  dayIndexAt,
  estimateLabelWidth,
  labelRoom,
  looseRow,
  moveBar,
  newSpan,
  projectRow,
  resizeBarEnd,
  resizeBarStart,
  GROW_DAYS,
  MAX_DAYS,
  rangeBetween,
  DAY_WIDTH,
  nextZoom,
  scaleForWidth,
  ZOOM_LEVELS,
  timelineHeader,
  timelineRange,
  TimelineRange,
  TimelineRow,
  TimelineScale,
} from "../timeline/model";
import { FilterPopover } from "./filterPopover";
import { projectMark, projectStamp } from "./iconPicker";
import { showTaskMenu } from "./taskMenu";
import { onMiddleClick, openAt, openProjectNote, projectColour, renderErrors } from "./render";
import type PraxisPlugin from "../main";

/** How long "View on timeline" highlights a task: two rounds of 1.6 s, as in styles.css. */
const FLASH_MS = 3200;

export const VIEW_TIMELINE = "praxis-timeline";

const LANE = 30;
const ROW_PAD = 10;
/** Height of a bar, as in styles.css. */
const BAR = 24;
const DRAG_THRESHOLD = 4;

type DragKind = "move" | "start" | "end" | "create" | "place";

interface DragState {
  kind: DragKind;
  row: TimelineRow;
  track: HTMLElement;
  bar?: Bar;
  task?: IndexedTask;
  el?: HTMLElement;
  x0: number;
  y0: number;
  /** Day index under the pointer when the drag began. */
  startIndex: number;
  started: boolean;
  /** Day index under the pointer now. */
  index: number;
  /** Over its own row's track (for placing undated tasks). */
  over: boolean;
  preview?: HTMLElement;
  tip?: HTMLElement;
}

/** A project row being dragged by its label to a new place in the list. */
interface RowDrag {
  project: Project;
  el: HTMLElement;
  x0: number;
  y0: number;
  started: boolean;
  target?: { project: Project; before: boolean };
  tip?: HTMLElement;
}

/** A project group's heading being dragged to a new place. */
interface GroupDrag {
  name: string;
  el: HTMLElement;
  x0: number;
  y0: number;
  started: boolean;
  /** Before this group, or at the end (null). */
  target?: string | null;
  tip?: HTMLElement;
}

/** How close to an edge (px) the pointer must be for the timeline to scroll by itself while dragging. */
const EDGE = 56;

/** Projects as rows across days, weeks or months, with their tasks as bars. */
export class TimelineView extends ItemView {
  /** View options in Obsidian's ⋮ menu for the tab (0.7.10), as in the toolbar. */
  onPaneMenu(menu: Menu, source: string): void {
    super.onPaneMenu(menu, source);
    addViewOptions(menu, this.plugin, this.leaf);
    this.plugin.addCleanupItem(menu);
  }

  /** The dates currently drawn; they grow as you scroll towards either end. */
  private start = "";
  private end = "";
  /** After the next render, scroll so this date sits a little in from the left. */
  private focusDate: string | null;
  /** Where the focus date goes: a little in from the left (Today), or the middle (scale changes). */
  private focusAlign: "left" | "centre" | "edge" = "left";
  private navTitleEl?: HTMLElement;
  private growing = false;
  /** Parent tasks folded away (by id), and whether the project picker is open. */
  private collapsed = new Set<string>();
  private pickerOpen = false;
  /** Projects shown for "View on timeline" even though the Show choices hide them (until closed). */
  private forceShow = new Set<string>();
  /** The same for the row of tasks with no project. */
  private forceLoose = false;
  /** Bars to highlight after the next drawing. */
  private flashKeys: string[] = [];
  /** When the highlight is over: a tab just opened is drawn more than once, which would end it early. */
  private flashEnd = 0;
  private toolbarEl!: HTMLElement;
  private filter!: FilterPopover;
  private zoomEl!: HTMLElement;
  private bodyEl!: HTMLElement;
  private range!: TimelineRange;
  private drag: DragState | null = null;
  private rowDrag: RowDrag | null = null;
  private groupDrag: GroupDrag | null = null;
  /** The latest pointer position during a drag, replayed while the view scrolls by itself. */
  private lastPointer: PointerEvent | null = null;
  private autoScrollFrame = 0;
  private suppressClick = false;
  /** Scroll position kept across refreshes. */
  private scrollLeft = 0;
  private scrollTop = 0;
  /** Projects whose undated tasks are showing. */
  private trays = new Set<string>();
  private resizeObserver?: ResizeObserver;
  private lastWidth = 0;
  /** In a background tab (no size), so scroll positions read now are meaningless. */
  private hidden = false;
  private pendingRender = false;

  constructor(
    leaf: WorkspaceLeaf,
    private plugin: PraxisPlugin,
  ) {
    super(leaf);
    // Back where you were when switching from another view; otherwise today.
    const edge = plugin.memory.timelineEdge;
    this.focusDate = edge ?? todayISO();
    if (edge) this.focusAlign = "edge";
  }

  /** Obsidian keeps a back/forward history for views that say they can be navigated. */
  navigation = true;

  getState(): Record<string, unknown> {
    const edge = this.focusDate && this.focusAlign !== "centre" ? this.focusDate : this.range && this.bodyEl?.clientWidth > 0 ? this.visibleStart() : this.focusDate;
    return edge ? { edge, at: Date.now() } : {};
  }

  /** Back or forward to a timeline: return to the dates it showed (only recent ones; a layout restored days later opens on today). */
  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const s = (state ?? {}) as { edge?: string; at?: number };
    if (typeof s.at === "number" && Date.now() - s.at < 6 * 3600_000 && s.edge && /^\d{4}-\d{2}-\d{2}$/.test(s.edge)) {
      if (this.range && this.bodyEl?.clientWidth > 0 && this.visibleStart() === s.edge) {
        // Already there.
      } else {
        if (this.range) this.go(s.edge, true, "edge");
        else {
          this.focusDate = s.edge;
          this.focusAlign = "edge";
        }
      }
    }
    await super.setState(state, result);
  }

  getViewType(): string {
    return VIEW_TIMELINE;
  }
  getDisplayText(): string {
    return "Praxis timeline";
  }
  getIcon(): string {
    return "gantt-chart";
  }

  private get scale(): TimelineScale {
    return scaleForWidth(this.dayWidth);
  }

  private get canDrag(): boolean {
    return !Platform.isMobile;
  }

  private get labelWidth(): number {
    return Platform.isPhone ? 96 : 220;
  }

  async onOpen(): Promise<void> {
    const root = this.contentEl;
    root.empty();
    root.addClass("praxis-view", "praxis-timeline");
    this.toolbarEl = root.createDiv({ cls: "praxis-toolbar praxis-tl-toolbar" });
    this.filter = new FilterPopover(this.app, root, this.plugin.filterStore("timeline"), () => this.render(), "Filter, e.g. project status is not Waiting", () => this.renderToolbar());
    this.bodyEl = root.createDiv({ cls: "praxis-tl-body" });
    this.bodyEl.addEventListener("scroll", () => {
      // A hidden tab (or one just shown again) has lost its scroll position; keep the remembered one.
      if (this.hidden || this.bodyEl.clientWidth === 0) return;
      this.scrollLeft = this.bodyEl.scrollLeft;
      this.scrollTop = this.bodyEl.scrollTop;
      this.updateTitle();
      this.growIfNearEdge();
    });
    this.registerEvent(this.plugin.index.on("changed", () => this.render()));

    // Zoom: buttons in the lower left, Ctrl/Cmd + mouse wheel (or a trackpad pinch), Ctrl/Cmd + and −.
    const zoom = (this.zoomEl = root.createDiv({ cls: "praxis-tl-zoom" }));
    barButton(zoom, "minus", null, "Zoom out (Ctrl/Cmd −)", () => this.zoom(-1));
    barButton(zoom, "plus", null, "Zoom in (Ctrl/Cmd +)", () => this.zoom(1));
    let wheel = 0;
    this.bodyEl.addEventListener(
      "wheel",
      (e) => {
        if (!(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        wheel += e.deltaY;
        if (Math.abs(wheel) < 40) return;
        this.zoom(wheel < 0 ? 1 : -1, e.clientX);
        wheel = 0;
      },
      { passive: false },
    );
    if (Scope) {
      // While the timeline is the tab in use, Ctrl/Cmd + and − zoom it rather than the whole app.
      this.scope = new Scope(this.app.scope);
      for (const key of ["=", "+"]) this.scope.register(["Mod"], key, () => (this.zoom(1), false));
      this.scope.register(["Mod", "Shift"], "=", () => (this.zoom(1), false));
      this.scope.register(["Mod"], "-", () => (this.zoom(-1), false));
    }

    this.registerDomEvent(window, "pointermove", (e) => {
      this.onPointerMove(e);
      this.onRowMove(e);
      this.onGroupMove(e);
      if (this.drag?.started || this.rowDrag?.started || this.groupDrag?.started) {
        this.lastPointer = e;
        this.startAutoScroll();
      }
    });
    this.registerDomEvent(window, "pointerup", (e) => {
      this.stopAutoScroll();
      this.onPointerUp(e);
      this.onRowUp();
      this.onGroupUp();
    });
    this.registerDomEvent(window, "keydown", (e) => {
      if (e.key !== "Escape") return;
      if (this.drag) this.cancelDrag();
      if (this.rowDrag) this.endRowDrag();
      if (this.groupDrag) this.endGroupDrag();
    });
    this.resizeObserver = new ResizeObserver(() => {
      const w = this.bodyEl.clientWidth;
      // In another tab the view has no size: draw nothing, and keep the place for when it's back.
      if (w === 0) {
        this.hidden = true;
        return;
      }
      if (this.hidden) {
        this.hidden = false;
        if (Math.abs(w - this.lastWidth) <= 8 && !this.pendingRender) {
          this.growing = true;
          this.bodyEl.scrollLeft = this.scrollLeft;
          this.bodyEl.scrollTop = this.scrollTop;
          window.setTimeout(() => (this.growing = false), 0);
          return;
        }
      }
      // A change made while the tab was hidden is drawn now, even if the width is the same.
      if (Math.abs(w - this.lastWidth) > 8 || this.pendingRender) {
        this.lastWidth = w;
        this.render();
      }
    });
    this.resizeObserver.observe(this.bodyEl);
    this.render();
  }

  async onClose(): Promise<void> {
    this.filter?.destroy();
    this.resizeObserver?.disconnect();
    this.stopAutoScroll();
    this.rowDrag?.tip?.remove();
    // Remember where you were; if the tab never got its size, keep the date it was going to.
    if (this.focusDate && this.focusAlign !== "centre") this.plugin.memory.timelineEdge = this.focusDate;
    else if (this.range && this.bodyEl.clientWidth > 0) this.plugin.memory.timelineEdge = this.visibleStart();
  }

  private query(): string {
    return this.plugin.settings.viewQueries.timeline ?? "";
  }

  // ───────────────────────── toolbar ─────────────────────────

  private renderToolbar(): void {
    const bar = this.toolbarEl;
    bar.empty();
    const settings = this.plugin.settings;
    const statuses = this.plugin.index.model.statuses;
    const presets: [TimelineScale, string, number, PageKind][] = [
      ["day", "Days", DAY_WIDTH.day, "1"],
      ["week", "Weeks", DAY_WIDTH.week, "7"],
      ["month", "Months", DAY_WIDTH.month, "30"],
    ];
    renderViewBar(bar, this.plugin, this.leaf, {
      current: "timeline",
      left: (nav) => {
        // Phones scroll instead.
        if (!Platform.isPhone) barButton(nav, "chevron-left", null, "Earlier", () => this.page(-1));
        barButton(nav, null, "Today", "Go to today", () => this.go(todayISO()));
        if (!Platform.isPhone) barButton(nav, "chevron-right", null, "Later", () => this.page(1));
        this.navTitleEl = nav.createDiv({ cls: "praxis-cal-title" });
        // The title is written after the toolbar has been fitted, so it's fitted to a sample, as in the calendar.
        this.navTitleEl.dataset.fit = `21–27 September ${todayISO().slice(0, 4)}`;
      },
      scales: presets.map(([s, label, width, page]) => ({
        label,
        page,
        short: label.slice(0, 1),
        title: `${label} (zoom: Ctrl/Cmd + wheel)`,
        active: s === this.scale,
        onClick: () => this.setZoom(width),
      })),
      extras: (right) => {
        renderSortButton(right, this.plugin);
        const done = barButton(right, settings.timelineShowDone ? "eye" : "eye-off", null, "Show or hide completed tasks", () => {
          settings.timelineShowDone = !settings.timelineShowDone;
          void this.plugin.saveSettings();
          this.render();
        });
        if (settings.timelineShowDone) done.addClass("is-active");
        barButton(right, "search", null, "Search tasks", () => this.plugin.searchTasks()).addClass("praxis-search-button");
        const filter = barButton(right, "filter", null, "Filter: statuses, projects and tasks", () => this.filter.toggle());
        // Lit when a filter or a hidden project is leaving something out.
        this.filter.drawButton(filter, !!this.query().trim() || (!settings.timelineLoose && this.hasLoose()) || settings.timelineHidden.some((path) => this.plugin.index.model.projects.has(path)));
      },
    });

    // The rest is in the filter box.
    const extra = this.filter.extra;
    const pickerTop = extra.querySelector(".praxis-tl-picker")?.scrollTop ?? 0;
    extra.empty();
    if (!this.filter.isOpen) return this.updateTitle();

    // Which project statuses to show, in your order.
    const row = extra.createDiv({ cls: "praxis-tl-statuses" });
    row.createSpan({ cls: "praxis-tl-statuses-label", text: "Show" });
    for (const st of statuses) {
      const on = settings.timelineStatuses.includes(st.id);
      const b = row.createEl("button", { cls: `praxis-tl-status${on ? " is-active" : ""}`, text: st.name });
      b.setAttr("aria-pressed", String(on));
      chip(b, statusTone(st.id, st.finished));
      b.addEventListener("click", () => {
        settings.timelineStatuses = on ? settings.timelineStatuses.filter((x) => x !== st.id) : [...settings.timelineStatuses, st.id];
        void this.plugin.saveSettings();
        this.render();
      });
    }

    // The row of tasks with no project.
    const loose = row.createEl("button", { cls: `praxis-tl-status${settings.timelineLoose ? " is-active" : ""}`, text: "No project" });
    loose.setAttr("aria-pressed", String(settings.timelineLoose));
    loose.setAttr("aria-label", "Show tasks with no project at the top");
    chip(loose, "grey");
    loose.addEventListener("click", () => {
      settings.timelineLoose = !settings.timelineLoose;
      this.forceLoose = false;
      void this.plugin.saveSettings();
      this.render();
    });

    // Individual projects can be ticked on and off too.
    const hidden = settings.timelineHidden.filter((path) => this.plugin.index.model.projects.has(path));
    const pick = row.createEl("button", {
      cls: `praxis-tl-status praxis-tl-pick${this.pickerOpen ? " is-open" : ""}${hidden.length ? " is-active" : ""}`,
      text: hidden.length ? `Projects · ${hidden.length} hidden` : "Projects",
    });
    pick.setAttr("aria-expanded", String(this.pickerOpen));
    // Opens a list rather than switching something on: a chip with a chevron, no dot or tick.
    pick.addClass("praxis-chip-toggle", "is-opener");
    setIcon(pick.createSpan({ cls: "praxis-chip-chevron" }), this.pickerOpen ? "chevron-up" : "chevron-down");
    pick.addEventListener("click", () => {
      this.pickerOpen = !this.pickerOpen;
      this.renderToolbar();
    });
    if (this.pickerOpen) {
      const panel = extra.createDiv({ cls: "praxis-tl-picker" });
      for (const p of this.sortedProjects([...this.plugin.index.model.projects.values()])) {
        const item = panel.createEl("label", { cls: "praxis-tl-pick-item" });
        const colour = projectColour(p);
        if (colour) setProjectColour(item, colour);
        const box = item.createEl("input", { type: "checkbox" });
        box.checked = !settings.timelineHidden.includes(p.path);
        projectMark(item, p);
        item.createSpan({ text: displayName(p) });
        if (!settings.timelineStatuses.includes(p.status)) item.createSpan({ cls: "praxis-tl-pick-note", text: `(${statusName(statuses, p.status)}, hidden above)` });
        box.addEventListener("change", () => {
          settings.timelineHidden = box.checked ? settings.timelineHidden.filter((x) => x !== p.path) : [...settings.timelineHidden, p.path];
          void this.plugin.saveSettings();
          this.render();
        });
      }
      const all = panel.createEl("button", { cls: "praxis-tl-show-all", text: "Show all" });
      all.addEventListener("click", () => {
        settings.timelineHidden = [];
        void this.plugin.saveSettings();
        this.render();
      });
      panel.scrollTop = pickerTop;
    }
    this.updateTitle();
  }

  /** Projects in status order (your list), then by name. */
  private sortedProjects(list: Project[]): Project[] {
    if (this.byGroup) {
      const groups = this.plugin.projectGroups().map(groupKey);
      const rank = (p: Project) => {
        const i = groups.indexOf(groupKey(p.group));
        return i < 0 ? Infinity : i;
      };
      return list.sort((a, b) => rank(a) - rank(b) || this.plugin.compareProjects(a, b));
    }
    const order = this.plugin.index.model.statuses.map((s) => s.id);
    return list.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || this.plugin.compareProjects(a, b));
  }

  /** Whether any open task has no project. */
  private hasLoose(): boolean {
    return this.plugin.index.model.tasks.some((t) => !t.projectPaths.length && !isClosed(t.status));
  }

  private get byGroup(): boolean {
    return this.plugin.settings.groupProjectsBy === "group";
  }

  /** The heading a project's row sits under: its status, or its project group. */
  private sectionOf(p: Project): { key: string; name: string; group?: string | null } {
    if (!this.byGroup) return { key: p.status, name: statusName(this.plugin.index.model.statuses, p.status) };
    const k = groupKey(p.group);
    if (!k) return { key: "", name: NO_GROUP, group: null };
    return { key: k, name: this.plugin.projectGroups().find((g) => groupKey(g) === k) ?? p.group!, group: p.group! };
  }

  // ───────────────────────── zoom ─────────────────────────

  private get dayWidth(): number {
    return this.plugin.settings.timelineDayWidth || DAY_WIDTH[this.plugin.settings.timelineScale] || DAY_WIDTH.week;
  }

  /** Zooms to a width in pixels per day, keeping the date under `clientX` (or the left edge for the presets) where it is. */
  private setZoom(width: number, clientX?: number): void {
    if (!this.range) return;
    const old = this.dayWidth;
    const w = Math.max(ZOOM_LEVELS[0], Math.min(ZOOM_LEVELS[ZOOM_LEVELS.length - 1], width));
    if (Math.abs(w - old) < 0.01) return;
    const body = this.bodyEl.getBoundingClientRect();
    const x = clientX === undefined ? 0 : Math.max(0, clientX - body.left - this.labelWidth);
    const day = (this.bodyEl.scrollLeft + x) / old;
    this.plugin.settings.timelineDayWidth = w;
    this.plugin.settings.timelineScale = scaleForWidth(w);
    void this.plugin.saveSettings();
    this.scrollLeft = Math.max(0, day * w - x);
    this.render();
  }

  private zoom(dir: 1 | -1, clientX?: number): void {
    const body = this.bodyEl.getBoundingClientRect();
    // Buttons and keys zoom around the middle of the view.
    const x = clientX ?? body.left + this.labelWidth + (body.width - this.labelWidth) / 2;
    this.setZoom(nextZoom(this.dayWidth, dir), x);
  }

  // ───────────────────────── scrolling ─────────────────────────

  /** Starts afresh around a date (Today, a scale change), with that date a little in from the left. */
  /** The Go to today command. */
  goToday(): void {
    this.go(todayISO());
  }

  /** The Previous and Next commands: a page earlier or later, as the arrows do. */
  step(by: -1 | 1): void {
    this.page(by);
  }

  private go(date: string, keepRange = false, align: "left" | "centre" | "edge" = "left"): void {
    const inRange = this.start && date >= addDays(this.start, 7) && date <= addDays(this.end, -7);
    if (keepRange || !inRange) {
      const r = timelineRange(this.scale, date, this.dayWidth);
      if (align !== "left") {
        // Same length, with the date in the middle, so it can be centred without hitting an edge.
        this.start = addDays(date, -Math.floor(r.days / 2));
        this.end = addDays(this.start, r.days - 1);
      } else {
        this.start = r.start;
        this.end = r.end;
      }
    }
    this.focusDate = date;
    this.focusAlign = align;
    this.render();
  }

  /** ‹ and ›: scroll most of a screen's width; the dates grow as needed. */
  private page(dir: -1 | 1): void {
    const visible = Math.max(100, this.bodyEl.clientWidth - this.labelWidth);
    this.bodyEl.scrollBy({ left: dir * visible * 0.8, behavior: "smooth" });
  }

  /** The first date at the left edge of the view (the one mostly in view). */
  private visibleStart(): string {
    if (!this.range) return todayISO();
    return addDays(this.range.start, Math.round(this.bodyEl.scrollLeft / this.range.dayWidth));
  }

  private updateTitle(): void {
    if (!this.navTitleEl || !this.range) return;
    const w = this.range.dayWidth;
    const visible = Math.max(0, this.bodyEl.clientWidth - this.labelWidth);
    const from = addDays(this.range.start, Math.floor(this.bodyEl.scrollLeft / w));
    const to = addDays(this.range.start, Math.min(this.range.days - 1, Math.floor((this.bodyEl.scrollLeft + visible) / w)));
    const shown = { start: from, end: to, days: [] };
    this.navTitleEl.setText(Platform.isPhone ? shortTitleFor("agenda", shown, from, Number(todayISO().slice(0, 4))) : titleFor("agenda", shown, from));
  }

  /** Near either end, adds more dates there (and trims the far end if the range gets long). */
  private growIfNearEdge(): void {
    if (this.growing || this.drag || this.rowDrag || this.groupDrag || !this.range) return;
    const body = this.bodyEl;
    const w = this.range.dayWidth;
    const margin = Math.max(300, body.clientWidth * 0.5);
    const grow = GROW_DAYS[this.scale];
    const max = MAX_DAYS[this.scale];
    let shiftPx = 0;
    if (body.scrollLeft < margin) {
      this.start = addDays(this.start, -grow);
      shiftPx += grow * w;
      if (daysBetween(this.start, this.end) + 1 > max) this.end = addDays(this.start, max - 1);
    } else if (body.scrollLeft + body.clientWidth > body.scrollWidth - margin) {
      this.end = addDays(this.end, grow);
      if (daysBetween(this.start, this.end) + 1 > max) {
        const trim = daysBetween(this.start, this.end) + 1 - max;
        this.start = addDays(this.start, trim);
        shiftPx -= trim * w;
      }
    } else return;
    this.growing = true;
    this.scrollLeft = body.scrollLeft + shiftPx;
    // Wait a frame so a smooth scroll in progress isn't fighting the re-render.
    window.requestAnimationFrame(() => {
      this.render();
      this.growing = false;
    });
  }

  // ───────────────────────── rendering ─────────────────────────

  private render(): void {
    if (this.drag?.started) return;
    // Changes while in a background tab are drawn when the tab is shown again.
    if (this.range && this.hidden && !this.focusDate) {
      this.pendingRender = true;
      return;
    }
    this.pendingRender = false;
    const settings = this.plugin.settings;
    if (!this.start) {
      const r = timelineRange(this.scale, this.focusDate ?? todayISO(), this.dayWidth);
      this.start = r.start;
      this.end = r.end;
    }
    // Hold at least three screens' worth of dates (plus room to grow), so jumping to a date never
    // runs into an end, whatever the window's width.
    {
      const w0 = rangeBetween(this.scale, this.start, this.end, this.dayWidth).dayWidth;
      const visibleDays = Math.ceil(Math.max(0, this.bodyEl.clientWidth - this.labelWidth) / w0) + 1;
      const need = Math.min(MAX_DAYS[this.scale], visibleDays * 3 + GROW_DAYS[this.scale]);
      const have = daysBetween(this.start, this.end) + 1;
      if (have < need) {
        const left = Math.ceil((need - have) / 2);
        this.start = addDays(this.start, -left);
        this.end = addDays(this.end, need - have - left);
        this.scrollLeft += left * w0;
      } else if (have > MAX_DAYS[this.scale] && !this.focusDate) {
        // Zoomed in on a long range: keep the dates around the middle of the view.
        const max = MAX_DAYS[this.scale];
        const centre = Math.floor((this.scrollLeft + (visibleDays * w0) / 2) / w0);
        const cut = Math.max(0, Math.min(have - max, centre - Math.floor(max / 2)));
        this.start = addDays(this.start, cut);
        this.end = addDays(this.start, max - 1);
        this.scrollLeft -= cut * w0;
      }
    }
    this.range = rangeBetween(this.scale, this.start, this.end, this.dayWidth);
    this.renderToolbar();
    const body = this.bodyEl;
    body.empty();
    if (!this.plugin.index.ready) {
      body.createDiv({ cls: "praxis-empty", text: "Praxis is reading your tasks…" });
      return;
    }
    const host = this.plugin.host();
    const model = host.model;
    const ctx = { today: host.today, model };
    const query = parseQuery(this.query(), ctx);
    renderErrors(this.filter.problemsIn(body), query);
    const filtering = query.filters.length > 0;
    const filter = filtering ? (t: IndexedTask) => query.filters.every((f) => f.test(t)) : undefined;

    const range = this.range;
    const w = range.dayWidth;
    const lw = this.labelWidth;
    const trackWidth = range.days * w;
    const canvas = body.createDiv({ cls: `praxis-tl-canvas is-${this.scale}` });
    canvas.style.width = `${lw + trackWidth}px`;
    canvas.style.setProperty("--praxis-tl-label", `${lw}px`);
    canvas.style.setProperty("--praxis-tl-day", `${w}px`);
    canvas.style.setProperty("--praxis-tl-visible", `${Math.max(200, body.clientWidth)}px`);

    // Headings.
    const head = canvas.createDiv({ cls: "praxis-tl-head" });
    const corner = head.createDiv({ cls: "praxis-tl-corner" });
    corner.createSpan({ text: "Project" });
    // Phones keep the zoom buttons at thumb height, in the lower corner.
    if (!Platform.isPhone) corner.append(this.zoomEl);
    const scaleEl = head.createDiv({ cls: "praxis-tl-scale" });
    scaleEl.style.width = `${trackWidth}px`;
    const header = timelineHeader(this.scale, range, host.today);
    const tier = (cells: typeof header.top, cls: string) => {
      const row = scaleEl.createDiv({ cls: `praxis-tl-tier ${cls}` });
      for (const c of cells) {
        const cell = row.createDiv({ cls: "praxis-tl-cell" });
        cell.style.left = `${c.from * w}px`;
        cell.style.width = `${c.length * w}px`;
        cell.createSpan({ text: c.label });
        if (c.weekend) cell.addClass("is-weekend");
        if (c.today) cell.addClass("is-today");
        // Days open that day in the calendar, weeks that week, months that month.
        const date = addDays(range.start, c.from);
        const mode = cls === "is-bottom" ? (this.scale === "day" ? "day" : this.scale === "week" ? "week" : "month") : this.scale === "month" ? null : "month";
        if (mode) {
          cell.addClass("is-clickable");
          cell.setAttr("aria-label", `Open ${mode === "day" ? "this day" : mode === "week" ? "this week" : "this month"} in the calendar`);
          cell.addEventListener("click", () => void this.plugin.openCalendarAt(date, mode));
        }
      }
    };
    tier(header.top, "is-top");
    tier(header.bottom, "is-bottom");

    // Background: weekends, week or month lines, and today.
    const backdrop = canvas.createDiv({ cls: "praxis-tl-backdrop" });
    backdrop.style.width = `${trackWidth}px`;
    // Days and weekends are drawn at the scales with room for them; week and month starts at every scale.
    for (let i = 0; i < range.days; i++) {
      const d = addDays(range.start, i);
      const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
      const starts = d.endsWith("-01") ? " is-month-start" : d === startOfWeek(d) ? " is-week-start" : "";
      if (this.scale === "month" && !starts) continue;
      const line = backdrop.createDiv({ cls: `praxis-tl-line${starts}${wd === 0 || wd === 6 ? " is-weekend" : ""}${d === host.today ? " is-today" : ""}` });
      line.style.left = `${i * w}px`;
      line.style.width = `${w}px`;
    }
    const todayIndex = daysBetween(range.start, host.today);
    if (todayIndex >= 0 && todayIndex < range.days) {
      const t = backdrop.createDiv({ cls: "praxis-tl-today" });
      t.style.left = `${(todayIndex + 0.5) * w}px`;
    }

    // Rows, grouped by project status.
    const projects = [...model.projects.values()]
      .filter((p) => this.forceShow.has(p.path) || (settings.timelineStatuses.includes(p.status) && !settings.timelineHidden.includes(p.path)));
    this.sortedProjects(projects);
    const rowsEl = canvas.createDiv({ cls: "praxis-tl-rows" });
    let shown = 0;
    let group: string | null = null;
    const draggableGroups = this.byGroup && this.canDrag;
    const roomFor = (bar: { task: IndexedTask; kind: string }, width: number) => labelRoom(w, this.label(bar.task), width, bar.kind === "parent");
    const rowOptions = { showDone: settings.timelineShowDone, filter, labelRoom: roomFor, collapsed: this.collapsed };
    const loose = settings.timelineLoose || this.forceLoose ? looseRow(model, range, rowOptions) : null;
    if (loose) {
      this.renderRow(rowsEl, loose);
      shown++;
    }
    for (const p of projects) {
      const row = projectRow(model, p, range, rowOptions);
      if (filtering && !row.bars.length && !row.undated.length) continue;
      const sec = this.sectionOf(p);
      if (sec.key !== group) {
        group = sec.key;
        const g = rowsEl.createDiv({ cls: "praxis-tl-group" });
        g.createDiv({ cls: "praxis-tl-group-name", text: sec.name });
        if (this.byGroup) g.dataset.group = sec.group ?? "";
        if (draggableGroups && sec.group) {
          // Drag a group's heading up or down to reorder the groups ("Other" stays last).
          g.addClass("is-draggable");
          g.setAttr("aria-label", "Drag to reorder the groups");
          const name = sec.group;
          g.addEventListener("pointerdown", (ev) => {
            if (ev.button !== 0) return;
            ev.preventDefault();
            this.groupDrag = { name, el: g, x0: ev.clientX, y0: ev.clientY, started: false };
          });
        }
      }
      this.renderRow(rowsEl, row);
      shown++;
    }
    if (!shown) {
      const msg = !model.projects.size
        ? "No projects yet. Add project to a note's tags property to make it a project."
        : filtering
          ? "No projects have tasks matching this filter."
          : "Nothing to show. Choose statuses or projects with the filter button.";
      rowsEl.createDiv({ cls: "praxis-empty praxis-tl-message", text: msg });
    }

    // Under the last row the grid runs on, and so does the column of names.
    rowsEl.createDiv({ cls: "praxis-tl-rest" }).createDiv({ cls: "praxis-tl-rest-label" });

    // Scroll: keep the place on refresh; after Today or a scale change, put that date a little in from the left.
    const visible = Math.max(0, body.clientWidth - lw);
    const growing = this.growing;
    this.growing = true; // setting scrollLeft fires a scroll event; don't grow from it
    if (this.focusDate) {
      const x = (daysBetween(range.start, this.focusDate) + 0.5) * w;
      const start = daysBetween(range.start, this.focusDate) * w;
      body.scrollLeft = Math.max(0, this.focusAlign === "centre" ? x - visible / 2 : this.focusAlign === "edge" ? start : x - visible * 0.2);
      // A tab is drawn before Obsidian gives it a size, and then nothing can scroll. Keep the
      // date until the real size arrives (the resize redraws), so the place isn't lost.
      if (body.clientWidth > 0) this.focusDate = null;
    } else body.scrollLeft = this.scrollLeft;
    if (body.clientWidth > 0) this.scrollLeft = body.scrollLeft;
    body.scrollTop = this.scrollTop;
    if (this.flashEnd && Date.now() > this.flashEnd) this.flashKeys = [];
    if (this.flashKeys.length) {
      const found = this.flashKeys.flatMap((k) => Array.from(body.querySelectorAll<HTMLElement>(`.praxis-tl-bar[data-key="${CSS.escape(k)}"]`)));
      for (const el of found) el.addClass("is-flash");
      const first = found[0];
      // Brought into view once; after that you may have scrolled.
      if (first && !this.flashEnd) {
        const top = first.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
        const head = 60;
        if (top < body.scrollTop + head || top > body.scrollTop + body.clientHeight - 40) body.scrollTop = Math.max(0, top - body.clientHeight / 3);
        this.scrollTop = body.scrollTop;
      }
      if (body.clientWidth > 0 && !this.flashEnd) this.flashEnd = Date.now() + FLASH_MS;
    }
    this.updateTitle();
    window.setTimeout(() => (this.growing = growing && this.growing), 0);
  }



  /** A task's title as shown on a bar: recognised +markers lose their plus sign. */
  private label(task: IndexedTask): string {
    const model = this.plugin.index.model;
    return (task.title || "(untitled)")
      .replace(/(^|\s)\+(\p{L}[\p{L}\p{N}_-]*)/gu, (m, sp: string, name: string) => (model.byShort.has(name.toLowerCase()) ? `${sp}${name}` : m))
      .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, "$1");
  }

  /** A project's stamp and name on its row: opens the note, has the project's menu, and can be dragged to reorder. */
  private renderProjectName(rowEl: HTMLElement, label: HTMLElement, words: HTMLElement, p: Project): void {
    const stamp = projectStamp(label, p);
    stamp.addClass("is-small");
    label.prepend(stamp);
    const nameLine = words.createDiv({ cls: "praxis-tl-name-line" });
    const name = nameLine.createEl("a", { cls: "praxis-tl-name", text: displayName(p), href: "#" });
    name.setAttr("aria-label", `Open ${p.name}`);
    name.draggable = false;
    name.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void openProjectNote(this.app, this.leaf, p.path, e.ctrlKey || e.metaKey);
    });
    onMiddleClick(name, () => void openProjectNote(this.app, this.leaf, p.path, true));
    name.addEventListener("mouseover", (e) =>
      this.app.workspace.trigger("hover-link", { event: e, source: VIEW_TIMELINE, hoverParent: this, targetEl: name, linktext: p.path }),
    );
    label.addEventListener("contextmenu", (e) => {
      // The rows above and below, for Move up / Move down on phones and tablets.
      const rows = Array.from(this.bodyEl.querySelectorAll<HTMLElement>(".praxis-tl-row[data-path]"));
      const i = rows.indexOf(rowEl);
      this.plugin.projectMenu(e, p, { above: rows[i - 1]?.dataset.path, below: rows[i + 1]?.dataset.path });
    });
    // Drag the label (not its name or buttons) up or down to reorder the projects.
    if (this.canDrag) {
      label.addClass("is-draggable");
      label.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0 || (ev.target as HTMLElement).closest("a, button")) return;
        ev.preventDefault();
        this.rowDrag = { project: p, el: rowEl, x0: ev.clientX, y0: ev.clientY, started: false };
      });
    }
  }

  /** Adds a task on a row, with its project if it has one. */
  private addOnRow(row: TimelineRow, preset: Schedule): void {
    if (row.project) this.plugin.addToProject(row.project, preset);
    else this.plugin.quickAddAt(preset);
  }

  private renderRow(parent: HTMLElement, row: TimelineRow): void {
    const p = row.project;
    const w = this.range.dayWidth;
    const key = p?.path ?? "";
    const rowEl = parent.createDiv({ cls: "praxis-tl-row" });
    const colour = p && projectColour(p);
    if (colour) setProjectColour(rowEl, colour);

    // The project's label, kept in view while scrolling sideways.
    const label = rowEl.createDiv({ cls: "praxis-tl-label" });
    const words = label.createDiv({ cls: "praxis-tl-words" });
    if (p) {
      rowEl.dataset.path = p.path;
      this.renderProjectName(rowEl, label, words, p);
    } else {
      rowEl.addClass("is-loose");
      setIcon(label.createSpan({ cls: "praxis-tl-loose-icon" }), "inbox");
      label.prepend(label.lastElementChild!);
      words.createDiv({ cls: "praxis-tl-name-line" }).createSpan({ cls: "praxis-tl-name", text: "No project" });
    }
    const facts = words.createDiv({ cls: "praxis-tl-facts" });
    if (p?.short) facts.createSpan({ cls: "praxis-project-short", text: p.short });
    facts.createSpan({ text: `${row.open} open` });
    if (row.undated.length) {
      const open = this.trays.has(key);
      const t = facts.createEl("button", { cls: `praxis-tl-undated-toggle${open ? " is-active" : ""}`, text: `${row.undated.length} undated` });
      t.setAttr("aria-label", open ? "Hide tasks without a date" : "Show tasks without a date");
      t.addEventListener("click", () => {
        if (this.trays.has(key)) this.trays.delete(key);
        else this.trays.add(key);
        this.render();
      });
    }

    // The track: dates run left to right.
    const track = rowEl.createDiv({ cls: "praxis-tl-track" });
    track.style.width = `${this.range.days * w}px`;
    // At least this tall; the row stretches it to its label's height.
    track.style.minHeight = `${row.lanes * LANE + ROW_PAD * 2}px`;
    if (row.extent) {
      const band = track.createDiv({ cls: "praxis-tl-extent" });
      band.style.left = `${row.extent.from * w}px`;
      band.style.width = `${row.extent.length * w}px`;
      if (row.extent.clippedStart) band.addClass("is-clipped-start");
      if (row.extent.clippedEnd) band.addClass("is-clipped-end");
    }
    if (row.deadline !== undefined) {
      const d = track.createDiv({ cls: "praxis-tl-project-deadline" });
      d.style.left = `${(row.deadline + 1) * w}px`;
      d.setAttr("aria-label", `Project deadline ${humanDate(p!.deadline!)}`);
    }
    for (const bar of row.bars) this.renderBar(track, row, bar);
    this.renderStepLinks(track, row);

    track.addEventListener("pointerdown", (ev) => {
      if (ev.target !== track && !(ev.target as HTMLElement).hasClass("praxis-tl-extent")) return;
      if (!this.canDrag || ev.button !== 0) return;
      this.startDrag(ev, "create", row, track);
    });
    track.addEventListener("click", (ev) => {
      if (this.canDrag) return;
      if (ev.target !== track && !(ev.target as HTMLElement).hasClass("praxis-tl-extent")) return;
      const date = addDays(this.range.start, dayIndexAt(this.trackX(track, ev.clientX), this.range));
      this.addOnRow(row, newSpan(date, date));
    });

    if (this.trays.has(key) && row.undated.length) {
      const tray = parent.createDiv({ cls: "praxis-tl-tray" });
      if (colour) setProjectColour(tray, colour);
      const inner = tray.createDiv({ cls: "praxis-tl-tray-inner" });
      inner.createSpan({
        cls: "praxis-tl-tray-hint",
        text: this.canDrag ? "No date. Drag onto the row to schedule:" : "No date. Tap to schedule:",
      });
      for (const t of row.undated) {
        const chip = inner.createDiv({ cls: "praxis-tl-chip" });
        chip.createSpan({ text: this.label(t) });
        chip.setAttr("aria-label", "Drag to schedule, click to edit");
        chip.addEventListener("click", (ev) => {
          if (this.suppressClick) {
            this.suppressClick = false;
            return;
          }
          if (ev.ctrlKey || ev.metaKey) void openAt(this.app, t.path, t.lineNo, true);
          else this.plugin.editTask(t);
        });
        onMiddleClick(chip, () => void openAt(this.app, t.path, t.lineNo, true));
        if (this.canDrag) {
          chip.addEventListener("pointerdown", (ev) => {
            if (ev.button !== 0) return;
            this.startDrag(ev, "place", row, track, undefined, t, chip);
          });
        }
      }
    }
  }

  /**
   * Sequences (0.8.11): a thin line from each step's bar to the next step's, so the order shows.
   * Drawn under the bars; a line that runs backwards shows a step planned out of order. Steps on
   * the same day are joined down their left edges instead.
   */
  private renderStepLinks(track: HTMLElement, row: TimelineRow): void {
    const w = this.range.dayWidth;
    const byTask = new Map<string, Bar>();
    // A step's own bar if it has one; a step with only a deadline is joined to its diamond.
    for (const b of row.bars) {
      if (b.ghost || b.kind === "parent" || !b.task.step) continue;
      const had = byTask.get(b.task.id);
      if (!had || (had.kind === "deadline" && b.kind !== "deadline")) byTask.set(b.task.id, b);
    }
    // A deadline's diamond sits mid-day, about 16px across: lines meet its points.
    const startX = (bar: Bar) => (bar.kind === "deadline" ? bar.from * w + w / 2 - 8 : bar.from * w);
    const endX = (bar: Bar) => (bar.kind === "deadline" ? bar.from * w + w / 2 + 8 : (bar.from + bar.length) * w);
    const links: { a: Bar; b: Bar }[] = [];
    for (const b of byTask.values()) {
      const prev = b.task.step!.prevId && byTask.get(b.task.step!.prevId);
      if (prev) links.push({ a: prev, b });
    }
    if (!links.length) return;
    const NS = "http://www.w3.org/2000/svg";
    const svg = activeDocument.createElementNS(NS, "svg");
    svg.setAttribute("class", "praxis-tl-steplinks");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("width", String(this.range.days * w));
    svg.setAttribute("height", String(row.lanes * LANE + ROW_PAD * 2));
    const mid = (bar: Bar) => ROW_PAD + bar.lane * LANE + BAR / 2;
    for (const { a, b } of links) {
      // Same day: a bracket down the left edges, so the line doesn't loop back across the bars.
      if (a.event.date === b.event.date) {
        const xa = startX(a);
        const xb = startX(b);
        const out = Math.min(xa, xb) - 6;
        const path = activeDocument.createElementNS(NS, "path");
        path.setAttribute("d", `M${xa} ${mid(a)} H${out} V${mid(b)} H${xb}`);
        path.setAttribute("class", "is-same-day");
        if (b.task.step!.state === "waiting") path.setAttribute("stroke-dasharray", "3 3");
        svg.appendChild(path);
        continue;
      }
      const x1 = endX(a);
      const x2 = startX(b);
      const y1 = mid(a);
      const y2 = mid(b);
      const turn = Math.max(x1 + 4, x2 - 6);
      const path = activeDocument.createElementNS(NS, "path");
      path.setAttribute("d", x2 >= x1 ? `M${x1} ${y1} H${turn} V${y2} H${x2}` : `M${x1} ${y1} H${x1 + 6} V${(y1 + y2) / 2} H${x2 - 6} V${y2} H${x2}`);
      if (x2 < x1) path.setAttribute("class", "is-backwards");
      if (b.task.step!.state === "waiting") path.setAttribute("stroke-dasharray", "3 3");
      svg.appendChild(path);
    }
    track.appendChild(svg);
  }

  private renderBar(track: HTMLElement, row: TimelineRow, bar: Bar): void {
    const w = this.range.dayWidth;
    // A parent's subtasks sit in a faint box under its bar.
    if (bar.kind === "parent" && bar.spanLanes) {
      const box = track.createDiv({ cls: "praxis-tl-parent-box" });
      box.style.left = `${(bar.boxFrom ?? bar.from) * w}px`;
      box.style.width = `${(bar.boxLength ?? bar.length) * w}px`;
      box.style.top = `${ROW_PAD + bar.lane * LANE + BAR / 2}px`;
      box.style.height = `${bar.spanLanes * LANE + 12}px`;
      if (bar.clippedStart) box.addClass("is-clipped-start");
      if (bar.clippedEnd) box.addClass("is-clipped-end");
    }
    const el = track.createDiv({ cls: `praxis-tl-bar is-${bar.kind}` });
    if (bar.ghost) el.addClass("is-ghost");
    if (bar.task.step && !bar.closed && bar.task.step.state === "waiting") el.addClass("is-waiting-step");
    if (bar.closed) el.addClass("is-done");
    if (bar.clippedStart) el.addClass("is-clipped-start");
    if (bar.clippedEnd) el.addClass("is-clipped-end");
    const today = todayISO();
    if (!bar.closed && !bar.ghost && bar.event.endDate < today && bar.task.step?.state !== "waiting") el.addClass("is-overdue");
    const width = bar.kind === "deadline" ? w : bar.length * w;
    el.style.left = `${bar.from * w}px`;
    el.style.width = `${width}px`;
    el.style.top = `${ROW_PAD + bar.lane * LANE}px`;
    el.dataset.key = bar.key;

    const year = Number(today.slice(0, 4));
    const when =
      bar.kind === "deadline"
        ? `Due ${humanDate(bar.event.date, year)}`
        : bar.kind === "span" || bar.kind === "parent"
          ? bar.event.endDate > bar.event.date
            ? humanRange(bar.event.date, bar.event.endDate, year)
            : humanDate(bar.event.date, year)
          : bar.kind === "timed"
            ? `${humanDate(bar.event.date, year)} · ${showTime(bar.task.scheduled!.start!)}${bar.task.scheduled!.end ? `–${showTime(bar.task.scheduled!.end)}` : ""}`
            : humanDate(bar.event.date, year);
    const extra = bar.kind === "parent"
      ? ` · ${bar.children} subtask${bar.children === 1 ? "" : "s"}${bar.collapsed ? " (folded)" : ""}`
      : bar.task.step
        ? ` · step ${bar.task.step.index} of ${bar.task.step.count}${bar.task.step.state === "waiting" ? " (waiting)" : ""}`
        : "";
    el.setAttr("aria-label", `${this.label(bar.task)}\n${when}${extra}${bar.ghost ? " (repeats)" : ""}`);

    // 0.8.16: the strong part of a bar is the time it takes; where the title runs past it, a paler
    // part carries the rest, so the title never floats on the band.
    const run = el.createDiv({ cls: "praxis-tl-run" });
    if (bar.kind !== "deadline") el.createDiv({ cls: "praxis-tl-fill" });
    else el.createDiv({ cls: "praxis-tl-diamond" });
    // The title starts inside the bar. If it's longer than the bar it may run on for one column
    // of the scale (two days in Days), then fades; lanes were packed with this room, so titles
    // never run into the next bar.
    const text = el.createDiv({ cls: "praxis-tl-text" });
    const title = this.label(bar.task);
    const wanted = estimateLabelWidth(title, bar.kind === "parent" ? 18 : 0);
    const room = labelRoom(w, title, width, bar.kind === "parent");
    if (bar.ghost && wanted > width) el.addClass("is-label-hidden");
    else {
      const offset = bar.kind === "deadline" ? w / 2 + 9 : 6;
      text.style.width = `${Math.max(0, room - offset - 2)}px`;
      if (room > width) el.addClass("is-label-long");
      if (room > width && bar.kind !== "parent" && !bar.ghost) run.style.width = `${room}px`;
      if (wanted > room) text.addClass("is-cut");
    }
    if (bar.kind === "parent") {
      const fold = text.createSpan({ cls: "praxis-tl-fold clickable-icon" });
      setIcon(fold, bar.collapsed ? "chevron-right" : "chevron-down");
      fold.setAttr("aria-label", bar.collapsed ? "Show subtasks" : "Fold subtasks away");
      fold.addEventListener("pointerdown", (ev) => ev.stopPropagation());
      fold.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (this.collapsed.has(bar.task.id)) this.collapsed.delete(bar.task.id);
        else this.collapsed.add(bar.task.id);
        this.render();
      });
    }
    if (bar.kind !== "deadline") {
      const box = text.createEl("input", { type: "checkbox", cls: "task-list-item-checkbox praxis-tl-check" });
      box.checked = bar.closed;
      box.addEventListener("pointerdown", (ev) => ev.stopPropagation());
      box.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        void this.plugin.toggle(bar.task, bar.event.occurrence);
      });
    }
    if (bar.ghost) text.createSpan({ cls: "praxis-tl-repeat", text: "↻" });
    text.createSpan({ cls: "praxis-tl-title", text: this.label(bar.task) });
    if (bar.kind === "parent" && bar.collapsed) text.createSpan({ cls: "praxis-tl-count", text: String(bar.children) });

    el.addEventListener("click", (ev) => {
      if ((ev.target as HTMLElement).closest("input")) return;
      ev.stopPropagation();
      if (this.suppressClick) {
        this.suppressClick = false;
        return;
      }
      if (ev.ctrlKey || ev.metaKey) void openAt(this.app, bar.task.path, bar.task.lineNo, true);
      else this.plugin.editTask(bar.task, bar.event.occurrence);
    });
    onMiddleClick(el, () => void openAt(this.app, bar.task.path, bar.task.lineNo, true));
    el.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.barMenu(bar, ev);
    });
    // A parent drawn from its own dates drags like any bar (its subtasks stay put); one that only
    // spans its subtasks follows them and isn't dragged itself.
    if (!this.canDrag || (bar.kind === "parent" && !bar.ownDates)) return;
    el.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      this.startDrag(ev, "move", row, track, bar, undefined, el);
    });
    // Ends can be dragged on spans and one-day tasks (not timed blocks or deadlines).
    const resizable = bar.kind === "span" || bar.kind === "day" || (bar.kind === "parent" && !!bar.ownDates);
    if (resizable && !bar.clippedStart) {
      const h = el.createDiv({ cls: "praxis-tl-handle is-start" });
      h.addEventListener("pointerdown", (ev) => this.startDrag(ev, "start", row, track, bar, undefined, el));
    }
    if (resizable && !bar.clippedEnd) {
      const h = el.createDiv({ cls: "praxis-tl-handle is-end" });
      h.addEventListener("pointerdown", (ev) => this.startDrag(ev, "end", row, track, bar, undefined, el));
    }
  }

  /** Right-click (or long-press on a phone) on a bar. */
  private barMenu(bar: Bar, ev: MouseEvent): void {
    showTaskMenu(this.plugin, bar.task, ev, { from: "timeline", deadline: bar.kind === "deadline", occurrence: bar.event.occurrence });
  }

  /** "View on timeline": puts the task's date in the middle and highlights its bars. */
  focusTask(task: IndexedTask): void {
    const date = task.scheduled?.date ?? task.deadline?.date;
    if (!date) return;
    // Its project shows even if hidden by the Show choices, and folded parents open.
    for (const path of task.projectPaths) this.forceShow.add(path);
    if (!task.projectPaths.length) this.forceLoose = true;
    let up = task.parentId;
    while (up) {
      this.collapsed.delete(up);
      up = this.plugin.index.model.byId.get(up)?.parentId;
    }
    this.flashKeys = [task.id, `${task.id}:due`, `${task.id}:parent`];
    this.flashEnd = 0;
    this.go(date, false, "centre");
  }

  // ───────────────────────── dragging ─────────────────────────

  // ───────────────────────── reordering projects ─────────────────────────

  private onRowMove(ev: PointerEvent): void {
    const d = this.rowDrag;
    if (!d) return;
    if (!d.started) {
      if (Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < DRAG_THRESHOLD) return;
      d.started = true;
      this.contentEl.addClass("is-reordering");
      d.el.addClass("is-being-dragged");
    }
    ev.preventDefault();
    const rows = Array.from(this.bodyEl.querySelectorAll<HTMLElement>(".praxis-tl-row[data-path]"));
    if (!rows.length) return;
    // The row under the pointer, or the nearest one above or below the list.
    let target = rows[rows.length - 1];
    for (const r of rows) {
      if (ev.clientY < r.getBoundingClientRect().bottom) {
        target = r;
        break;
      }
    }
    const rect = target.getBoundingClientRect();
    const before = ev.clientY < rect.top + rect.height / 2;
    for (const r of rows) r.removeClass("is-drop-before", "is-drop-after");
    const model = this.plugin.index.model;
    const project = model.projects.get(target.dataset.path ?? "");
    if (!project) return;
    target.addClass(before ? "is-drop-before" : "is-drop-after");
    d.target = { project, before };
    if (!d.tip) d.tip = activeDocument.body.createDiv({ cls: "praxis-tl-tip" });
    const name = displayName(project);
    const moving = project.path === d.project.path ? "Stays here" : `${before ? "Above" : "Below"} ${name}`;
    const there = this.sectionOf(project);
    const change = there.key !== this.sectionOf(d.project).key ? (this.byGroup ? ` · moves to ${there.name}` : ` · becomes ${there.name}`) : "";
    d.tip.setText(moving + change);
    d.tip.style.left = `${ev.clientX + 12}px`;
    d.tip.style.top = `${ev.clientY + 16}px`;
  }

  private onRowUp(): void {
    const d = this.rowDrag;
    if (!d) return;
    this.endRowDrag();
    const t = d.target;
    if (!d.started || !t || t.project.path === d.project.path) return;
    void (async () => {
      await this.plugin.moveProject(d.project.path, t.project.path, t.before);
      const there = this.sectionOf(t.project);
      if (there.key === this.sectionOf(d.project).key) return;
      if (this.byGroup) await this.plugin.setProjectGroup(d.project, there.group ?? null);
      else await this.plugin.setProjectStatus(d.project, there.name);
    })();
  }

  private endRowDrag(): void {
    const d = this.rowDrag;
    this.rowDrag = null;
    this.stopAutoScroll();
    if (!d) return;
    d.tip?.remove();
    this.contentEl.removeClass("is-reordering");
    d.el.removeClass("is-being-dragged");
    this.bodyEl.querySelectorAll(".is-drop-before, .is-drop-after").forEach((x) => x.removeClass("is-drop-before", "is-drop-after"));
  }

  // ───────────────────────── reordering project groups ─────────────────────────

  private onGroupMove(ev: PointerEvent): void {
    const d = this.groupDrag;
    if (!d) return;
    if (!d.started) {
      if (Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < DRAG_THRESHOLD) return;
      d.started = true;
      this.contentEl.addClass("is-reordering");
      d.el.addClass("is-being-dragged");
    }
    ev.preventDefault();
    const heads = Array.from(this.bodyEl.querySelectorAll<HTMLElement>(".praxis-tl-group[data-group]"));
    if (!heads.length) return;
    // The group block under the pointer; its upper half means "before it", the lower half "before the next".
    let i = 0;
    for (let k = 0; k < heads.length; k++) if (heads[k].getBoundingClientRect().top <= ev.clientY) i = k;
    const top = heads[i].getBoundingClientRect().top;
    const bottom = i + 1 < heads.length ? heads[i + 1].getBoundingClientRect().top : (heads[i].parentElement?.getBoundingClientRect().bottom ?? top);
    const lower = ev.clientY > (top + bottom) / 2 && heads[i].dataset.group !== "";
    const at = lower ? heads[i + 1] : heads[i];
    // "Other" always stays last, so dropping before it means the end.
    const name = at?.dataset.group || null;
    const rowsEl = heads[0].parentElement;
    for (const h of heads) h.removeClass("is-drop-before");
    rowsEl?.removeClass("is-drop-end");
    const other = heads.find((h) => h.dataset.group === "");
    if (name) at.addClass("is-drop-before");
    else if (other) other.addClass("is-drop-before");
    else rowsEl?.addClass("is-drop-end");
    d.target = name;
    if (!d.tip) d.tip = activeDocument.body.createDiv({ cls: "praxis-tl-tip" });
    d.tip.setText(name ? (groupKey(name) === groupKey(d.name) ? "Stays here" : `Above ${name}`) : "At the end");
    d.tip.style.left = `${ev.clientX + 12}px`;
    d.tip.style.top = `${ev.clientY + 16}px`;
  }

  private onGroupUp(): void {
    const d = this.groupDrag;
    if (!d) return;
    this.endGroupDrag();
    if (!d.started || d.target === undefined) return;
    if (d.target !== null && groupKey(d.target) === groupKey(d.name)) return;
    void this.plugin.moveGroup(d.name, d.target, true);
  }

  private endGroupDrag(): void {
    const d = this.groupDrag;
    this.groupDrag = null;
    this.stopAutoScroll();
    if (!d) return;
    d.tip?.remove();
    this.contentEl.removeClass("is-reordering");
    d.el.removeClass("is-being-dragged");
    this.bodyEl.querySelectorAll(".is-drop-before, .is-drop-end").forEach((x) => x.removeClass("is-drop-before", "is-drop-end"));
  }

  // ───────────────────────── scrolling by itself while dragging ─────────────────────────

  /** How far to scroll this frame: faster the nearer the pointer is to (or the further past) the edge. */
  private edgeScroll(ev: PointerEvent): { dx: number; dy: number } {
    const r = this.bodyEl.getBoundingClientRect();
    // From a crawl as the pointer enters the edge zone to about a screen a second at the edge.
    const speed = (depth: number) => Math.round(2 + 14 * Math.min(1.3, depth / EDGE) ** 2);
    let dx = 0;
    let dy = 0;
    if (this.drag?.started) {
      // Bars move sideways; the project labels cover the left of the view.
      const left = r.left + this.labelWidth;
      if (ev.clientX < left + EDGE) dx = -speed(left + EDGE - ev.clientX);
      else if (ev.clientX > r.right - EDGE) dx = speed(ev.clientX - (r.right - EDGE));
    } else if (this.rowDrag?.started || this.groupDrag?.started) {
      const head = this.bodyEl.querySelector<HTMLElement>(".praxis-tl-head")?.offsetHeight ?? 0;
      const top = r.top + head;
      if (ev.clientY < top + EDGE) dy = -speed(top + EDGE - ev.clientY);
      else if (ev.clientY > r.bottom - EDGE) dy = speed(ev.clientY - (r.bottom - EDGE));
    }
    const body = this.bodyEl;
    // Nothing to do at the end of what's drawn.
    if ((dx < 0 && body.scrollLeft <= 0) || (dx > 0 && body.scrollLeft + body.clientWidth >= body.scrollWidth)) dx = 0;
    if ((dy < 0 && body.scrollTop <= 0) || (dy > 0 && body.scrollTop + body.clientHeight >= body.scrollHeight)) dy = 0;
    return { dx, dy };
  }

  private startAutoScroll(): void {
    if (this.autoScrollFrame || !this.lastPointer) return;
    const { dx, dy } = this.edgeScroll(this.lastPointer);
    if (!dx && !dy) return;
    this.autoScrollFrame = window.requestAnimationFrame(() => this.autoScrollStep());
  }

  private autoScrollStep(): void {
    this.autoScrollFrame = 0;
    const ev = this.lastPointer;
    if (!ev || !(this.drag?.started || this.rowDrag?.started || this.groupDrag?.started)) return;
    const { dx, dy } = this.edgeScroll(ev);
    if (!dx && !dy) return;
    this.bodyEl.scrollLeft += dx;
    this.bodyEl.scrollTop += dy;
    // The pointer hasn't moved but the dates under it have: update the drag as if it had.
    this.onPointerMove(ev);
    this.onRowMove(ev);
    this.onGroupMove(ev);
    this.autoScrollFrame = window.requestAnimationFrame(() => this.autoScrollStep());
  }

  private stopAutoScroll(): void {
    if (this.autoScrollFrame) window.cancelAnimationFrame(this.autoScrollFrame);
    this.autoScrollFrame = 0;
    this.lastPointer = null;
  }

  private trackX(track: HTMLElement, clientX: number): number {
    return clientX - track.getBoundingClientRect().left;
  }

  private indexAt(track: HTMLElement, clientX: number): number {
    return dayIndexAt(this.trackX(track, clientX), this.range);
  }

  private startDrag(ev: PointerEvent, kind: DragKind, row: TimelineRow, track: HTMLElement, bar?: Bar, task?: IndexedTask, el?: HTMLElement): void {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    this.suppressClick = false;
    const index = this.indexAt(track, ev.clientX);
    this.drag = { kind, row, track, bar, task, el, x0: ev.clientX, y0: ev.clientY, startIndex: index, index, started: false, over: false };
  }

  private onPointerMove(ev: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    if (!d.started) {
      if (Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < DRAG_THRESHOLD) return;
      d.started = true;
      this.contentEl.addClass("is-dragging");
      d.el?.addClass("is-being-dragged");
    }
    ev.preventDefault();
    const w = this.range.dayWidth;
    d.index = this.indexAt(d.track, ev.clientX);
    const shift = d.index - d.startIndex;
    const date = (i: number) => addDays(this.range.start, i);
    const year = Number(todayISO().slice(0, 4));

    switch (d.kind) {
      case "move": {
        const bar = d.bar!;
        d.el!.style.transform = `translateX(${shift * w}px)`;
        const from = addDays(bar.event.date, shift);
        const to = addDays(bar.event.endDate, shift);
        this.tip(d, ev, bar.kind === "deadline" ? `Due ${humanDate(from, year)}` : from === to ? humanDate(from, year) : humanRange(from, to, year));
        break;
      }
      case "end": {
        const bar = d.bar!;
        const s = resizeBarEnd(bar, date(d.index));
        const last = s.endDate ?? s.date;
        d.el!.style.width = `${(daysBetween(this.range.start, last) - bar.from + 1) * w}px`;
        this.tip(d, ev, s.endDate ? humanRange(s.date, s.endDate, year) : humanDate(s.date, year));
        break;
      }
      case "start": {
        const bar = d.bar!;
        const s = resizeBarStart(bar, date(d.index));
        const first = Math.max(0, daysBetween(this.range.start, s.date));
        const last = bar.from + bar.length - 1;
        d.el!.style.left = `${first * w}px`;
        d.el!.style.width = `${(last - first + 1) * w}px`;
        this.tip(d, ev, s.endDate ? humanRange(s.date, s.endDate, year) : humanDate(s.date, year));
        break;
      }
      case "create": {
        if (!d.preview) d.preview = d.track.createDiv({ cls: "praxis-tl-selection" });
        const a = Math.min(d.startIndex, d.index);
        const b = Math.max(d.startIndex, d.index);
        d.preview.style.left = `${a * w}px`;
        d.preview.style.width = `${(b - a + 1) * w}px`;
        this.tip(d, ev, a === b ? humanDate(date(a), year) : humanRange(date(a), date(b), year));
        break;
      }
      case "place": {
        const r = d.track.getBoundingClientRect();
        d.over = ev.clientY >= r.top && ev.clientY < r.bottom && ev.clientX >= r.left && ev.clientX < r.right;
        if (!d.preview) {
          d.preview = d.track.createDiv({ cls: "praxis-tl-bar is-day is-placing" });
          d.preview.createDiv({ cls: "praxis-tl-fill" });
          d.preview.createDiv({ cls: "praxis-tl-text" }).createSpan({ cls: "praxis-tl-title", text: this.label(d.task!) });
          d.preview.style.top = `${ROW_PAD}px`;
          d.preview.style.width = `${w}px`;
        }
        d.preview.toggleClass("is-hidden", !d.over);
        d.track.toggleClass("is-drop-target", d.over);
        d.preview.style.left = `${d.index * w}px`;
        this.tip(d, ev, d.over ? humanDate(date(d.index), year) : "Drop on the row above to schedule");
        break;
      }
    }
  }

  /** A small label by the pointer saying where the item would land. */
  private tip(d: DragState, ev: PointerEvent, text: string): void {
    if (!d.tip) d.tip = activeDocument.body.createDiv({ cls: "praxis-tl-tip" });
    d.tip.setText(text);
    d.tip.style.left = `${ev.clientX + 12}px`;
    d.tip.style.top = `${ev.clientY + 16}px`;
  }

  private endDragVisuals(d: DragState): void {
    this.contentEl.removeClass("is-dragging");
    d.tip?.remove();
    d.preview?.remove();
    d.track.removeClass("is-drop-target");
  }

  private cancelDrag(): void {
    const d = this.drag;
    this.drag = null;
    this.stopAutoScroll();
    if (d) this.endDragVisuals(d);
    this.render();
  }

  private onPointerUp(ev: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.endDragVisuals(d);
    const date = (i: number) => addDays(this.range.start, i);
    if (!d.started) {
      // A plain click on an empty part of a row adds a one-day task there.
      if (d.kind === "create") this.addOnRow(d.row, newSpan(date(d.startIndex), date(d.startIndex)));
      return;
    }
    this.suppressClick = true;
    // The click that follows a drag lands elsewhere when the pointer has moved off the item.
    window.setTimeout(() => (this.suppressClick = false), 0);
    const shift = d.index - d.startIndex;
    let patch: TaskPatch | undefined;
    let task: IndexedTask | undefined;
    const occurrence = d.bar?.event.occurrence;
    switch (d.kind) {
      case "move":
        if (shift) patch = moveBar(d.bar!, shift);
        task = d.bar!.task;
        break;
      case "end":
        patch = { scheduled: resizeBarEnd(d.bar!, date(d.index)) };
        task = d.bar!.task;
        break;
      case "start":
        patch = { scheduled: resizeBarStart(d.bar!, date(d.index)) };
        task = d.bar!.task;
        break;
      case "create":
        this.render();
        this.addOnRow(d.row, newSpan(date(d.startIndex), date(d.index)));
        return;
      case "place":
        if (d.over) {
          patch = { scheduled: { date: date(d.index), linked: this.plugin.settings.linkDates || undefined } };
          task = d.task;
        }
        break;
    }
    if (patch && task) void this.plugin.reschedule(task, patch, d.kind === "place" ? undefined : occurrence).then(() => this.render());
    else this.render();
  }
}

export type { Project };
