import { displayName } from "../model/build";
import { setProjectColour } from "./ink";
import { chip } from "./controls";
import { ItemView, Menu, Platform, setIcon, ViewStateResult, WorkspaceLeaf } from "obsidian";
import {
  allDayToTimed,
  moveAllDay,
  moveDeadline,
  moveTimed,
  newSpan,
  newTimed,
  resizeSpan,
  resizeSpanStart,
  resizeTimed,
  snap,
  timedToAllDay,
} from "../calendar/drag";
import { buildEvents, CalEvent } from "../calendar/events";
import { AnyItem, feedEventsOn, FeedEvent, feedTime, feedWhen, isFeedEvent } from "../calendar/items";
import { colourValue } from "./colours";
import { FeedEventModal } from "./calendarModals";
import { CalendarMode, eventsByDay, firstShownDay, weekIndex, layoutDay, monthInView, monthWindow, packLanes, phoneMonthChips, rangeFor, stepAnchor, switchAnchor, shortTitleFor, titleFor, topWeekFor, edgeScrollStep } from "../calendar/layout";
import { IndexedTask } from "../model/types";
import { isHeldUp } from "../model/sequence";
import { parseQuery, Query } from "../query/query";
import { agendaMarkdown, dayMarkdown } from "../export/copyText";
import type { PageKind } from "./pageIcons";
import { agendaBand, agendaColumns, agendaDay, agendaEventsOn, deadlinesSoon, heldUpTasks, miniMonthDays, overdueTasks } from "../calendar/agenda";
import { addDays, daysBetween, humanDate, showHour, showTime, startOfMonth, timeToMinutes, todayISO, weekOrder, weekday } from "../task/datetime";
import { showTaskMenu } from "./taskMenu";
import { addViewOptions, barButton, floatingAdd, renderViewBar } from "./viewBar";
import { slideIn, swipeSideways } from "./swipe";
import { Schedule, TaskPatch } from "../task/types";
import { FilterPopover } from "./filterPopover";
import { groupBox, handleLinks, onMiddleClick, openAt, projectColour, renderErrors, renderTask } from "./render";
import type PraxisPlugin from "../main";

/** Chips a day in the phone month before "+N" (0.8.1). */
const PHONE_LANES = 4;
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The phone month's day panel (0.8.2): how much of it shows when pulled down, and the weekday row. */
const SHEET_PEEK = 60;
/** Room kept for Obsidian's bottom bar when it can't be measured (0.8.3). */
const PHONE_BAR_MIN = 64;
const PHONE_HEAD = 24;

export const VIEW_CALENDAR = "praxis-calendar";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LANE_HEIGHT = 26;
/** Month view (0.8.16): the pitch of bars and items in a day, and the gap between the weeks' bands. */
const MONTH_LANE = 22;
/** Blocks in Day and Week below this height hold a single line. */
const ONE_LINE = 42;
/** …and below this, no padding above or below it either. */
const TINY = 26;
const WEEK_GAP = 6;
/** 0.8.8: the all-day strip shows this many rows; past that, the last row says "+N more". */
const ALLDAY_LANES = 4;
const DRAG_THRESHOLD = 4;

type DragKind = "move" | "resize" | "create" | "create-span" | "create-month" | "allday" | "span" | "span-start" | "month" | "month-end" | "month-start";

interface DragState {
  kind: DragKind;
  event?: CalEvent;
  el?: HTMLElement;
  x0: number;
  y0: number;
  started: boolean;
  /** Minutes between the top of the block and where it was grabbed. */
  grab?: number;
  date?: string;
  startMinutes?: number;
  ctrl?: boolean;
  preview?: HTMLElement;
  /** Where the item would land. */
  target?: { date: string; minutes?: number; allday?: boolean };
  /** Width of a span chip when the drag began. */
  baseWidth?: number;
  /** Month view: the day under the pointer when the drag began (a bar moves by the difference). */
  grabDate?: string;
}

/** Day, week, month and agenda calendar in a full tab. */
const MODES: CalendarMode[] = ["day", "week", "month", "agenda"];

/** Drags in the month view, which scrolls by itself near its edges (0.8.12). */
const MONTH_DRAGS = new Set<string>(["month", "month-end", "month-start", "create-month"]);

/**
 * Keeps the time in a week block whole (0.9.5). Where a title on two lines pushes it out of the block,
 * the title goes to one line; where there's still no room, the time isn't shown.
 */
function fitTimes(grid: HTMLElement): void {
  const cut = (blocks: HTMLElement[]) => blocks.filter((b) => b.scrollHeight > b.clientHeight);
  const timed = Array.from(grid.querySelectorAll<HTMLElement>(".praxis-cal-event")).filter((b) => b.querySelector(":scope > .praxis-cal-time"));
  const first = cut(timed);
  first.forEach((b) => b.addClass("is-one-line"));
  cut(first).forEach((b) => b.addClass("has-no-time"));
}

export class CalendarView extends ItemView {
  /** View options in Obsidian's ⋮ menu for the tab (0.7.10), as in the toolbar. */
  onPaneMenu(menu: Menu, source: string): void {
    super.onPaneMenu(menu, source);
    addViewOptions(menu, this.plugin, this.leaf);
    this.plugin.addCleanupItem(menu);
  }

  private anchor: string;
  private bodyEl!: HTMLElement;
  private toolbarEl!: HTMLElement;
  private filter!: FilterPopover;
  private hourHeight = 48;
  private scrollTop: number | null = null;
  /** 0.8.8: the all-day strip opened with "+N more". */
  private alldayOpen = false;
  /** The agenda last drawn (its first day and length): a redraw of the same one keeps its scroll. */
  private agendaKey = "";
  private drag: DragState | null = null;
  private dayColumns: { date: string; el: HTMLElement }[] = [];
  private alldayColumns: { date: string; el: HTMLElement }[] = [];
  private monthCells: { date: string; el: HTMLElement }[] = [];
  private autoScrollFrame = 0;
  private lastPointer: PointerEvent | null = null;
  /** The scrolling time grid; only its visible part counts as a drop target. */
  private scrollEl: HTMLElement | null = null;
  private resizeObserver?: ResizeObserver;
  /** In a background tab (no size): scroll positions read now are meaningless. */
  private hidden = false;
  /** The month the agenda's small calendar shows, when moved away from the agenda's own. */
  private railMonth: string | null = null;
  /** Rail sections opened past their first few rows. */
  private railOpen = new Set<string>();
  private pendingRender = false;
  private drawn = false;
  private bodyScroll = 0;
  /** Set when a drag ends, so the click the browser sends straight after it is ignored. */
  private suppressClick = false;
  private lastHeight = 0;
  /** After "View in calendar": scroll the day to this time, and highlight these items. */
  private scrollToMinutes: number | null = null;
  private flashKeys: string[] = [];
  /** Endless month: first Monday drawn, how many weeks, and each week's height. */
  private monthStart: string | null = null;
  private monthWeeks = 0;
  private monthRow = 0;
  /** A date to bring into view on the next draw of the month. */
  private monthTarget: string | null = null;
  /** Where to put the scroll after the next draw, in weeks from the top. */
  private monthKeep: number | null = null;
  /** The month the title shows ("YYYY-MM"). */
  private monthShown = "";
  private navTitleEl: HTMLElement | null = null;
  /** The body's last width, and whether the agenda was last drawn as wide (0.7.12). */
  private lastWidth = 0;
  private agendaWide: string | null = null;
  /** The phone month has measured Obsidian's bottom bar a second time (0.8.3). */
  private bottomChecked = false;

  constructor(
    leaf: WorkspaceLeaf,
    private plugin: PraxisPlugin,
  ) {
    super(leaf);
    this.anchor = plugin.memory.calendarAnchor ?? todayISO();
  }

  getViewType(): string {
    return VIEW_CALENDAR;
  }
  getDisplayText(): string {
    return "Praxis calendar";
  }
  getIcon(): string {
    return "calendar-days";
  }

  private get mode(): CalendarMode {
    return this.plugin.settings.calendarMode;
  }

  private get canDrag(): boolean {
    return !Platform.isMobile;
  }

  async onOpen(): Promise<void> {
    const root = this.contentEl;
    root.empty();
    root.addClass("praxis-view", "praxis-calendar");
    // 0.8: the calendar can always start in the same view.
    if (this.plugin.settings.calendarOpensIn !== "last") this.plugin.settings.calendarMode = this.plugin.settings.calendarOpensIn;
    if (Platform.isPhone && this.mode === "week") this.plugin.settings.calendarMode = "day";
    this.toolbarEl = root.createDiv({ cls: "praxis-toolbar" });
    this.filter = new FilterPopover(this.app, root, this.plugin.filterStore("calendar"), () => this.render(), "Filter, e.g. project is Survey", () => this.drawFeedChips());
    this.bodyEl = root.createDiv({ cls: "praxis-cal-body" });
    if (Platform.isPhone) swipeSideways(this.bodyEl, () => this.mode === "day" || this.mode === "agenda", (dir, from) => this.swipeTo(dir, from));
    handleLinks(this.app, this.bodyEl, () => "");
    // Phones: a floating "+" adds a task on the day in view (or picked in the month), else today.
    const add = floatingAdd(this.app, root, () => {
      const date = this.mode === "day" ? this.anchor : this.mode === "month" && Platform.isPhone ? this.phoneSelected() : undefined;
      if (date) this.plugin.quickAddAt({ date });
      else this.plugin.quickAdd();
    });
    const showAdd = () => add?.toggleClass("is-off", !this.plugin.settings.phoneTaskButton);
    showAdd();
    this.registerEvent(this.plugin.index.on("changed", showAdd));
    this.registerEvent(this.plugin.index.on("changed", () => this.render()));
    // Outside calendars (0.9.5): read again, added, or switched on and off.
    if (this.plugin.calendars) this.registerEvent(this.plugin.calendars.on("changed", () => this.render()));
    this.registerDomEvent(window, "pointermove", (e) => {
      this.onPointerMove(e);
      if (this.drag?.started && MONTH_DRAGS.has(this.drag.kind)) {
        this.lastPointer = e;
        this.startAutoScroll();
      }
    });
    this.registerDomEvent(window, "pointerup", (e) => {
      this.stopAutoScroll();
      this.onPointerUp(e);
    });
    this.registerDomEvent(window, "keydown", (e) => {
      if (e.key === "Escape" && this.drag) this.cancelDrag();
    });
    this.registerInterval(window.setInterval(() => this.mode !== "month" && this.mode !== "agenda" && this.render(), 5 * 60_000));
    // The agenda and month scroll the whole body; remember where, for when the tab comes back.
    this.bodyEl.addEventListener("scroll", () => {
      if (!this.hidden && this.bodyEl.clientHeight > 0) this.bodyScroll = this.bodyEl.scrollTop;
      if (this.mode === "month") this.onMonthScroll(true);
    });
    this.resizeObserver = new ResizeObserver(() => {
      const h = this.bodyEl.clientHeight;
      const w = this.bodyEl.clientWidth;
      if (w > 0) this.lastWidth = w;
      // The agenda's side panel stays in view and scrolls within the pane's height.
      if (h > 0) this.bodyEl.style.setProperty("--praxis-pane-height", `${h}px`);
      // In another tab the view has no size: draw nothing, and keep the place for when it's back.
      if (h === 0) {
        this.hidden = true;
        return;
      }
      if (this.hidden) {
        this.hidden = false;
        const wideNow = this.mode === "agenda" && w > 0 && agendaBand(w) !== this.agendaWide;
        if (Math.abs(h - this.lastHeight) <= 8 && !this.pendingRender && !wideNow) {
          if (this.scrollEl && this.scrollTop !== null) this.scrollEl.scrollTop = this.scrollTop;
          this.bodyEl.scrollTop = this.bodyScroll;
          return;
        }
      }
      // The agenda's columns follow the width: one column when narrow, sides from 1000px.
      const wideChanged = this.mode === "agenda" && w > 0 && agendaBand(w) !== this.agendaWide;
      if (Math.abs(h - this.lastHeight) > 8 || this.pendingRender || wideChanged) {
        this.lastHeight = h;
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
    this.plugin.memory.calendarAnchor = this.anchor;
  }

  /** Phones: a sideways swipe goes a day on or back (a week, on the week's strip), or to the agenda's next dates. */
  private swipeTo(dir: -1 | 1, from: HTMLElement): void {
    const mode = this.mode === "day" && from.closest(".praxis-week-strip") ? "week" : this.mode;
    this.go(stepAnchor(mode, this.anchor, dir, this.plugin.settings.agendaDays));
    if (this.mode === "agenda") this.bodyEl.scrollTop = 0;
    slideIn(this.bodyEl, dir);
  }

  private query(): string {
    return this.plugin.settings.viewQueries.calendar ?? "";
  }

  // ───────────────────────── toolbar ─────────────────────────

  private renderToolbar(title: string, short = title): void {
    const bar = this.toolbarEl;
    bar.empty();
    const settings = this.plugin.settings;
    const modes: [CalendarMode, string, string][] = [
      ["day", "Day", "1"],
      ["week", "Week", "7"],
      ["month", "Month", "30"],
      ["agenda", "Agenda", ""],
    ];
    renderViewBar(bar, this.plugin, this.leaf, {
      current: "calendar",
      left: (nav) => {
        // Phones swipe or scroll instead.
        if (!Platform.isPhone) barButton(nav, "chevron-left", null, "Previous", () => this.go(stepAnchor(this.mode, this.anchor, -1, settings.agendaDays)));
        barButton(nav, null, "Today", "Go to today", () => this.go(todayISO()));
        if (!Platform.isPhone) barButton(nav, "chevron-right", null, "Next", () => this.go(stepAnchor(this.mode, this.anchor, 1, settings.agendaDays)));
        this.navTitleEl = nav.createDiv({ cls: "praxis-cal-title", text: short });
        // The toolbar fits itself to a wide title, the same in every view (see fitViewBar).
        this.navTitleEl.dataset.fit = `21–27 September ${this.anchor.slice(0, 4)}`;
        this.navTitleEl.setAttr("title", title);
        // In the day view the title is the date, and opens its daily note (0.8.3).
        if (this.mode === "day") {
          const el = this.navTitleEl;
          el.addClass("is-link");
          el.setAttr("role", "button");
          el.setAttr("tabindex", "0");
          el.setAttr("title", "Open daily note");
          const open = () => void this.plugin.openDailyNote(this.anchor, false, this.leaf);
          el.addEventListener("click", open);
          el.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              open();
            }
          });
        }
      },
      scales: modes
        .filter(([mode]) => !(Platform.isPhone && mode === "week"))
        .map(([mode, label, short]) => ({
          label,
          page: (short || "lines") as PageKind,
          title: `${label} view`,
          active: mode === this.mode,
          onClick: () => this.setMode(mode),
        })),
      extras: (right) => {
        const done = barButton(right, settings.calendarShowDone ? "eye" : "eye-off", null, "Show or hide completed tasks", () => {
          settings.calendarShowDone = !settings.calendarShowDone;
          void this.plugin.saveSettings();
          this.render();
        });
        if (settings.calendarShowDone) done.addClass("is-active");
        // 0.8.10: the day and agenda copy what they show, as Markdown.
        if (this.canCopy()) barButton(right, "copy", null, "Copy these tasks", () => this.copyShown()).addClass("praxis-copy-tasks");
        barButton(right, "search", null, "Search tasks", () => this.plugin.searchTasks()).addClass("praxis-search-button");
        const filter = barButton(right, "filter", null, "Filter", () => this.filter.toggle());
        this.filter.drawButton(filter, !!this.query().trim() || !!this.plugin.settings.calendars?.some((f) => f.hidden));
      },
    });
  }

  /** Whether this view can copy what it shows (the day and agenda, 0.8.10). */
  canCopy(): boolean {
    return this.mode === "day" || this.mode === "agenda";
  }

  /** Copies the day's or the agenda's tasks as Markdown: the same filter, order and done tasks as on screen. */
  copyShown(): void {
    if (!this.canCopy() || !this.plugin.index.ready) return;
    const settings = this.plugin.settings;
    const host = this.plugin.host();
    const filter = this.query();
    const query = parseQuery(filter, { today: host.today, model: host.model });
    const tasks = host.model.tasks.filter((t) => query.filters.every((f) => f.test(t)));
    const range = rangeFor(this.mode, this.anchor, settings.agendaDays);
    const events = buildEvents(tasks, range.start, range.end, { showDone: settings.calendarShowDone });
    const today = todayISO();
    if (this.mode === "day") {
      void this.plugin.copyTasks(dayMarkdown(this.anchor, events, { today, filter }));
      return;
    }
    const days = range.days
      .map((date) => ({ date, groups: agendaDay(agendaEventsOn(events, range.days, date), query) }))
      .filter((d) => d.groups.length || d.date === today);
    const inView = range.days[0] <= today && today <= range.days[range.days.length - 1];
    void this.plugin.copyTasks(agendaMarkdown(days, inView ? overdueTasks(tasks, today) : [], { today, filter }));
  }

  /** The Go to today command. */
  goToday(): void {
    this.go(todayISO());
  }

  /** The Previous and Next commands. */
  step(by: -1 | 1): void {
    this.go(stepAnchor(this.mode, this.anchor, by, this.plugin.settings.agendaDays));
  }

  private go(date: string): void {
    this.anchor = date;
    this.railMonth = null;
    this.phoneDay = null;
    if (this.mode === "month") {
      // 0.8.2: the phone month scrolls too. Paging picks the month's first day shown; Today picks today.
      if (Platform.isPhone) this.phoneDay = date === todayISO() ? date : firstShownDay(date);
      this.showInMonth(date);
      if (Platform.isPhone) this.pickPhoneDay(this.phoneSelected());
      return;
    }
    this.render();
  }

  /**
   * Shows a date in a given view (from the timeline, a date chip, or "View in calendar"). With a
   * task, scrolls to its time and highlights it.
   */
  focus(date: string, mode: CalendarMode, task?: IndexedTask): void {
    this.plugin.settings.calendarMode = mode;
    void this.plugin.saveSettings();
    this.anchor = date;
    this.phoneDay = date;
    this.scrollTop = null;
    this.resetMonth(date);
    this.scrollToMinutes = task?.scheduled?.start ? Math.max(0, timeToMinutes(task.scheduled.start) - 60) : null;
    this.flashKeys = task ? [task.id, `${task.id}:due`] : [];
    this.render();
  }

  /** Changes the view (Day, Week…) as a step in the tab's back/forward history. */
  private setMode(mode: CalendarMode, date?: string): void {
    // The view buttons always start from now (0.7.10); a date clicked keeps that date.
    if (date === undefined && mode === this.mode) return;
    void this.navigate(mode, date ?? switchAnchor(mode, todayISO()));
  }

  private applyMode(mode: CalendarMode, anchor: string): void {
    this.plugin.settings.calendarMode = mode;
    void this.plugin.saveSettings();
    this.anchor = anchor;
    this.scrollTop = null;
    this.resetMonth(anchor);
    this.render();
  }

  // ───────────────────────── back and forward ─────────────────────────

  /** Obsidian keeps a back/forward history for views that say they can be navigated. */
  navigation = true;
  private pushHistory = false;
  private applied = false;

  getState(): Record<string, unknown> {
    return { mode: this.mode, anchor: this.anchor, at: Date.now() };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const s = (state ?? {}) as { mode?: string; anchor?: string; at?: number };
    // Only recent states (back and forward); a layout restored days later opens on today.
    const fresh = typeof s.at === "number" && Date.now() - s.at < 6 * 3600_000;
    if (fresh && s.anchor && /^\d{4}-\d{2}-\d{2}$/.test(s.anchor) && MODES.includes(s.mode as CalendarMode)) {
      this.applied = true;
      if (s.mode !== this.mode || s.anchor !== this.anchor) {
        if (this.bodyEl) this.applyMode(s.mode as CalendarMode, s.anchor);
        else {
          this.plugin.settings.calendarMode = s.mode as CalendarMode;
          this.anchor = s.anchor;
        }
      }
    }
    await super.setState(state, result);
    if (this.pushHistory) result.history = true;
  }

  private async navigate(mode: CalendarMode, anchor: string): Promise<void> {
    if (mode === this.mode && anchor === this.anchor) return;
    this.applied = false;
    this.pushHistory = true;
    try {
      await this.leaf.setViewState({ type: VIEW_CALENDAR, state: { mode, anchor, at: Date.now() }, active: true });
    } catch {
      // Not in a real workspace (tests): just change the view.
    } finally {
      this.pushHistory = false;
    }
    if (!this.applied && this.leaf.view === this) this.applyMode(mode, anchor);
  }

  // ───────────────────────── outside calendars (0.9.5) ─────────────────────────

  private feedEvents(from: string, to: string): FeedEvent[] {
    return this.plugin.calendars?.between(from, to) ?? [];
  }

  /** In the filter box: a chip for each calendar, to show or hide its events. */
  private drawFeedChips(): void {
    const box = this.filter?.extra;
    const calendars = this.plugin.calendars;
    if (!box || !calendars) return;
    box.empty();
    if (!this.filter.isOpen || !calendars.feeds.length) return;
    const row = box.createDiv({ cls: "praxis-tl-statuses praxis-feed-chips" });
    row.createSpan({ cls: "praxis-tl-statuses-label", text: "Calendars" });
    for (const f of calendars.feeds) {
      // Nothing to show or hide until this device has its address.
      const here = calendars.hasAddress(f.id);
      const on = here && !f.hidden;
      const b = row.createEl("button", { cls: `praxis-tl-status${on ? " is-active" : ""}`, text: f.name, attr: { type: "button" } });
      b.disabled = !here;
      if (here) b.setAttr("aria-pressed", String(on));
      else b.setAttr("aria-label", `${f.name}: not set up on this device. Add its address in Settings → Praxis → Calendar.`);
      chip(b, "grey");
      b.style.setProperty("--praxis-chip-colour", colourValue(f.colour) ?? "var(--text-muted)");
      b.addEventListener("click", () => void calendars.setHidden(f.id, on));
    }
  }

  /** Draws an outside event inside its block, bar or line: a dot in its calendar's colour and its title. No tick box. */
  private drawFeedEvent(el: HTMLElement, e: FeedEvent, line: HTMLElement = el): void {
    el.addClass("is-feed");
    el.style.setProperty("--praxis-event-colour", this.feedColour(e));
    el.dataset.key = e.key;
    line.createSpan({ cls: "praxis-feed-dot" });
    line.createSpan({ cls: "praxis-cal-label", text: e.title });
    this.bindFeedEvent(el, e);
  }

  private feedColour(e: FeedEvent): string {
    return colourValue(this.plugin.settings.calendars.find((f) => f.id === e.feed)?.colour) ?? "var(--text-muted)";
  }

  private feedName(e: FeedEvent): string {
    return this.plugin.settings.calendars.find((f) => f.id === e.feed)?.name ?? "";
  }

  /** A click, or Enter, shows the event. It can't be moved, ticked or changed. */
  private bindFeedEvent(el: HTMLElement, e: FeedEvent): void {
    el.setAttr("role", "button");
    el.setAttr("tabindex", "0");
    el.setAttr("aria-label", `${e.title}, ${feedWhen(e)}, ${this.feedName(e)}`);
    const open = () => new FeedEventModal(this.app, e, this.feedName(e), this.feedColour(e)).open();
    el.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (this.suppressClick) {
        this.suppressClick = false;
        return;
      }
      open();
    });
    el.addEventListener("keydown", (ev) => {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      open();
    });
  }

  /** Outside events at the top of a day in the agenda. */
  private renderFeedRows(card: HTMLElement, events: FeedEvent[]): void {
    if (!events.length) return;
    const ul = card.createEl("ul", { cls: "praxis-feed-list" });
    for (const e of events) {
      const li = ul.createEl("li", { cls: "praxis-feed-row" });
      li.style.setProperty("--praxis-event-colour", this.feedColour(e));
      li.dataset.key = e.key;
      li.createSpan({ cls: "praxis-feed-dot" });
      const body = li.createDiv({ cls: "praxis-feed-body" });
      body.createDiv({ cls: "praxis-feed-title", text: e.title });
      body.createDiv({ cls: "praxis-feed-meta", text: [this.feedName(e), e.location.split("\n")[0]].filter(Boolean).join(" · ") });
      li.createDiv({ cls: "praxis-feed-time", text: feedTime(e) });
      this.bindFeedEvent(li, e);
    }
  }

  // ───────────────────────── rendering ─────────────────────────

  private render(): void {
    if (this.drag?.started) return;
    // Changes while in a background tab are drawn when the tab is shown again.
    if (this.drawn && this.hidden) {
      this.pendingRender = true;
      return;
    }
    this.pendingRender = false;
    this.drawn = true;
    const settings = this.plugin.settings;
    const body = this.bodyEl;
    // The endless month keeps its place across redraws, counted in weeks.
    if (this.mode === "month" && this.monthKeep === null && !this.monthTarget && body.hasClass("is-month") && this.monthRow) {
      this.monthKeep = body.scrollTop / this.monthRow;
    }
    // The month scrolls endlessly, on phones too since 0.8.2.
    const range = this.mode === "month" ? this.monthRange() : rangeFor(this.mode, this.anchor, settings.agendaDays);
    if (!(this.mode === "month" && Platform.isPhone)) this.dropSheet();
    this.renderToolbar(titleFor(this.mode, range, this.anchor), Platform.isPhone ? shortTitleFor(this.mode, range, this.anchor, Number(todayISO().slice(0, 4))) : undefined);
    const scroller = body.querySelector(".praxis-cal-scroll");
    if (scroller && this.scrollTop !== null && scroller.clientHeight > 0) this.scrollTop = scroller.scrollTop;
    // A redraw of the same agenda (a tick, an edit) keeps every column where it was scrolled to.
    const agendaKey = `${this.anchor}|${settings.agendaDays}`;
    const top = (sel: string) => body.querySelector<HTMLElement>(sel)?.scrollTop ?? 0;
    const agendaScroll =
      this.mode === "agenda" && body.hasClass("is-agenda") && this.agendaKey === agendaKey && body.clientHeight > 0
        ? { body: body.scrollTop, rail: top(".praxis-agenda-rail"), picker: top(".praxis-agenda-picker") }
        : null;
    this.agendaKey = this.mode === "agenda" ? agendaKey : "";
    body.empty();
    body.className = `praxis-cal-body is-${this.mode}`;
    if (!this.plugin.index.ready) {
      body.createDiv({ cls: "praxis-empty", text: "Praxis is reading your tasks…" });
      return;
    }
    const host = this.plugin.host();
    const ctx = { today: host.today, model: host.model };
    const query = parseQuery(this.query(), ctx);
    renderErrors(this.filter.problemsIn(body), query);
    const tasks = host.model.tasks.filter((t) => query.filters.every((f) => f.test(t)));
    const events = buildEvents(tasks, range.start, range.end, { showDone: settings.calendarShowDone });
    const feed = this.feedEvents(range.start, range.end);
    this.drawFeedChips();
    if (this.mode === "month" && Platform.isPhone) this.renderPhoneMonth(body, range.days, events, feed, query, tasks);
    else if (this.mode === "month") this.renderMonth(body, range.days, [...events, ...feed]);
    else if (this.mode === "agenda") {
      this.renderAgenda(body, range.days, events, feed, query, tasks);
      if (agendaScroll) {
        const put = (sel: string, y: number) => {
          const el = body.querySelector<HTMLElement>(sel);
          if (el && y) el.scrollTop = y;
        };
        put(".praxis-agenda-rail", agendaScroll.rail);
        put(".praxis-agenda-picker", agendaScroll.picker);
        if (agendaScroll.body) body.scrollTop = agendaScroll.body;
      }
    }
    else {
      if (Platform.isPhone && this.mode === "day") this.renderWeekStrip(body);
      this.renderGrid(body, range.days, [...events, ...feed]);
    }
    if (this.flashKeys.length) {
      const found = this.flashKeys.flatMap((k) => Array.from(body.querySelectorAll<HTMLElement>(`[data-key="${CSS.escape(k)}"]`)));
      for (const el of found) {
        el.removeClass("is-flash");
        void el.offsetWidth; // restart the animation
        el.addClass("is-flash");
      }
      found[0]?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      // Keep highlighting on redraws until the tab has its size (a new tab redraws once laid out).
      if (body.clientHeight > 0) this.flashKeys = [];
    }
  }

  /** The title as shown on the calendar: recognised +markers lose their plus sign. */
  private label(e: CalEvent): string {
    const model = this.plugin.index.model;
    const title = (e.task.title || "(untitled)").replace(/(^|\s)\+(\p{L}[\p{L}\p{N}_-]*)/gu, (m, sp: string, name: string) =>
      model.byShort.has(name.toLowerCase()) ? `${sp}${name}` : m,
    );
    return title;
  }

  private colourOf(e: CalEvent): string | undefined {
    const path = e.task.projectPaths[0];
    return path ? projectColour(this.plugin.index.model.projects.get(path)) : undefined;
  }

  private decorate(el: HTMLElement, e: CalEvent): void {
    const colour = this.colourOf(e);
    if (colour) setProjectColour(el, colour, "--praxis-event-colour");
    if (e.ghost) el.addClass("is-ghost");
    if (e.closed) el.addClass("is-done");
    const today = todayISO();
    const step = e.task.step;
    const waiting = !e.closed && step?.state === "waiting";
    if (!e.closed && !e.ghost && e.endDate < today && !waiting) el.addClass("is-overdue");
    el.dataset.key = e.key;
    el.setAttr("aria-label", e.ghost ? `${e.task.title} (repeats)` : e.task.title);
    if (step) this.decorateStep(el, e, waiting && isHeldUp(e.task, today));
  }

  /**
   * Sequences (0.8.11): a "2/4" badge with the parent's name in its tooltip; waiting steps faded and
   * held-up ones marked. Pointing at a step lights up the rest of its sequence and dims the others.
   */
  private decorateStep(el: HTMLElement, e: CalEvent, held: boolean): void {
    const step = e.task.step!;
    const model = this.plugin.index.model;
    const parent = model.byId.get(step.parentId);
    el.addClass("is-step");
    if (!e.closed && step.state === "waiting") el.addClass(held ? "is-held-up" : "is-waiting-step");
    el.dataset.seq = step.parentId;
    const names = (parent?.sequence?.stepIds ?? []).map((id, i) => `${i + 1}. ${model.byId.get(id)?.title ?? ""}`);
    const badge = el.createSpan({ cls: "praxis-step-badge", text: `${step.index}/${step.count}` });
    badge.setAttr("aria-label", `${parent?.title ?? "Steps"}: ${names.join(", ")}${held ? " · held up" : ""}`);
    el.addEventListener("pointerenter", () => {
      const root = this.contentEl;
      root.addClass("is-seq-focus");
      root.querySelectorAll<HTMLElement>(`[data-seq="${CSS.escape(step.parentId)}"]`).forEach((x) => x.addClass("is-seq-lit"));
    });
    el.addEventListener("pointerleave", () => {
      const root = this.contentEl;
      root.removeClass("is-seq-focus");
      root.querySelectorAll(".is-seq-lit").forEach((x) => x.removeClass("is-seq-lit"));
    });
  }

  private checkbox(parent: HTMLElement, e: CalEvent): void {
    if (e.kind === "deadline") return;
    const box = parent.createEl("input", { type: "checkbox", cls: "task-list-item-checkbox praxis-cal-check" });
    box.checked = e.closed;
    box.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    box.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      void this.plugin.toggle(e.task, e.occurrence);
    });
  }

  private renderGrid(body: HTMLElement, days: string[], events: AnyItem[]): void {
    const settings = this.plugin.settings;
    const today = todayISO();
    const wrap = body.createDiv({ cls: "praxis-cal-grid" });
    wrap.style.setProperty("--praxis-days", String(days.length));

    // Day headings. The day view has none (0.8.3): its date is the toolbar title, which opens the daily note.
    const single = days.length === 1;
    const head = wrap.createDiv({ cls: "praxis-cal-head" });
    if (single) head.addClass("is-hidden");
    head.createDiv({ cls: "praxis-cal-gutter" });
    for (const d of single ? [] : days) {
      const h = head.createDiv({ cls: "praxis-cal-dayhead" });
      if (d === today) h.addClass("is-today");
      h.createSpan({ cls: "praxis-cal-dayname", text: DAY_NAMES[weekday(d)] });
      h.createSpan({ cls: "praxis-cal-daynum", text: String(Number(d.slice(8))) });
      if (days.length > 1) h.addEventListener("click", () => this.setMode("day", d));
      else {
        // In the day view, the date opens that day's daily note (offering to create it).
        h.addClass("is-link");
        h.setAttr("aria-label", "Open daily note");
        h.addEventListener("click", (e) => void this.plugin.openDailyNote(d, e.ctrlKey || e.metaKey));
      }
    }

    // All-day strip.
    const allday = wrap.createDiv({ cls: "praxis-cal-allday" });
    allday.createDiv({ cls: "praxis-cal-gutter", text: "all day" });
    const lanesEl = allday.createDiv({ cls: "praxis-cal-allday-lanes" });
    this.alldayColumns = days.map((date) => {
      const cell = lanesEl.createDiv({ cls: "praxis-cal-allday-cell" });
      if (date === today) cell.addClass("is-today");
      cell.addEventListener("click", (ev) => {
        if (ev.target !== cell) return;
        if (this.suppressClick) {
          this.suppressClick = false;
          return;
        }
        this.plugin.quickAddAt({ date });
      });
      // Dragging across empty days makes a task spanning them.
      cell.addEventListener("pointerdown", (ev) => {
        if (ev.target === cell && this.canDrag) this.startDrag(ev, "create-span", undefined, cell, date);
      });
      return { date, el: cell };
    });
    const lanes = packLanes(events.filter((e) => e.kind !== "timed"), days);
    const laneCount = lanes.reduce((m, l) => Math.max(m, l.lane + 1), 0);
    // 0.8.8: a crowded strip shows three rows and "+N more" under each day with more; tapped, it
    // opens to show them all (scrolling past half the view) with "Show less" at the end.
    const crowded = laneCount > ALLDAY_LANES;
    const open = crowded && this.alldayOpen;
    const shown = crowded && !open ? ALLDAY_LANES - 1 : laneCount;
    allday.toggleClass("is-crowded", crowded);
    // Phones leave the strip out on a day with nothing in it.
    allday.toggleClass("is-empty", laneCount === 0);
    allday.toggleClass("is-open", open);
    lanesEl.style.height = `${(Math.max(1, shown) + (crowded ? 1 : 0)) * LANE_HEIGHT + 6}px`;
    if (crowded) {
      const toggle = (to: boolean) => (ev: MouseEvent) => {
        ev.stopPropagation();
        this.alldayOpen = to;
        this.render();
      };
      const place = (b: HTMLElement, from: number, to: number) => {
        b.style.left = `calc(${(from / days.length) * 100}% + 2px)`;
        b.style.width = `calc(${((to - from + 1) / days.length) * 100}% - 4px)`;
        b.style.top = `${shown * LANE_HEIGHT + 3}px`;
      };
      if (open) {
        const less = lanesEl.createEl("button", { cls: "praxis-cal-more is-less", text: "Show less", attr: { type: "button" } });
        place(less, 0, days.length - 1);
        less.addEventListener("click", toggle(false));
      } else {
        days.forEach((date, i) => {
          const n = lanes.filter((l) => l.lane >= shown && l.from <= i && l.to >= i).length;
          if (!n) return;
          const more = lanesEl.createEl("button", { cls: "praxis-cal-more", text: `+${n} more`, attr: { type: "button", "aria-label": `Show ${n} more on ${date}` } });
          place(more, i, i);
          more.addEventListener("click", toggle(true));
        });
      }
    }
    for (const l of lanes) {
      if (l.lane >= shown) continue;
      const e = l.event;
      const chip = lanesEl.createDiv({ cls: `praxis-cal-chip is-${e.kind}` });
      if (isFeedEvent(e)) this.drawFeedEvent(chip, e);
      else this.decorate(chip, e);
      if (l.clippedStart) chip.addClass("is-clipped-start");
      if (l.clippedEnd) chip.addClass("is-clipped-end");
      chip.style.left = `calc(${(l.from / days.length) * 100}% + 2px)`;
      chip.style.width = `calc(${((l.to - l.from + 1) / days.length) * 100}% - 4px)`;
      chip.style.top = `${l.lane * LANE_HEIGHT + 3}px`;
      if (isFeedEvent(e)) continue;
      this.checkbox(chip, e);
      if (e.kind === "deadline") chip.createSpan({ cls: "praxis-cal-flag", text: "⚑" });
      chip.createSpan({ cls: "praxis-cal-label", text: this.label(e) });
      this.bindItem(chip, e, "allday");
      // Either end of an all-day item can be dragged: a one-day task stretches into a span.
      if (e.kind === "allday" && this.canDrag) {
        if (!l.clippedStart) {
          const h = chip.createDiv({ cls: "praxis-cal-span-handle is-start" });
          h.addEventListener("pointerdown", (ev) => this.startDrag(ev, "span-start", e, chip));
        }
        if (!l.clippedEnd) {
          const h = chip.createDiv({ cls: "praxis-cal-span-handle is-end" });
          h.addEventListener("pointerdown", (ev) => this.startDrag(ev, "span", e, chip));
        }
      }
    }

    // Time grid.
    const scroll = wrap.createDiv({ cls: "praxis-cal-scroll" });
    this.scrollEl = scroll;
    const visibleHours = Math.max(1, settings.dayEnd - settings.dayStart);
    const available = scroll.clientHeight || body.clientHeight - 120;
    this.hourHeight = Math.max(32, Math.floor(available / visibleHours) || 48);
    const grid = scroll.createDiv({ cls: "praxis-cal-timegrid" });
    grid.style.setProperty("--praxis-hour", `${this.hourHeight}px`);
    grid.style.height = `${24 * this.hourHeight}px`;
    const gutter = grid.createDiv({ cls: "praxis-cal-gutter praxis-cal-hours" });
    for (let h = 1; h < 24; h++) {
      const label = gutter.createDiv({ cls: "praxis-cal-hour", text: showHour(h) });
      label.style.top = `${h * this.hourHeight}px`;
    }
    const cols = grid.createDiv({ cls: "praxis-cal-cols" });
    this.dayColumns = days.map((date) => {
      const col = cols.createDiv({ cls: "praxis-cal-col" });
      if (date === today) col.addClass("is-today");
      const off = col.createDiv({ cls: "praxis-cal-offhours" });
      off.style.height = `${settings.dayStart * this.hourHeight}px`;
      const off2 = col.createDiv({ cls: "praxis-cal-offhours" });
      off2.style.top = `${settings.dayEnd * this.hourHeight}px`;
      off2.style.height = `${(24 - settings.dayEnd) * this.hourHeight}px`;
      col.addEventListener("pointerdown", (ev) => {
        if (ev.target !== col && !(ev.target as HTMLElement).hasClass("praxis-cal-offhours")) return;
        if (!this.canDrag) return;
        this.startDrag(ev, "create", undefined, col, date);
      });
      col.addEventListener("click", (ev) => {
        if (this.canDrag) return;
        if (ev.target !== col && !(ev.target as HTMLElement).hasClass("praxis-cal-offhours")) return;
        const minutes = this.minutesAt(col, ev.clientY);
        this.plugin.quickAddAt(newTimed(date, Math.floor(minutes / 30) * 30, Math.floor(minutes / 30) * 30));
      });
      return { date, el: col };
    });

    for (const { date, el } of this.dayColumns) {
      const dayEvents = events.filter((e) => e.kind === "timed" && e.date === date);
      for (const p of layoutDay(dayEvents)) {
        const e = p.event;
        const block = el.createDiv({ cls: "praxis-cal-event" });
        if (!isFeedEvent(e)) this.decorate(block, e);
        block.style.top = `${(e.start! / 60) * this.hourHeight}px`;
        const blockHeight = Math.max(((e.end! - e.start!) / 60) * this.hourHeight - 2, 16);
        block.style.height = `${blockHeight}px`;
        // Too short for a second line: the title stays on one, rather than be cut through the middle.
        if (blockHeight < ONE_LINE) block.addClass("is-one-line");
        if (blockHeight < TINY) block.addClass("is-tiny");
        block.style.left = `calc(${(p.column / p.columns) * 100}% + 2px)`;
        block.style.width = `calc(${100 / p.columns}% - 4px)`;
        const top = block.createDiv({ cls: "praxis-cal-event-top" });
        if (isFeedEvent(e)) {
          this.drawFeedEvent(block, e, top);
          if (single) top.createDiv({ cls: "praxis-cal-time", text: feedTime(e) });
          else if (e.end! - e.start! >= 45) block.createDiv({ cls: "praxis-cal-time", text: feedTime(e) });
          continue;
        }
        this.checkbox(top, e);
        top.createSpan({ cls: "praxis-cal-label", text: this.label(e) });
        // A step's badge goes on the title's row, so it never pushes the title down.
        const badge = block.querySelector(":scope > .praxis-step-badge");
        if (badge) top.appendChild(badge);
        const times = `${showTime(e.start!)}–${showTime(e.end! % 1440)}`;
        if (single) {
          // The day view has room (0.8.16): the time ends the title's row; the project goes under
          // the title, or beside it when the task is short.
          const project = e.task.projectPaths[0] ? this.plugin.index.model.projects.get(e.task.projectPaths[0]) : undefined;
          const tall = ((e.end! - e.start!) / 60) * this.hourHeight >= 44;
          if (project) (tall ? block : top).createDiv({ cls: "praxis-cal-project", text: displayName(project) });
          top.createDiv({ cls: "praxis-cal-time", text: times });
        } else if (e.end! - e.start! >= 45) block.createDiv({ cls: "praxis-cal-time", text: times });
        this.bindItem(block, e, "move");
        if (this.canDrag) {
          const handle = block.createDiv({ cls: "praxis-cal-resize" });
          handle.addEventListener("pointerdown", (ev) => this.startDrag(ev, "resize", e, block));
        }
      }
      if (date === today) {
        const now = new Date();
        const line = el.createDiv({ cls: "praxis-cal-now" });
        const minutes = now.getHours() * 60 + now.getMinutes();
        const y = (minutes / 60) * this.hourHeight;
        line.style.top = `${y}px`;
        // The time in a pill beside the hours; an hour's label under it steps aside.
        const pill = gutter.createDiv({ cls: "praxis-cal-now-time", text: showTime(minutes) });
        pill.style.top = `${y}px`;
        gutter.querySelectorAll<HTMLElement>(".praxis-cal-hour").forEach((h) => h.toggleClass("is-under-now", Math.abs(parseFloat(h.style.top) - y) < 18));
      }
    }
    fitTimes(grid);

    // A little above the first working hour, so its label isn't cut off. Until the tab has its
    // real size (a new tab is drawn before Obsidian lays it out), nothing can scroll, so the
    // place isn't remembered and the next drawing (when the size arrives) scrolls properly.
    const wanted = this.scrollToMinutes !== null ? (this.scrollToMinutes / 60) * this.hourHeight : null;
    scroll.scrollTop = wanted ?? this.scrollTop ?? Math.max(0, settings.dayStart * this.hourHeight - 10);
    if (scroll.clientHeight > 0 && scroll.scrollHeight > scroll.clientHeight) {
      this.scrollTop = scroll.scrollTop;
      this.scrollToMinutes = null;
    }
    scroll.addEventListener("scroll", () => {
      if (!this.hidden && scroll.clientHeight > 0) this.scrollTop = scroll.scrollTop;
    });
  }

  // ───────────────────────── endless month ─────────────────────────

  /** Weeks shown on screen at once in the month view. */
  private static readonly MONTH_ROWS = 5;

  private resetMonth(date: string): void {
    this.monthStart = null;
    this.monthTarget = date;
    this.monthKeep = null;
  }

  /** The weeks currently drawn in the month view. */
  private monthRange(): { start: string; end: string; days: string[] } {
    if (!this.monthStart) {
      const w = monthWindow(this.anchor);
      this.monthStart = w.start;
      this.monthWeeks = w.weeks;
      this.monthTarget ??= this.anchor;
    }
    const days = Array.from({ length: this.monthWeeks * 7 }, (_, i) => addDays(this.monthStart!, i));
    return { start: days[0], end: days[days.length - 1], days };
  }

  /** Scrolls the month to show a date (Today, back, forward), drawing more weeks first if needed. */
  private showInMonth(date: string): void {
    const start = this.monthStart;
    const row = this.monthRow;
    if (start && row && this.bodyEl.clientHeight > 0) {
      const top = topWeekFor(start, date, CalendarView.MONTH_ROWS, Platform.isPhone);
      if (top >= 2 && top + CalendarView.MONTH_ROWS + 2 <= this.monthWeeks) {
        const y = top * row;
        if (typeof this.bodyEl.scrollTo === "function") this.bodyEl.scrollTo({ top: y, behavior: "smooth" });
        else this.bodyEl.scrollTop = y;
        return;
      }
    }
    this.resetMonth(date);
    this.render();
  }

  /** The height the weeks have on screen: under the weekday row, and above the phone's day panel. */
  private monthVisible(body: HTMLElement): number {
    return Platform.isPhone ? this.phoneVisible : body.clientHeight - 26;
  }

  /** Follows the scroll: the title and shading show the month in view; more weeks load near either end. */
  private onMonthScroll(extend: boolean): void {
    const body = this.bodyEl;
    const start = this.monthStart;
    const row = this.monthRow;
    if (!start || !row || body.clientHeight === 0 || !body.hasClass("is-month")) return;
    const top = body.scrollTop;
    const from = Math.floor(top / row);
    const to = Math.min(this.monthWeeks - 1, Math.floor((top + this.monthVisible(body) - 1) / row));
    // With the phone's day panel up, the month is the picked day's: most of the weeks are behind the panel.
    const month = Platform.isPhone && this.sheetOpen ? this.phoneSelected().slice(0, 7) : monthInView(start, from, to);
    if (month !== this.monthShown) {
      this.monthShown = month;
      this.anchor = `${month}-01`;
      if (this.navTitleEl) {
        const shown = { start, end: start, days: [] };
        const text = Platform.isPhone ? shortTitleFor("month", shown, this.anchor, Number(todayISO().slice(0, 4))) : titleFor("month", shown, this.anchor);
        this.navTitleEl.setText(text);
        this.navTitleEl.setAttr("title", text);
      }
      for (const c of this.monthCells) c.el.toggleClass("is-other-month", c.date.slice(0, 7) !== month);
    }
    if (!extend || this.drag) return;
    const MORE = 8;
    const MAX = 60;
    if (top < row * 2) {
      this.monthStart = addDays(start, -7 * MORE);
      this.monthWeeks = Math.min(MAX, this.monthWeeks + MORE);
      this.monthKeep = top / row + MORE;
      this.render();
    } else if (top + this.monthVisible(body) > this.monthWeeks * row - row * 2) {
      let keep = top / row;
      this.monthWeeks += MORE;
      if (this.monthWeeks > MAX) {
        const drop = this.monthWeeks - MAX;
        this.monthStart = addDays(start, 7 * drop);
        this.monthWeeks = MAX;
        keep -= drop;
      }
      this.monthKeep = keep;
      this.render();
    }
  }

  private renderMonth(body: HTMLElement, days: string[], events: AnyItem[]): void {
    const today = todayISO();
    const grid = body.createDiv({ cls: "praxis-cal-month is-endless" });
    weekOrder(DAY_NAMES).forEach((name, i) => {
      const h = grid.createDiv({ cls: "praxis-cal-month-head", text: name });
      h.style.gridColumn = String(i + 1);
    });
    const weeks = days.length / 7;
    // Five weeks to a screen; the rest is a scroll away.
    const rowHeight = Math.max(72, Math.floor((body.clientHeight - 26) / CalendarView.MONTH_ROWS));
    this.monthRow = rowHeight;
    grid.style.gridTemplateRows = `26px repeat(${weeks}, ${rowHeight}px)`;
    const month = this.monthShown || this.anchor.slice(0, 7);
    // All-day items and spans are bars across each week; deadlines and timed tasks are listed in their day.
    const bars = events.filter((e) => e.kind === "allday");
    const byDay = eventsByDay(
      events.filter((e) => e.kind !== "allday"),
      days,
    );
    this.monthCells = [];
    for (let w = 0; w < weeks; w++) {
      const weekDays = days.slice(w * 7, w * 7 + 7);
      const lanes = packLanes(bars, weekDays);
      const laneCount = lanes.reduce((m, l) => Math.max(m, l.lane + 1), 0);
      // Leave a line under the bars for the day's own items or "+N more".
      const room = Math.max(0, Math.floor((rowHeight - 48 - WEEK_GAP) / MONTH_LANE));
      // If the bars alone would overflow the row, show as many lanes as fit, and count the rest.
      const shownLanes = Math.min(laneCount, Math.max(1, room));
      const hiddenByDay = new Map<string, number>();
      // Each day keeps only the room its own bars take, so a quiet day can list more of its items.
      const lanesByDay = weekDays.map((_, d) => Math.min(shownLanes, lanes.reduce((m, l) => (l.from <= d && d <= l.to ? Math.max(m, l.lane + 1) : m), 0)));

      weekDays.forEach((date, i) => {
        const cell = grid.createDiv({ cls: "praxis-cal-month-cell" });
        cell.style.gridRow = String(w + 2);
        cell.style.gridColumn = String(i + 1);
        if (date.slice(0, 7) !== month) cell.addClass("is-other-month");
        if (date === today) cell.addClass("is-today");
        if (weekDays.includes(today)) cell.addClass("is-this-week");
        if (i === 0) cell.addClass("is-week-start");
        if (i === 6) cell.addClass("is-week-end");
        if (isWeekend(date)) cell.addClass("is-weekend");
        const first = date.endsWith("-01");
        const num = cell.createDiv({ cls: "praxis-cal-month-num", text: first ? humanDate(date).replace(/^\S+\s/, "") : String(Number(date.slice(8))) });
        if (first) num.addClass("is-first");
        num.addEventListener("click", () => this.setMode("day", date));
        const lanesEl = cell.createDiv({ cls: "praxis-cal-month-lanes" });
        lanesEl.style.height = `${lanesByDay[i] * MONTH_LANE}px`;
        const empty = (t: EventTarget | null) => t === cell || t === lanesEl;
        cell.addEventListener("click", (ev) => {
          if (!empty(ev.target)) return;
          if (this.suppressClick) {
            this.suppressClick = false;
            return;
          }
          this.plugin.quickAddAt({ date });
        });
        // Dragging across empty days makes a task spanning them.
        cell.addEventListener("pointerdown", (ev) => {
          if (empty(ev.target) && this.canDrag) this.startDrag(ev, "create-month", undefined, cell, date);
        });
        this.monthCells.push({ date, el: cell });
      });

      const overlay = grid.createDiv({ cls: "praxis-cal-month-bars" });
      overlay.style.gridRow = String(w + 2);
      overlay.style.height = `${shownLanes * MONTH_LANE}px`;
      for (const l of lanes) {
        if (l.lane >= shownLanes) {
          for (let d = l.from; d <= l.to; d++) hiddenByDay.set(weekDays[d], (hiddenByDay.get(weekDays[d]) ?? 0) + 1);
          continue;
        }
        const e = l.event;
        const bar = overlay.createDiv({ cls: "praxis-cal-month-bar" });
        if (isFeedEvent(e)) this.drawFeedEvent(bar, e);
        else this.decorate(bar, e);
        if (l.clippedStart) bar.addClass("is-clipped-start");
        if (l.clippedEnd) bar.addClass("is-clipped-end");
        bar.style.left = `calc(${(l.from / 7) * 100}% + 3px)`;
        bar.style.width = `calc(${((l.to - l.from + 1) / 7) * 100}% - 6px)`;
        bar.style.top = `${l.lane * MONTH_LANE}px`;
        if (isFeedEvent(e)) continue;
        this.checkbox(bar, e);
        bar.createSpan({ cls: "praxis-cal-label", text: this.label(e) });
        this.bindItem(bar, e, "month");
        if (this.canDrag) {
          if (!l.clippedStart) {
            const h = bar.createDiv({ cls: "praxis-cal-span-handle is-start" });
            h.addEventListener("pointerdown", (ev) => this.startDrag(ev, "month-start", e, bar));
          }
          if (!l.clippedEnd) {
            const h = bar.createDiv({ cls: "praxis-cal-span-handle is-end" });
            h.addEventListener("pointerdown", (ev) => this.startDrag(ev, "month-end", e, bar));
          }
        }
      }

      // Timed tasks and deadlines, listed in their day under the bars.
      weekDays.forEach((date, i) => {
        const cell = this.monthCells[w * 7 + i].el;
        const list = byDay.get(date) ?? [];
        const hidden = hiddenByDay.get(date) ?? 0;
        const maxItems = Math.max(0, Math.floor((rowHeight - 30 - WEEK_GAP - lanesByDay[i] * MONTH_LANE) / MONTH_LANE));
        const fits = list.length + (hidden ? 1 : 0) <= maxItems;
        const shown = fits ? list : list.slice(0, Math.max(0, maxItems - 1));
        for (const e of shown) {
          const item = cell.createDiv({ cls: `praxis-cal-month-item is-${e.kind}` });
          if (isFeedEvent(e)) {
            this.drawFeedEvent(item, e);
            continue;
          }
          this.decorate(item, e);
          this.checkbox(item, e);
          // No times in Month (0.9.3): every task looks the same, still in time order.
          if (e.kind === "deadline") item.createSpan({ cls: "praxis-cal-flag", text: "⚑" });
          item.createSpan({ cls: "praxis-cal-label", text: this.label(e) });
          this.bindItem(item, e, "month");
        }
        const more = list.length - shown.length + hidden;
        if (more > 0) {
          const m = cell.createDiv({ cls: "praxis-cal-more", text: Platform.isPhone ? `+${more}` : `+${more} more` });
          m.addEventListener("click", () => this.setMode("day", date));
        }
      });
    }

    // Put the scroll where it belongs: a date asked for, or the same weeks as before the redraw.
    if (this.monthTarget) {
      body.scrollTop = topWeekFor(days[0], this.monthTarget, CalendarView.MONTH_ROWS) * rowHeight;
      this.monthTarget = null;
    } else if (this.monthKeep !== null) {
      body.scrollTop = this.monthKeep * rowHeight;
    }
    this.monthKeep = null;
    this.bodyScroll = body.scrollTop;
    this.monthShown = "";
    this.onMonthScroll(false);
  }

  private renderAgenda(body: HTMLElement, days: string[], events: CalEvent[], feed: FeedEvent[], query: Query, tasks: IndexedTask[]): void {
    const host = this.plugin.host();
    const settings = this.plugin.settings;
    const today = todayISO();
    const year = Number(today.slice(0, 4));
    if (body.clientHeight > 0) body.style.setProperty("--praxis-pane-height", `${body.clientHeight}px`);
    let list: HTMLElement;
    if (Platform.isPhone) {
      list = body.createDiv({ cls: "praxis-cal-agenda" });
      this.renderPhoneOverdue(list, days, tasks, host, today);
    } else {
      // Desktop and tablets (0.7.12): the date picker on the left, the agenda in the middle, and the
      // overdue tasks and deadlines on the right. Two pills above the days show or hide the
      // side columns at any width; until one is clicked they show from 1000px wide.
      const layout = body.createDiv({ cls: "praxis-agenda-layout" });
      const side = layout.createEl("aside", { cls: "praxis-agenda-rail", attr: { "aria-label": "Overdue and deadlines" } });
      const width = body.clientWidth || this.lastWidth;
      this.agendaWide = agendaBand(width);
      const cols = agendaColumns(width, settings.agendaShowPicker, settings.agendaShowSide, { picker: !!settings.agendaNarrowPicker, side: !!settings.agendaNarrowSide });
      layout.toggleClass("is-stacked", cols.stacked);
      layout.toggleClass("has-picker", cols.picker);
      layout.toggleClass("has-side", cols.side);
      body.toggleClass("is-details-shown", !!settings.agendaDetails);
      const picker = layout.createEl("aside", { cls: "praxis-agenda-picker", attr: { "aria-label": "Date picker" } });
      layout.insertBefore(picker, layout.firstChild);
      list = layout.createDiv({ cls: "praxis-cal-agenda" });
      layout.insertBefore(list, side);
      // Deadlines sit under the date picker (0.8.16); with no picker beside the days, on the right.
      const deadlinesLeft = cols.picker && !cols.stacked;
      if (cols.picker) this.renderDatePicker(picker, days, tasks);
      if (deadlinesLeft) this.renderDeadlines(picker, tasks);
      if (cols.side) this.renderAgendaRail(side, tasks, !deadlinesLeft);
      this.renderAgendaPills(list, tasks, today, cols);
    }
    let any = false;

    for (const date of days) {
      // A span appears on its first visible day; a deadline only when the task isn't already listed that day.
      const dayEvents = agendaEventsOn(events, days, date);
      // Highest priority first unless the filter says "sort by"; "group by" adds subheadings.
      const groups = agendaDay(dayEvents, query);
      // Days with tasks are listed, and today always, so there's somewhere to add one.
      const outside = feedEventsOn(feed, days, date);
      if (!groups.length && !outside.length && date !== today) continue;
      any = true;
      this.renderDayCard(list, date, groups, outside, host, year, today);
    }
    if (!any) list.createDiv({ cls: "praxis-empty", text: `Nothing in the next ${days.length === 1 ? "day" : `${days.length} days`}.` });
  }

  /** Phones: overdue tasks (matching the filter), folded behind a "Show N overdue" button while today is in view. */
  private renderPhoneOverdue(list: HTMLElement, days: string[], tasks: IndexedTask[], host: ReturnType<PraxisPlugin["host"]>, today: string): void {
    const settings = this.plugin.settings;
    const inView = days[0] <= today && today <= days[days.length - 1];
    const overdue = inView ? overdueTasks(tasks, today) : [];
    const held = inView ? heldUpTasks(tasks, today) : [];
    if (!overdue.length && !held.length) return;
    const open = settings.agendaShowOverdue;
    const row = list.createDiv({ cls: "praxis-agenda-overdue" });
    // A chip (0.8.15): ticked while the list shows; the label says what's in it.
    const what = [overdue.length ? `${overdue.length} overdue` : "", held.length ? `${held.length} held up` : ""].filter(Boolean).join(" · ");
    const toggle = row.createEl("button", {
      cls: "praxis-agenda-overdue-toggle",
      text: what.charAt(0).toUpperCase() + what.slice(1),
      attr: { "aria-expanded": String(open), "aria-pressed": String(open), "aria-label": `${open ? "Hide" : "Show"} ${what}` },
    });
    toggle.toggleClass("is-active", open);
    chip(toggle, "red");
    toggle.addEventListener("click", () => {
      settings.agendaShowOverdue = !settings.agendaShowOverdue;
      void this.plugin.saveSettings();
      this.render();
    });
    if (open) {
      const card = list.createDiv({ cls: "praxis-cal-agenda-card is-overdue" });
      card.createDiv({ cls: "praxis-group-heading is-level-1 praxis-cal-agenda-day", text: "Overdue" });
      const ul = card.createEl("ul", { cls: "praxis-task-list" });
      for (const t of overdue) renderTask(host, ul, t, this, {});
      if (held.length) {
        card.createDiv({ cls: "praxis-group-heading is-level-1 praxis-cal-agenda-day praxis-held-heading", text: "Held up" });
        const hl = card.createEl("ul", { cls: "praxis-task-list" });
        for (const t of held) renderTask(host, hl, t, this, {});
      }
    }
  }

  /** The two pills above the agenda's days: the overdue column (right) and the date picker (left). */
  private renderAgendaPills(list: HTMLElement, tasks: IndexedTask[], today: string, cols: { picker: boolean; side: boolean; stacked: boolean }): void {
    const settings = this.plugin.settings;
    const row = list.createDiv({ cls: "praxis-agenda-overdue praxis-agenda-pills" });
    const count = overdueTasks(tasks, today).length;
    // Chips (0.8.15): ticked while their column shows. The label names the column; the full
    // "Show/Hide …" is the button's spoken name and tooltip.
    const pill = (cls: string, text: string, open: boolean, flip: () => void) => {
      const spoken = `${open ? "Hide" : "Show"} ${cls === "praxis-pill-overdue" ? `${count ? `${count} ` : ""}overdue` : "date picker"}`;
      const b = row.createEl("button", { cls: `praxis-agenda-overdue-toggle ${cls}`, attr: { "aria-expanded": String(open), "aria-pressed": String(open), "aria-label": spoken, title: spoken } });
      b.createSpan({ text });
      b.toggleClass("is-active", open);
      chip(b, cls === "praxis-pill-overdue" ? "red" : "accent");
      b.addEventListener("click", () => {
        flip();
        void this.plugin.saveSettings();
        this.render();
      });
    };
    // A narrow pane keeps its own choices, so a column switched on there doesn't squeeze a wide one, and back.
    const flipSide = () => (cols.stacked ? (settings.agendaNarrowSide = !cols.side) : (settings.agendaShowSide = !cols.side));
    const flipPicker = () => (cols.stacked ? (settings.agendaNarrowPicker = !cols.picker) : (settings.agendaShowPicker = !cols.picker));
    pill("praxis-pill-overdue", count ? `Overdue · ${count}` : "Overdue", cols.side, flipSide);
    pill("praxis-pill-picker", "Date picker", cols.picker, flipPicker);
  }

  /** One day as a card: its heading (opens the day; + adds a task) and its tasks, grouped. */
  private renderDayCard(list: HTMLElement, date: string, groups: ReturnType<typeof agendaDay>, outside: FeedEvent[], host: ReturnType<PraxisPlugin["host"]>, year: number, today: string): void {
    // Each day is a card.
    const card = list.createDiv({ cls: "praxis-cal-agenda-card" });
    if (date === today) card.addClass("is-today");
    const heading = card.createDiv({ cls: "praxis-group-heading is-level-1 praxis-cal-agenda-day" });
    const dateEl = heading.createSpan({ cls: "praxis-cal-agenda-date" });
    // The day in bold, the date quieter beside it (0.8.16).
    const [name, ...rest] = humanDate(date, year).split(" ");
    dateEl.createSpan({ cls: "praxis-cal-agenda-name", text: date === today ? "Today" : name });
    dateEl.createSpan({ cls: "praxis-cal-agenda-rest", text: ` ${date === today ? `${name} ` : ""}${rest.join(" ")}` });
    dateEl.setAttr("aria-label", "Open this day");
    dateEl.addEventListener("click", () => this.setMode("day", date));
    if (date === today) heading.addClass("is-today");
    const add = heading.createEl("button", { cls: "praxis-agenda-add clickable-icon", attr: { "aria-label": `Add a task on ${humanDate(date, year)}` } });
    setIcon(add, "plus");
    add.addEventListener("click", () => this.plugin.quickAddAt({ date }));
    this.renderFeedRows(card, outside);
    if (!groups.length && !outside.length) card.createDiv({ cls: "praxis-empty is-small", text: "Nothing yet." });
    for (const group of groups) {
      const box = groupBox(card, group.headings);
      if (group.headings.length) box.createDiv({ cls: "praxis-group-heading is-level-2 praxis-cal-agenda-group", text: group.headings.join(" · ") });
      const ul = box.createEl("ul", { cls: "praxis-task-list" });
      for (const e of group.events) {
        if (e.ghost) {
          const li = ul.createEl("li", { cls: "praxis-task praxis-cal-ghost-row has-meta" });
          const colour = this.colourOf(e);
          if (colour) {
            li.addClass("has-project-colour");
            setProjectColour(li, colour);
          }
          const box = li.createEl("input", { type: "checkbox", cls: "task-list-item-checkbox" });
          box.setAttr("aria-label", "Mark this one complete");
          box.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            void this.plugin.toggle(e.task, e.occurrence);
          });
          const body = li.createDiv({ cls: "praxis-task-body" });
          const titleRow = body.createDiv({ cls: "praxis-task-line praxis-task-title-row" });
          titleRow.createSpan({ cls: "praxis-cal-ghost-icon", text: "↻" });
          titleRow.createSpan({ cls: "praxis-task-title", text: e.task.title });
          body.createDiv({ cls: "praxis-task-meta", }).createSpan({ text: `Repeats ${e.task.repeat}` });
          if (e.start !== undefined) {
            const time = e.end !== undefined ? `${showTime(e.start)}–${showTime(e.end % 1440)}` : showTime(e.start);
            li.createDiv({ cls: "praxis-task-side" }).createSpan({ cls: "praxis-chip praxis-date", text: time });
          }
          li.addEventListener("click", (ev) => {
            if (ev.ctrlKey || ev.metaKey) void openAt(this.app, e.task.path, e.task.lineNo, true);
            else this.plugin.editTask(e.task, e.occurrence);
          });
          onMiddleClick(li, () => void openAt(this.app, e.task.path, e.task.lineNo, true), "input");
          li.addEventListener("contextmenu", (ev) => {
            ev.preventDefault();
            showTaskMenu(this.plugin, e.task, ev, { from: "calendar", occurrence: e.occurrence });
          });
          continue;
        }
        renderTask(host, ul, e.task, this, { dayContext: date, deadlineRow: e.kind === "deadline" });
      }
    }
  }

  // ───────────────────────── phones: month with dots, week strip ─────────────────────────

  /** The day picked in the phone month (null: today). It stays picked while the month scrolls. */
  private phoneDay: string | null = null;
  /** The height the phone month's weeks have on screen, above the day panel. */
  private phoneVisible = 0;
  /** The day panel under the phone month (0.8.2), kept between draws, and whether it's pulled up. */
  private sheetEl: HTMLElement | null = null;
  private sheetOpen = false;
  /** The panel is open half way (0.8.11): the weeks above stay in view. */
  private sheetHalf = false;
  /** What the day panel lists from: the tasks and query of the last draw. */
  private phoneTasks: IndexedTask[] = [];
  private phoneQuery: Query | null = null;

  private phoneSelected(): string {
    return this.phoneDay ?? todayISO();
  }

  /**
   * The month on a phone. 0.8.1: each task a chip with its title in the project's colour, as in
   * Google Calendar; tasks over several days span their days; "+N" when a day is full.
   * 0.8.2: the weeks scroll endlessly, five to a screen, and a month starts on the week holding its
   * 1st (the week after, when the 1st is a weekend). The picked day's tasks are in a panel at the
   * bottom that peeks out and pulls up over the weeks. A tap picks a day; a second tap opens the panel.
   */
  private renderPhoneMonth(body: HTMLElement, days: string[], events: CalEvent[], feed: FeedEvent[], query: Query, tasks: IndexedTask[]): void {
    const today = todayISO();
    const picked = this.phoneSelected();
    this.phoneTasks = tasks;
    this.phoneQuery = query;

    // Room for Obsidian's bottom bar, then the panel's peek; five weeks fill the rest.
    const bottom = this.phoneBottom();
    this.contentEl.style.setProperty("--praxis-sheet-bottom", `${bottom}px`);
    this.contentEl.style.setProperty("--praxis-sheet-peek", `${SHEET_PEEK}px`);
    const height = body.clientHeight || 600;
    this.phoneVisible = Math.max(5 * 56, height - PHONE_HEAD - bottom - SHEET_PEEK);
    const rowHeight = Math.floor(this.phoneVisible / CalendarView.MONTH_ROWS);
    this.monthRow = rowHeight;
    // As many chip lanes as the row has room for, under the day number and above "+N".
    const lanes = Math.max(1, Math.min(PHONE_LANES, Math.floor((rowHeight - 24 - 16) / 19)));
    const { chips, hidden } = phoneMonthChips<AnyItem>(days, [...events, ...feed], lanes);
    const weeks = days.length / 7;
    const month = this.anchor.slice(0, 7);

    const head = body.createDiv({ cls: "praxis-phone-month-head" });
    for (const name of weekOrder(["S", "M", "T", "W", "T", "F", "S"])) head.createDiv({ cls: "praxis-phone-month-wd", text: name });
    const grid = body.createDiv({ cls: "praxis-phone-month has-titles is-endless" });
    grid.style.setProperty("--praxis-phone-lanes", String(lanes));
    grid.style.gridTemplateRows = `repeat(${weeks}, ${rowHeight}px)`;
    this.monthCells = [];
    days.forEach((date, i) => {
      const cell = grid.createEl("button", { cls: "praxis-phone-day", attr: { "data-date": date } });
      cell.style.gridArea = `${Math.floor(i / 7) + 1} / ${(i % 7) + 1}`;
      if (date.slice(0, 7) !== month) cell.addClass("is-other-month");
      if (date === today) cell.addClass("is-today");
      if (date === picked) cell.addClass("is-selected");
      const col = i % 7;
      if (days.slice(i - col, i - col + 7).includes(today)) cell.addClass("is-this-week");
      if (col === 0) cell.addClass("is-week-start");
      if (col === 6) cell.addClass("is-week-end");
      if (isWeekend(date)) cell.addClass("is-weekend");
      const num = cell.createSpan({ cls: "praxis-phone-day-num", text: String(Number(date.slice(8))) });
      // The 1st names its month, so the months are easy to tell apart while scrolling.
      if (date.endsWith("-01")) {
        num.addClass("is-first");
        num.setText(`1 ${MONTH_SHORT[Number(date.slice(5, 7)) - 1]}`);
      }
      const more = hidden.get(date) ?? 0;
      if (more) cell.createSpan({ cls: "praxis-phone-more", text: `+${more}` });
      cell.setAttr("aria-label", humanDate(date, Number(today.slice(0, 4))));
      cell.addEventListener("click", () => {
        if (date === this.phoneSelected()) this.setSheet(!this.sheetOpen);
        else this.pickPhoneDay(date);
      });
      this.monthCells.push({ date, el: cell });
    });
    for (const c of chips) {
      const e = c.event;
      const chip = grid.createDiv({ cls: "praxis-phone-chip", attr: { "aria-hidden": "true", "data-key": e.key, "data-date": e.date } });
      chip.style.gridArea = `${c.row + 1} / ${c.col + 1} / auto / span ${c.span}`;
      chip.style.setProperty("--praxis-lane", String(c.lane));
      const colour = isFeedEvent(e) ? undefined : this.colourOf(e);
      if (colour) setProjectColour(chip, colour, "--praxis-event-colour");
      chip.toggleClass("is-start", c.startsHere);
      chip.toggleClass("is-end", c.endsHere);
      chip.toggleClass("is-span", c.span > 1 || !c.startsHere || !c.endsHere);
      if (isFeedEvent(e)) {
        chip.addClass("is-feed");
        chip.style.setProperty("--praxis-event-colour", this.feedColour(e));
        chip.createSpan({ cls: "praxis-phone-chip-text", text: e.title });
        continue;
      }
      if (e.closed) chip.addClass("is-done");
      if (e.ghost) chip.addClass("is-ghost");
      if (e.kind === "deadline") chip.addClass("is-deadline");
      chip.createSpan({ cls: "praxis-phone-chip-text", text: e.task.title || "(untitled)" });
    }

    this.buildSheet();
    this.fillSheet();
    // The bar may not be laid out yet on the first draw: measure again once it is, and redraw if it moved.
    if (!this.bottomChecked) {
      this.bottomChecked = true;
      window.requestAnimationFrame(() => {
        if (this.mode === "month" && Math.abs(this.phoneBottom() - bottom) > 4) this.render();
      });
    }

    // Put the scroll where it belongs: a date asked for, or the same weeks as before the redraw.
    if (this.monthTarget) {
      body.scrollTop = topWeekFor(days[0], this.monthTarget, CalendarView.MONTH_ROWS, true) * rowHeight;
      this.monthTarget = null;
    } else if (this.monthKeep !== null) {
      body.scrollTop = this.monthKeep * rowHeight;
    }
    this.monthKeep = null;
    this.bodyScroll = body.scrollTop;
    this.monthShown = "";
    this.onMonthScroll(false);
  }

  /** Picks a day in the phone month without redrawing the weeks, and shows it in the panel. */
  private pickPhoneDay(date: string): void {
    this.phoneDay = date;
    for (const c of this.monthCells) c.el.toggleClass("is-selected", c.date === date);
    this.fillSheet();
    if (this.sheetOpen) this.onMonthScroll(false);
  }

  /**
   * How far Obsidian's bottom bar reaches up into the view, in pixels. 0.8.3: the bar no longer has
   * to reach the view's bottom edge (on Android it sits above the gesture strip), and when no bar
   * can be found but the view runs to the bottom of the screen, room is kept for one anyway.
   */
  private phoneBottom(): number {
    const view = this.contentEl.getBoundingClientRect();
    const doc = this.contentEl.ownerDocument;
    const screen = window.innerHeight || doc.documentElement.clientHeight || view.bottom;
    let overlap = 0;
    for (const bar of Array.from(doc.querySelectorAll<HTMLElement>(".mobile-navbar, .mobile-navbar-actions"))) {
      const r = bar.getBoundingClientRect();
      if (r.height <= 0 || r.width <= 0) continue;
      // A bar in the lower half of the view, overlapping it.
      if (r.top < view.bottom && r.top > view.top + view.height / 2) overlap = Math.max(overlap, view.bottom - r.top);
    }
    if (!overlap && view.bottom >= screen - 4) overlap = PHONE_BAR_MIN;
    return Math.max(0, Math.round(overlap));
  }

  /** The day panel: a grip that peeks out under the weeks, and the day's tasks when pulled up. */
  private buildSheet(): void {
    if (this.sheetEl?.isConnected) return;
    const root = this.contentEl;
    root.addClass("has-phone-sheet");
    const clip = root.createDiv({ cls: "praxis-phone-sheet-clip" });
    const sheet = clip.createDiv({ cls: "praxis-phone-sheet" });
    const grip = sheet.createEl("button", { cls: "praxis-phone-sheet-grip", attr: { type: "button" } });
    grip.createSpan({ cls: "praxis-phone-sheet-handle", attr: { "aria-hidden": "true" } });
    const line = grip.createSpan({ cls: "praxis-phone-sheet-line" });
    line.createSpan({ cls: "praxis-phone-sheet-title" });
    line.createSpan({ cls: "praxis-phone-sheet-count" });
    sheet.createDiv({ cls: "praxis-phone-sheet-body" });
    this.sheetEl = sheet;
    this.dragSheet(sheet, grip);
    this.setSheet(this.sheetOpen);
  }

  private dropSheet(): void {
    if (!this.sheetEl) return;
    this.sheetEl.parentElement?.remove();
    this.sheetEl = null;
    this.contentEl.removeClass("has-phone-sheet", "has-sheet-open");
  }

  private setSheet(open: boolean, half = false): void {
    this.sheetOpen = open;
    this.sheetHalf = open && half;
    const sheet = this.sheetEl;
    if (!sheet) return;
    sheet.style.transform = this.sheetHalf ? `translateY(${Math.round(this.sheetTravel() / 2)}px)` : "";
    sheet.toggleClass("is-open", open);
    sheet.toggleClass("is-half", this.sheetHalf);
    // Half open, the bottom of the list is below the screen: room so it can still scroll into view.
    sheet.style.setProperty("--praxis-sheet-half", this.sheetHalf ? `${Math.round(this.sheetTravel() / 2)}px` : "0px");
    this.contentEl.toggleClass("has-sheet-open", open);
    // Opening brings the picked day's week to the top, so it stays in view above the panel.
    if (open && this.monthStart && this.monthRow) {
      const y = weekIndex(this.monthStart, this.phoneSelected()) * this.monthRow;
      if (y < this.bodyEl.scrollTop || y > this.bodyEl.scrollTop + this.monthRow) {
        if (typeof this.bodyEl.scrollTo === "function") this.bodyEl.scrollTo({ top: y, behavior: "smooth" });
        else this.bodyEl.scrollTop = y;
      }
    }
    if (this.monthRow) this.onMonthScroll(false);
    const grip = sheet.querySelector(".praxis-phone-sheet-grip");
    grip?.setAttr("aria-expanded", String(open));
    grip?.setAttr("aria-label", open ? "Pull down the day's tasks" : "Pull up the day's tasks");
  }

  /** How far the panel moves between closed and open. The panel runs on behind Obsidian's bar (0.8.5). */
  private sheetTravel(): number {
    const sheet = this.sheetEl;
    if (!sheet) return 1;
    return Math.max(1, sheet.offsetHeight - SHEET_PEEK - (parseFloat(this.contentEl.style.getPropertyValue("--praxis-sheet-bottom")) || 0));
  }

  /**
   * Drag the grip up or down to open or close the panel; a tap toggles it. Since 0.8.11 it also
   * stops half way: a drag ends at whichever of closed, half and open is nearest.
   */
  private dragSheet(sheet: HTMLElement, grip: HTMLElement): void {
    let startY = 0;
    let moved = 0;
    let dragging = false;
    const travel = () => this.sheetTravel();
    const at = () => (this.sheetOpen ? (this.sheetHalf ? travel() / 2 : 0) : travel());
    grip.addEventListener("pointerdown", (e) => {
      dragging = true;
      startY = e.clientY;
      moved = 0;
      sheet.addClass("is-dragging");
      try {
        grip.setPointerCapture(e.pointerId);
      } catch {
        // Not every pointer can be captured; the drag still works over the grip.
      }
    });
    grip.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      moved = e.clientY - startY;
      const y = Math.min(travel(), Math.max(0, at() + moved));
      sheet.style.transform = `translateY(${y}px)`;
    });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      sheet.removeClass("is-dragging");
      if (Math.abs(moved) < 8) {
        this.setSheet(!this.sheetOpen);
        return;
      }
      const y = Math.min(travel(), Math.max(0, at() + moved));
      const stops = [0, travel() / 2, travel()];
      const near = stops.reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a));
      this.setSheet(near < travel(), near > 0 && near < travel());
    };
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", end);
    // 0.8.3: Obsidian takes a downward swipe as its pull-down gesture (the command palette by
    // default). Touches on the panel stay with the panel.
    for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"]) {
      sheet.addEventListener(type, (e) => e.stopPropagation());
    }
    grip.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
    // Swiping down on the list when it's scrolled to the top pulls the panel down too.
    const list = sheet.querySelector<HTMLElement>(".praxis-phone-sheet-body");
    if (list) {
      let from: number | null = null;
      let dy = 0;
      list.addEventListener("touchstart", (e) => {
        from = this.sheetOpen && list.scrollTop <= 0 ? e.touches[0].clientY : null;
        dy = 0;
      }, { passive: true });
      list.addEventListener("touchmove", (e) => {
        if (from === null) return;
        dy = e.touches[0].clientY - from;
        if (dy <= 0) {
          // Scrolling up the list as usual.
          if (dy < -8) from = null;
          return;
        }
        e.preventDefault();
        sheet.addClass("is-dragging");
        sheet.style.transform = `translateY(${Math.min(travel(), at() + dy)}px)`;
      }, { passive: false });
      const done = () => {
        if (from === null) return;
        from = null;
        sheet.removeClass("is-dragging");
        // A short swipe down from fully open stops half way; a longer one closes.
        if (dy < 60) this.setSheet(true, this.sheetHalf);
        else if (!this.sheetHalf && dy < travel() / 2 + 60) this.setSheet(true, true);
        else this.setSheet(false);
      };
      list.addEventListener("touchend", done);
      list.addEventListener("touchcancel", done);
    }
    // A click without a pointer (keyboard) toggles too.
    grip.addEventListener("click", (e) => {
      if (e.detail === 0) this.setSheet(!this.sheetOpen);
    });
  }

  /** Lists the picked day's tasks in the panel, and names the day on the grip. */
  private fillSheet(): void {
    const sheet = this.sheetEl;
    const query = this.phoneQuery;
    if (!sheet || !query) return;
    const host = this.plugin.host();
    const today = todayISO();
    const year = Number(today.slice(0, 4));
    const date = this.phoneSelected();
    const all = buildEvents(this.phoneTasks, date, date, { showDone: this.plugin.settings.calendarShowDone });
    // A deadline on a day the task is planned anyway is listed once.
    const events = all.filter((e) => e.kind !== "deadline" || !all.some((x) => x !== e && x.task === e.task));
    const open = events.filter((e) => !e.closed).length;
    const outside = feedEventsOn(this.feedEvents(date, date), [date], date);
    const counts = [
      events.length ? `${open} ${open === 1 ? "task" : "tasks"}${events.length > open ? `, ${events.length - open} done` : ""}` : "",
      outside.length ? `${outside.length} ${outside.length === 1 ? "event" : "events"}` : "",
    ].filter(Boolean);
    sheet.querySelector(".praxis-phone-sheet-title")?.setText(date === today ? `Today, ${humanDate(date, year)}` : humanDate(date, year));
    sheet.querySelector(".praxis-phone-sheet-count")?.setText(counts.join(" · ") || "Nothing planned");
    const body = sheet.querySelector<HTMLElement>(".praxis-phone-sheet-body");
    if (!body) return;
    body.empty();
    const under = body.createDiv({ cls: "praxis-cal-agenda praxis-phone-month-day" });
    this.renderDayCard(under, date, agendaDay(events, query), outside, host, year, today);
  }

  /** The day view on a phone: the week's days in a strip above, with a dot on days that have tasks. */
  private renderWeekStrip(body: HTMLElement): void {
    const week = rangeFor("week", this.anchor);
    const today = todayISO();
    body.addClass("has-week-strip");
    const strip = body.createDiv({ cls: "praxis-week-strip" });
    week.days.forEach((date) => {
      const b = strip.createEl("button", { cls: "praxis-week-strip-day", attr: { "data-date": date, "aria-label": humanDate(date, Number(today.slice(0, 4))) } });
      if (date === today) b.addClass("is-today");
      if (date === this.anchor) b.addClass("is-selected");
      b.createSpan({ cls: "praxis-week-strip-name", text: DAY_NAMES[weekday(date)] });
      b.createSpan({ cls: "praxis-week-strip-num", text: String(Number(date.slice(8))) });
      b.addEventListener("click", () => date !== this.anchor && this.go(date));
    });
  }

  /** The agenda's date picker (left column): a small month. */
  private renderDatePicker(rail: HTMLElement, days: string[], tasks: IndexedTask[]): void {
    const today = todayISO();
    const year = Number(today.slice(0, 4));
    const inRange = new Set(days);

    // A small month: the agenda's days shaded, a dot on days with something on; a click starts the agenda there.
    const month = this.railMonth ?? startOfMonth(days[0]);
    const cal = rail.createDiv({ cls: "praxis-rail-card praxis-mini-month" });
    const head = cal.createDiv({ cls: "praxis-mini-month-head" });
    head.createSpan({ cls: "praxis-mini-month-title", text: `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}` });
    const move = (by: number) => {
      const d = new Date(`${month}T12:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() + by);
      this.railMonth = d.toISOString().slice(0, 10);
      this.render();
    };
    for (const [icon, label, by] of [["chevron-left", "Previous month", -1], ["chevron-right", "Next month", 1]] as const) {
      const b = head.createEl("button", { cls: "clickable-icon praxis-mini-month-nav", attr: { "aria-label": label } });
      setIcon(b, icon);
      b.addEventListener("click", () => move(by));
    }
    const busy = new Set<string>();
    for (const t of tasks) {
      if (t.status === "done" || t.status === "cancelled") continue;
      if (t.scheduled) busy.add(t.scheduled.date);
      if (t.deadline) busy.add(t.deadline.date);
    }
    const grid = cal.createDiv({ cls: "praxis-mini-month-grid", attr: { role: "grid" } });
    for (const w of weekOrder(["S", "M", "T", "W", "T", "F", "S"])) grid.createSpan({ cls: "praxis-mini-month-weekday", text: w, attr: { "aria-hidden": "true" } });
    for (const date of miniMonthDays(month)) {
      const b = grid.createEl("button", { cls: "praxis-mini-day", text: String(Number(date.slice(8))), attr: { "aria-label": humanDate(date, year), "data-date": date } });
      if (date.slice(0, 7) !== month.slice(0, 7)) b.addClass("is-other-month");
      if (inRange.has(date)) b.addClass("is-in-range");
      if (date === today) b.addClass("is-today");
      if (busy.has(date)) b.addClass("has-tasks");
      b.addEventListener("click", () => {
        this.railMonth = null;
        this.go(date);
      });
    }

  }

  /** Deadlines coming up: under the date picker, or in the right-hand column when that's hidden. */
  private renderDeadlines(rail: HTMLElement, tasks: IndexedTask[]): void {
    // The next two weeks: easy to miss when the work is planned on another day.
    this.railList(rail, this.plugin.host(), "deadlines", "Deadlines coming up", deadlinesSoon(tasks, todayISO(), 14), "No deadlines in the next two weeks.");
  }

  private renderAgendaRail(rail: HTMLElement, tasks: IndexedTask[], withDeadlines: boolean): void {
    const host = this.plugin.host();
    const today = todayISO();
    // Overdue, always to hand here (no button to open it).
    const overdue = overdueTasks(tasks, today);
    this.railList(rail, host, "overdue", "Overdue", overdue, "Nothing overdue.");
    // Sequences (0.8.11): steps whose day has come but are stuck behind an earlier step.
    const held = heldUpTasks(tasks, today);
    if (held.length) this.railList(rail, host, "held", "Held up", held, "");
    if (withDeadlines) this.renderDeadlines(rail, tasks);
    // Reminders coming up (0.8.11): open tasks with a reminder, by when the task is.
    const reminding = tasks
      .filter((t) => t.reminders?.length && t.status !== "done" && t.status !== "cancelled" && t.step?.state !== "waiting" && (t.scheduled?.endDate ?? t.scheduled?.date ?? t.deadline?.date ?? today) >= today)
      .sort((a, b) => (a.scheduled?.date ?? a.deadline?.date ?? "9999").localeCompare(b.scheduled?.date ?? b.deadline?.date ?? "9999"));
    if (reminding.length) this.railList(rail, host, "reminders", "Reminders", reminding, "");
    // Steps waiting on an earlier one, with when they're expected.
    const waiting = tasks.filter((t) => t.step?.state === "waiting" && t.status !== "done" && t.status !== "cancelled" && !heldUpTasks([t], today).length);
    if (waiting.length) this.railList(rail, host, "waiting", "Waiting", waiting, "");
  }

  /** A titled list in the side panel, showing the first few rows until "Show all" is clicked. */
  private railList(rail: HTMLElement, host: ReturnType<PraxisPlugin["host"]>, key: string, title: string, items: IndexedTask[], empty: string): void {
    const FIRST = 6;
    const card = rail.createDiv({ cls: `praxis-rail-card praxis-rail-${key}` });
    // The heading folds the section away; the choice is remembered.
    const settings = this.plugin.settings;
    const folded = (settings.agendaRailFolded ?? []).includes(key);
    card.toggleClass("is-folded", folded);
    const head = card.createEl("button", { cls: "praxis-rail-head", attr: { "aria-expanded": String(!folded), "aria-label": `${folded ? "Show" : "Hide"} ${title.toLowerCase()}` } });
    setIcon(head.createSpan({ cls: "praxis-rail-fold" }), "chevron-down");
    head.createSpan({ cls: "praxis-rail-title", text: title });
    if (items.length) head.createSpan({ cls: "praxis-rail-count", text: String(items.length) });
    head.addEventListener("click", () => {
      const now = new Set(settings.agendaRailFolded ?? []);
      if (folded) now.delete(key);
      else now.add(key);
      settings.agendaRailFolded = [...now];
      void this.plugin.saveSettings();
      this.render();
    });
    if (folded) return;
    if (!items.length) {
      card.createDiv({ cls: "praxis-empty is-small", text: empty });
      return;
    }
    const open = this.railOpen.has(key);
    const ul = card.createEl("ul", { cls: "praxis-task-list" });
    for (const t of open ? items : items.slice(0, FIRST)) renderTask(host, ul, t, this, { deadlineRow: key === "deadlines" });
    if (items.length > FIRST) {
      const more = card.createEl("button", { cls: "praxis-rail-more", text: open ? "Show fewer" : `Show all ${items.length}` });
      more.addEventListener("click", () => {
        if (open) this.railOpen.delete(key);
        else this.railOpen.add(key);
        this.render();
      });
    }
  }

  // ───────────────────────── interaction ─────────────────────────

  private minutesAt(col: HTMLElement, clientY: number): number {
    const rect = col.getBoundingClientRect();
    return Math.max(0, Math.min(24 * 60, ((clientY - rect.top) / this.hourHeight) * 60));
  }

  private columnAt(cols: { date: string; el: HTMLElement }[], x: number, y?: number) {
    // Time-grid columns are taller than the visible area; ignore the parts scrolled out of view.
    if (cols === this.dayColumns && y !== undefined && this.scrollEl) {
      const v = this.scrollEl.getBoundingClientRect();
      if (y < v.top || y >= v.bottom) return undefined;
    }
    return cols.find(({ el }) => {
      const r = el.getBoundingClientRect();
      return x >= r.left && x < r.right && (y === undefined || (y >= r.top && y < r.bottom));
    });
  }

  /** Click opens the editor (Ctrl/Cmd-click opens the note); on desktop, dragging moves. */
  private bindItem(el: HTMLElement, e: CalEvent, kind: DragKind): void {
    el.addEventListener("click", (ev) => {
      if ((ev.target as HTMLElement).closest("input")) return;
      ev.stopPropagation();
      if (this.suppressClick) {
        this.suppressClick = false;
        return;
      }
      if (ev.ctrlKey || ev.metaKey) void openAt(this.app, e.task.path, e.task.lineNo, true);
      else this.plugin.editTask(e.task, e.occurrence);
    });
    el.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      showTaskMenu(this.plugin, e.task, ev, { from: "calendar", deadline: e.kind === "deadline", occurrence: e.occurrence });
    });
    // Middle-click opens the task's note in a new tab, like Ctrl/Cmd-click.
    onMiddleClick(el, () => void openAt(this.app, e.task.path, e.task.lineNo, true));
    if (this.canDrag) el.addEventListener("pointerdown", (ev) => this.startDrag(ev, kind, e, el));
  }

  private startDrag(ev: PointerEvent, kind: DragKind, event?: CalEvent, el?: HTMLElement, date?: string): void {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    this.suppressClick = false;
    const state: DragState = { kind, event, el, x0: ev.clientX, y0: ev.clientY, started: false, date, ctrl: ev.ctrlKey || ev.metaKey };
    if (kind === "move" && event && el) {
      const col = el.parentElement!;
      state.grab = this.minutesAt(col, ev.clientY) - event.start!;
    }
    if (kind === "create" && el) state.startMinutes = this.minutesAt(el, ev.clientY);
    if (kind === "month") state.grabDate = this.columnAt(this.monthCells, ev.clientX, ev.clientY)?.date;
    this.drag = state;
  }

  private onPointerMove(ev: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    if (!d.started) {
      if (Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < DRAG_THRESHOLD) return;
      d.started = true;
      if (d.kind === "span" && d.el) d.baseWidth = d.el.getBoundingClientRect().width;
      this.contentEl.addClass("is-dragging");
      if (d.el && d.kind !== "create") d.el.addClass("is-being-dragged");
    }
    ev.preventDefault();
    switch (d.kind) {
      case "move":
        this.previewMove(d, ev);
        break;
      case "resize":
        this.previewResize(d, ev);
        break;
      case "create":
        this.previewCreate(d, ev);
        break;
      case "create-span":
      case "create-month":
        this.previewCreateSpan(d, ev);
        break;
      case "allday":
      case "span":
      case "span-start":
        this.previewAllday(d, ev);
        break;
      case "month":
      case "month-end":
      case "month-start":
        this.previewMonth(d, ev);
        break;
    }
  }

  private previewMove(d: DragState, ev: PointerEvent): void {
    const e = d.event!;
    const block = d.el!;
    const allday = this.columnAt(this.alldayColumns, ev.clientX, ev.clientY);
    if (allday) {
      d.target = { date: allday.date, allday: true };
      this.highlight(allday.el);
      block.addClass("is-hidden-while-dragging");
      return;
    }
    this.highlight(null);
    block.removeClass("is-hidden-while-dragging");
    const col = this.columnAt(this.dayColumns, ev.clientX);
    if (!col) return;
    if (block.parentElement !== col.el) col.el.appendChild(block);
    const length = e.end! - e.start!;
    const start = Math.max(0, Math.min(24 * 60 - length, snap(this.minutesAt(col.el, ev.clientY) - (d.grab ?? 0))));
    block.style.top = `${(start / 60) * this.hourHeight}px`;
    // Its own place in the column gives way to the whole width (see .is-lifted).
    block.style.removeProperty("left");
    block.style.removeProperty("width");
    block.addClass("is-lifted");
    d.target = { date: col.date, minutes: start };
    this.setTimeLabel(block, start, start + length);
  }

  private previewResize(d: DragState, ev: PointerEvent): void {
    const e = d.event!;
    const block = d.el!;
    const end = Math.max(e.start! + 15, Math.min(24 * 60, snap(this.minutesAt(block.parentElement!, ev.clientY))));
    block.style.height = `${((end - e.start!) / 60) * this.hourHeight - 2}px`;
    d.target = { date: e.date, minutes: end };
    this.setTimeLabel(block, e.start!, end);
  }

  private previewCreate(d: DragState, ev: PointerEvent): void {
    const col = d.el!;
    if (!d.preview) d.preview = col.createDiv({ cls: "praxis-cal-selection" });
    const a = snap(d.startMinutes!);
    const b = snap(this.minutesAt(col, ev.clientY));
    const start = Math.min(a, b);
    const end = Math.max(Math.max(a, b), start + 15);
    d.preview.style.top = `${(start / 60) * this.hourHeight}px`;
    d.preview.style.height = `${((end - start) / 60) * this.hourHeight}px`;
    d.preview.setText(`${showTime(start)}–${showTime(end % 1440)}`);
    d.target = { date: d.date!, minutes: end };
  }

  /** Lights up the days from where the drag began to the day under the pointer. */
  private previewCreateSpan(d: DragState, ev: PointerEvent): void {
    const month = d.kind === "create-month";
    const cells = month ? this.monthCells : this.alldayColumns;
    const cell = month ? this.columnAt(cells, ev.clientX, ev.clientY) : this.columnAt(cells, ev.clientX);
    if (!cell) return;
    const span = newSpan(d.date!, cell.date);
    this.contentEl.querySelectorAll(".is-drop-target").forEach((x) => x.removeClass("is-drop-target"));
    for (const c of cells) if (c.date >= span.date && c.date <= (span.endDate ?? span.date)) c.el.addClass("is-drop-target");
    d.target = { date: cell.date };
  }

  private previewAllday(d: DragState, ev: PointerEvent): void {
    const e = d.event!;
    const chip = d.el!;
    const grid = d.kind === "allday" && e.kind === "allday" && e.endDate === e.date ? this.columnAt(this.dayColumns, ev.clientX, ev.clientY) : undefined;
    if (grid) {
      // Show the hour the task will take, not the whole day.
      const start = Math.max(0, Math.min(23 * 60, snap(this.minutesAt(grid.el, ev.clientY))));
      d.target = { date: grid.date, minutes: start };
      this.highlight(null);
      if (!d.preview) d.preview = grid.el.createDiv({ cls: "praxis-cal-selection is-drop-slot" });
      if (d.preview.parentElement !== grid.el) grid.el.appendChild(d.preview);
      d.preview.style.top = `${(start / 60) * this.hourHeight}px`;
      d.preview.style.height = `${this.hourHeight}px`;
      d.preview.setText(`${showTime(start)}–${showTime((start + 60) % 1440)}`);
      chip.style.removeProperty("transform");
      return;
    }
    this.highlight(null);
    d.preview?.remove();
    d.preview = undefined;
    const col = this.columnAt(this.alldayColumns, ev.clientX);
    if (!col) return;
    const width = this.alldayColumns[0].el.getBoundingClientRect().width;
    const fromIndex = this.alldayColumns.findIndex((c) => c.date === (d.kind === "span" ? e.endDate : e.date));
    const toIndex = this.alldayColumns.indexOf(col);
    if (d.kind === "span-start") {
      const n = this.alldayColumns.length;
      const lastDate = e.endDate;
      const endIndex = this.alldayColumns.findIndex((c) => c.date === lastDate);
      const last = endIndex < 0 ? n - 1 : endIndex;
      const first = Math.min(toIndex, last);
      chip.style.left = `calc(${(first / n) * 100}% + 2px)`;
      chip.style.width = `calc(${((last - first + 1) / n) * 100}% - 4px)`;
    } else if (d.kind === "span") {
      const base = d.baseWidth ?? chip.getBoundingClientRect().width;
      chip.style.width = `${Math.max(width - 4, base + (toIndex - fromIndex) * width)}px`;
    } else {
      chip.style.transform = `translateX(${(toIndex - (fromIndex < 0 ? 0 : fromIndex)) * width}px)`;
    }
    d.target = { date: col.date, allday: true };
  }

  private previewMonth(d: DragState, ev: PointerEvent): void {
    const cell = this.columnAt(this.monthCells, ev.clientX, ev.clientY);
    if (!cell) return;
    const e = d.event!;
    // Light up every day the item would cover.
    let from = cell.date;
    let to = cell.date;
    if (d.kind === "month") {
      const shift = d.grabDate ? daysBetween(d.grabDate, cell.date) : daysBetween(e.date, cell.date);
      from = addDays(e.date, shift);
      to = addDays(e.endDate, shift);
    } else if (d.kind === "month-end") {
      from = e.date;
      to = cell.date < e.date ? e.date : cell.date;
    } else if (d.kind === "month-start") {
      from = cell.date > e.endDate ? e.endDate : cell.date;
      to = e.endDate;
    }
    this.contentEl.querySelectorAll(".is-drop-target").forEach((x) => x.removeClass("is-drop-target"));
    for (const c of this.monthCells) if (c.date >= from && c.date <= to) c.el.addClass("is-drop-target");
    d.target = { date: cell.date };
  }

  private setTimeLabel(block: HTMLElement, start: number, end: number): void {
    block.removeClass("has-no-time");
    let label = block.querySelector(".praxis-cal-time");
    if (!label) label = block.createDiv({ cls: "praxis-cal-time" });
    label.textContent = `${showTime(start)}–${showTime(end % 1440)}`;
  }

  private highlight(el: HTMLElement | null): void {
    this.contentEl.querySelectorAll(".is-drop-target").forEach((x) => x.removeClass("is-drop-target"));
    el?.addClass("is-drop-target");
  }

  /** The month scrolls by itself while a drag is near its top or bottom edge (0.8.12). */
  private startAutoScroll(): void {
    if (this.autoScrollFrame || !this.lastPointer || this.monthEdgeStep(this.lastPointer) === 0) return;
    this.autoScrollFrame = window.requestAnimationFrame(() => this.autoScrollStep());
  }

  private autoScrollStep(): void {
    this.autoScrollFrame = 0;
    const ev = this.lastPointer;
    if (!ev || !this.drag?.started || !MONTH_DRAGS.has(this.drag.kind)) return;
    const dy = this.monthEdgeStep(ev);
    if (!dy) return;
    this.bodyEl.scrollTop += dy;
    // The pointer hasn't moved but the days under it have: update the drag as if it had.
    this.onPointerMove(ev);
    this.autoScrollFrame = window.requestAnimationFrame(() => this.autoScrollStep());
  }

  private stopAutoScroll(): void {
    if (this.autoScrollFrame) window.cancelAnimationFrame(this.autoScrollFrame);
    this.autoScrollFrame = 0;
    this.lastPointer = null;
  }

  /** Under the sticky weekday row at the top; the pane's bottom edge below. */
  private monthEdgeStep(ev: PointerEvent): number {
    const body = this.bodyEl;
    if (!body.hasClass("is-month") || body.clientHeight === 0) return 0;
    const r = body.getBoundingClientRect();
    return edgeScrollStep(ev.clientY, r.top + 26, r.bottom, body.scrollTop, body.scrollHeight - body.clientHeight);
  }

  private cancelDrag(): void {
    this.stopAutoScroll();
    this.drag = null;
    this.contentEl.removeClass("is-dragging");
    this.render();
  }

  private onPointerUp(ev: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.contentEl.removeClass("is-dragging");
    this.highlight(null);
    if (!d.started) {
      // A plain click on empty time creates a one-hour task there.
      if (d.kind === "create") {
        const m = d.startMinutes!;
        this.plugin.quickAddAt(newTimed(d.date!, Math.floor(m / 30) * 30, Math.floor(m / 30) * 30));
      }
      return;
    }
    d.preview?.remove();
    this.suppressClick = true;
    const t = d.target;
    const e = d.event;
    if (!t) {
      this.render();
      return;
    }
    let patch: TaskPatch | undefined;
    switch (d.kind) {
      case "move":
        patch = { scheduled: t.allday ? timedToAllDay(e!, t.date) : moveTimed(e!, t.date, t.minutes!) };
        break;
      case "resize":
        patch = { scheduled: resizeTimed(e!, t.minutes!) };
        break;
      case "create": {
        const a = d.startMinutes!;
        this.render();
        this.plugin.quickAddAt(newTimed(d.date!, a, t.minutes!));
        return;
      }
      case "create-span":
      case "create-month":
        this.plugin.quickAddAt(newSpan(d.date!, t.date));
        return;
      case "allday":
        if (e!.kind === "deadline") patch = { deadline: moveDeadline(e!, t.date) };
        else if (t.minutes !== undefined) patch = { scheduled: allDayToTimed(e!, t.date, t.minutes) };
        else patch = { scheduled: moveAllDay(e!, t.date) };
        break;
      case "span":
      case "month-end":
        patch = { scheduled: resizeSpan(e!, t.date) };
        break;
      case "span-start":
      case "month-start":
        patch = { scheduled: resizeSpanStart(e!, t.date) };
        break;
      case "month": {
        // Moves by the number of days between where it was grabbed and where it was dropped.
        const shift = d.grabDate ? daysBetween(d.grabDate, t.date) : daysBetween(e!.date, t.date);
        if (!shift) break;
        const to = addDays(e!.date, shift);
        if (e!.kind === "deadline") patch = { deadline: moveDeadline(e!, to) };
        else if (e!.kind === "timed") patch = { scheduled: { ...e!.task.scheduled!, date: to } };
        else patch = { scheduled: moveAllDay(e!, to) };
        break;
      }
    }
    if (patch) void this.plugin.reschedule(e!.task, patch, e!.occurrence).then(() => this.render());
    else this.render();
  }
}

export type { Schedule, IndexedTask };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Saturday or Sunday, whichever day the week starts on. */
function isWeekend(date: string): boolean {
  const day = weekday(date);
  return day === 0 || day === 6;
}
