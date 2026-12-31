import { App, getIcon, Menu, Platform, setIcon, WorkspaceLeaf } from "obsidian";
import type PraxisPlugin from "../main";
import { besidePlus, FAB } from "./besidePlus";
import { SWIPE, swipeStep } from "./swipe";
import { PageKind, pageIcon } from "./pageIcons";
import { segmented, Tone, toneColour } from "./controls";

export type MainView = "calendar" | "timeline" | "projects";

export interface ScaleButton {
  label: string;
  active: boolean;
  title?: string;
  /** What the button says in a narrow window, e.g. "7" for Week. */
  short?: string;
  /** Or an icon instead, in a narrow window. */
  icon?: string;
  /** A calendar page drawn before the label, and alone in a narrow window (0.8.11). */
  page?: PageKind;
  onClick: () => void;
}

export interface ViewBarOptions {
  current: MainView;
  /** Navigation and title (left). */
  left: (el: HTMLElement) => void;
  /** The view's scales (middle), e.g. Day / Week / Month / Agenda. */
  scales?: ScaleButton[];
  /** View options (eye, filter), just left of the switcher. */
  extras?: (el: HTMLElement) => void;
}

/** The three views, each with its own icon and colour (0.8.15). */
const SWITCH: { view: MainView; label: string; icon: string; tone: Tone }[] = [
  { view: "calendar", label: "Calendar", icon: "calendar-days", tone: "purple" },
  // Lucide renamed it chart-gantt; Obsidian's own version decides which one there is.
  { view: "timeline", label: "Timeline", get icon() { return firstIcon("chart-gantt", "gantt-chart"); }, tone: "green" },
  { view: "projects", label: "Projects", icon: "folder-kanban", tone: "orange" },
];

/**
 * The first of these icons that this version of Obsidian has. Icon names change between Lucide
 * versions (e.g. "arrow-down-a-z" became "arrow-down-az"), so list a safe one last.
 */
export function firstIcon(...ids: string[]): string {
  for (const id of ids) {
    try {
      if (getIcon(id)) return id;
    } catch {
      // Older or test builds without getIcon: fall through.
    }
  }
  return ids[ids.length - 1];
}

/** One line of a toolbar button's menu. */
interface MenuChoice {
  label: string;
  checked: boolean;
  /** Starts a new part of the menu. */
  separated?: boolean;
  run: () => void;
}

/** Toolbar buttons that open a menu, so that Obsidian's ⋮ menu can list the choices themselves. */
const buttonChoices = new WeakMap<Element, MenuChoice[]>();

/**
 * One "Sort" button (0.8.17) whose menu holds how projects are grouped and, in the project list
 * (`order`), the A to Z order. Grouping is offered once a project has a `group` (or while grouping
 * by group), and not where the view always groups the same way (`grouping: false`).
 */
export function renderSortButton(parent: HTMLElement, plugin: PraxisPlugin, o: { order?: boolean; grouping?: boolean } = {}): void {
  const by = plugin.settings.groupProjectsBy;
  const any = [...plugin.index.model.projects.values()].some((p) => p.group);
  const choices: MenuChoice[] = [];
  if (o.grouping !== false && (any || by === "group")) {
    for (const [value, label] of [["status", "Group by status"], ["group", "Group by project group"]] as const) {
      choices.push({ label, checked: value === by, run: () => value !== by && void plugin.setGrouping(value) });
    }
  }
  if (o.order) {
    const dragged = plugin.settings.projectOrder.length > 0;
    choices.push({
      label: dragged ? "Sort A–Z (forget the dragged order)" : "Sort A–Z",
      checked: !dragged,
      separated: choices.length > 0,
      run: () => dragged && void plugin.resetProjectOrder(),
    });
  }
  if (!choices.length) return;
  const b = barButton(parent, "arrow-up-down", null, "Sort projects", () => {
    const menu = new Menu();
    for (const c of choices) {
      if (c.separated) menu.addSeparator();
      menu.addItem((item) => {
        item.setTitle(c.label).onClick(c.run);
        if (c.checked) item.setChecked?.(true);
      });
    }
    showBelow(menu, b);
  });
  b.addClass("praxis-sort-button");
  b.setAttr("aria-haspopup", "menu");
  buttonChoices.set(b, choices);
}

/** A toolbar button: icon and/or text, with a tooltip. */
export function barButton(parent: HTMLElement, icon: string | null, text: string | null, label: string, onClick: (e: MouseEvent) => void): HTMLButtonElement {
  const b = parent.createEl("button", { cls: "praxis-cal-button", attr: { "aria-label": label } });
  if (icon) setIcon(b, icon);
  if (text) b.createSpan({ cls: "praxis-button-text", text });
  // In a narrow window, a button with an icon shows only the icon.
  if (icon && text) b.addClass("has-icon-text");
  // Icon-only buttons get Obsidian's own icon-button look.
  if (icon && !text) b.addClass("clickable-icon");
  b.addEventListener("click", onClick);
  return b;
}

/**
 * The toolbar shared by the calendar, timeline and project list: navigation on the left, the
 * view's scales in the middle, and on the far right a switcher between the three views (the
 * current one lit). Ctrl/Cmd-click or middle-click on the switcher opens that view in a new tab.
 */
export function renderViewBar(bar: HTMLElement, plugin: PraxisPlugin, leaf: WorkspaceLeaf, o: ViewBarOptions): void {
  barOptions.set(leaf, o);
  if (Platform.isPhone) {
    renderPhoneBar(bar, plugin, leaf, o);
    return;
  }
  const row = bar.createDiv({ cls: "praxis-viewbar" });
  const left = row.createDiv({ cls: "praxis-viewbar-left" });
  // Obsidian's own header is hidden in Praxis tabs, so its back and forward arrows live here.
  const history = left.createDiv({ cls: "praxis-history" });
  const steps = (["back", "forward"] as const).map((dir) => {
    const b = barButton(history, dir === "back" ? "arrow-left" : "arrow-right", null, dir === "back" ? "Back" : "Forward", () => stepHistory(plugin, leaf, dir));
    b.addClass("praxis-history-button");
    return [dir, b] as const;
  });
  // Obsidian records the step after the view has drawn, so look again a moment later too.
  const refresh = () => steps.forEach(([dir, b]) => (b.disabled = !canStep(leaf, dir)));
  refresh();
  window.setTimeout(refresh, 0);
  history.addEventListener("pointerenter", refresh);
  o.left(left);

  const centre = row.createDiv({ cls: "praxis-viewbar-centre" });
  if (o.scales?.length) {
    const seg = centre.createDiv({ cls: "praxis-cal-segment praxis-scales" });
    for (const s of o.scales) {
      const b = barButton(seg, null, null, s.title ?? s.label, () => s.onClick());
      if (s.page) {
        b.addClass("has-page-icon");
        pageIcon(b.createSpan({ cls: "praxis-scale-icon" }), s.page);
      }
      b.createSpan({ cls: "praxis-scale-long", text: s.label });
      const short = b.createSpan({ cls: "praxis-scale-short" });
      if (s.page) {
        // The page says it: nothing more in a narrow window.
      } else if (s.icon) setIcon(short, s.icon);
      else short.setText(s.short ?? s.label.slice(0, 1));
      if (s.active) b.addClass("is-active");
      b.setAttr("aria-pressed", String(s.active));
    }
    segmented(seg, { key: "scales" });
    // In the narrowest windows, one button that opens a menu instead (0.8.15; a drop-down before).
    const at = Math.max(0, o.scales.findIndex((s) => s.active));
    menuPicker(centre, "praxis-scale-select", "Scale", o.scales[at].label, o.scales[at].page ?? null, null, () => {
      const menu = new Menu();
      o.scales!.forEach((s, i) => menu.addItem((item) => {
        item.setTitle(s.label).onClick(() => i !== at && s.onClick());
        if (s.icon) item.setIcon(s.icon);
        if (i === at) item.setChecked?.(true);
      }));
      return menu;
    });
  }

  const right = row.createDiv({ cls: "praxis-viewbar-right" });
  o.extras?.(right);
  const vAt = Math.max(0, SWITCH.findIndex((s) => s.view === o.current));
  menuPicker(right, "praxis-switch-select", "Show", SWITCH[vAt].label, null, SWITCH[vAt], () => {
    const menu = new Menu();
    SWITCH.forEach((s, i) => menu.addItem((item) => {
      item.setTitle(s.label).setIcon(s.icon).onClick(() => i !== vAt && void plugin.switchView(leaf, s.view, false));
      if (i === vAt) item.setChecked?.(true);
    }));
    return menu;
  });
  const sw = right.createDiv({ cls: "praxis-cal-segment praxis-switcher", attr: { role: "tablist" } });
  for (const s of SWITCH) {
    const on = s.view === o.current;
    const b = barButton(sw, s.icon, Platform.isPhone ? null : s.label, on ? `${s.label} (open)` : `Show the ${s.label.toLowerCase()} (Ctrl/Cmd-click: new tab)`, (e) => {
      if (on && !(e.ctrlKey || e.metaKey)) return;
      void plugin.switchView(leaf, s.view, e.ctrlKey || e.metaKey);
    });
    b.addClass("praxis-switch");
    b.style.setProperty("--praxis-tone", toneColour(s.tone));
    if (on) b.addClass("is-active");
    b.setAttr("aria-pressed", String(on));
    b.addEventListener("mousedown", (e) => {
      if (e.button === 1) e.preventDefault();
    });
    b.addEventListener("auxclick", (e) => {
      if (e.button !== 1) return;
      e.preventDefault();
      void plugin.switchView(leaf, s.view, true);
    });
  }
  segmented(sw, { key: "views" });
  watchWidth(bar);
  fitViewBar(bar);
}

/**
 * A button that says the current choice and opens a menu of the others: used in place of a
 * drop-down where the toolbar is too narrow for the segmented control (0.8.15).
 */
function menuPicker(parent: HTMLElement, cls: string, label: string, text: string, page: PageKind | null, view: { icon: string; tone: Tone } | null, menu: () => Menu): HTMLButtonElement {
  const b = parent.createEl("button", { cls: `praxis-cal-button praxis-menu-picker ${cls}`, attr: { "aria-label": `${label}: ${text}`, "aria-haspopup": "menu" } });
  if (page) pageIcon(b.createSpan({ cls: "praxis-scale-icon" }), page);
  else if (view) {
    const icon = b.createSpan({ cls: "praxis-menu-picker-icon" });
    icon.style.setProperty("--praxis-tone", toneColour(view.tone));
    setIcon(icon, view.icon);
  }
  b.createSpan({ cls: "praxis-button-text", text });
  setIcon(b.createSpan({ cls: "praxis-phone-pick-chevron" }), "chevron-down");
  b.addEventListener("click", () => showBelow(menu(), b));
  return b;
}

// ───────────────────────── Obsidian's ⋮ menu ─────────────────────────

/** Each tab's latest toolbar options, so its ⋮ menu can list the same view options. */
const barOptions = new WeakMap<WorkspaceLeaf, ViewBarOptions>();

/** The extras buttons (eye, filter, grouping…), drawn off-screen so a menu can list them. */
function extraButtons(o: ViewBarOptions | undefined): HTMLButtonElement[] {
  if (!o?.extras) return [];
  const holder = createDiv();
  o.extras(holder);
  return Array.from(holder.querySelectorAll<HTMLButtonElement>("button"));
}

/**
 * Adds the view's options to Obsidian's ⋮ menu for the tab (also its right-click menu), as a
 * section of their own. Called from each view's `onPaneMenu`.
 */
export function addViewOptions(menu: Menu, plugin: PraxisPlugin, leaf: WorkspaceLeaf): void {
  const o = barOptions.get(leaf);
  const buttons = extraButtons(o);
  const m = menu as unknown as { addItem: Menu["addItem"]; addSeparator?: () => Menu };
  // Phones (0.9.1): Calendar, Timeline and Projects are here, as Obsidian's top bar has no room for them.
  if (o && Platform.isPhone) {
    m.addSeparator?.();
    for (const s of SWITCH) {
      m.addItem((item) => {
        item.setTitle(s.label).setIcon(s.icon).onClick(() => s.view !== o.current && void plugin.switchView(leaf, s.view, false));
        item.setChecked?.(s.view === o.current);
        (item as unknown as { setSection?: (s: string) => void }).setSection?.("praxis-views");
      });
    }
  }
  if (!buttons.length) return;
  m.addSeparator?.();
  for (const btn of buttons) {
    const choices = buttonChoices.get(btn);
    if (choices) {
      for (const c of choices) {
        m.addItem((item) => {
          item.setTitle(c.label).setIcon("arrow-up-down").onClick(c.run);
          item.setChecked?.(c.checked);
          (item as unknown as { setSection?: (s: string) => void }).setSection?.("praxis");
        });
      }
      continue;
    }
    m.addItem((item) => {
      item.setTitle(btn.getAttribute("aria-label") || btn.textContent || "");
      const icon = btn.getAttribute("data-icon") || Array.from(btn.querySelector("svg")?.classList ?? []).find((c) => c.startsWith("lucide-"))?.slice("lucide-".length);
      if (icon) item.setIcon(icon);
      if (btn.classList.contains("is-active")) (item as unknown as { setChecked?: (c: boolean) => void }).setChecked?.(true);
      (item as unknown as { setSection?: (s: string) => void }).setSection?.("praxis");
      item.onClick(() => btn.click());
    });
  }
}

// ───────────────────────── phones ─────────────────────────

/**
 * The phone toolbar, one row: navigation (Today as an icon) and title, then the scales as a toggle
 * of icons. The three views and the view's options (completed tasks, filter, grouping) are in
 * Obsidian's own ⋮ menu. It takes the place of the tab's name in Obsidian's own top bar (0.8.18), and
 * keeps clear of Obsidian's buttons there (0.9.1); if it won't fit, it sits below. Without that bar
 * there's no ⋮ menu either, so the row gets a picker for the view (tap, or swipe up or down).
 */
function renderPhoneBar(bar: HTMLElement, plugin: PraxisPlugin, leaf: WorkspaceLeaf, o: ViewBarOptions): void {
  const view = bar.closest<HTMLElement>(".view-content")?.parentElement ?? null;
  const header = headerSlot(view);
  bar.removeClass("has-phone-bar");
  const row = (header ?? bar).createDiv({ cls: "praxis-viewbar is-phone-bar" });
  row.parentElement?.addClass("has-phone-bar");
  const left = row.createDiv({ cls: "praxis-viewbar-left" });
  o.left(left);
  const today = left.querySelector<HTMLButtonElement>('button[aria-label="Go to today"]');
  if (today) {
    today.empty();
    setIcon(today, firstIcon("locate-fixed", "locate", "calendar"));
    today.addClass("clickable-icon", "praxis-phone-today");
    today.removeClass("has-icon-text");
  }
  const right = row.createDiv({ cls: "praxis-viewbar-right" });

  const scales = o.scales ?? [];
  const vAt = Math.max(0, SWITCH.findIndex((s) => s.view === o.current));
  const goView = (i: number) => i !== vAt && void plugin.switchView(leaf, SWITCH[i].view, false);
  if (scales.length) {
    const seg = right.createDiv({ cls: "praxis-cal-segment praxis-scales" });
    for (const s of scales) {
      const b = barButton(seg, null, null, s.title ?? s.label, () => !s.active && s.onClick());
      if (s.page) pageIcon(b, s.page);
      else if (s.icon) setIcon(b, s.icon);
      else b.setText(s.short ?? s.label.slice(0, 1));
      if (s.active) b.addClass("is-active");
      b.setAttr("aria-pressed", String(s.active));
    }
    segmented(seg, { key: "scales" });
  }
  if (!header) {
    const b = phonePicker(right, null, SWITCH[vAt].icon, `${SWITCH[vAt].label}: tap to choose a view, or swipe up or down`);
    b.addClass("praxis-phone-combined");
    pickerEvents(b, SWITCH.length, vAt, goView, () => {
      const menu = new Menu();
      SWITCH.forEach((s, i) => menu.addItem((item) => {
        item.setTitle(s.label).setIcon(s.icon).onClick(() => goView(i));
        if (i === vAt) item.setChecked?.(true);
      }));
      return menu;
    });
    return;
  }
  // Too tight (large text, or many buttons of other plugins in the top bar): below it after all.
  const fit = (): boolean => {
    if (!header.isConnected || header.clientWidth === 0) return true;
    if (!overflows(row) && !overflows(row.querySelector(".praxis-cal-title"))) return true;
    bar.prepend(row);
    bar.addClass("has-phone-bar");
    header.remove();
    view?.removeClass("has-praxis-header");
    return false;
  };
  // Android tells the page how wide its own buttons are only after the first draw, so look again then.
  if (fit() && typeof ResizeObserver !== "undefined") {
    const watch = new ResizeObserver(() => {
      if (!header.isConnected || !fit()) watch.disconnect();
    });
    watch.observe(header);
  }
}

/** An empty place for the toolbar in the tab's own top bar, or null when there isn't one on show. */
function headerSlot(view: HTMLElement | null): HTMLElement | null {
  const header = view?.querySelector<HTMLElement>(":scope > .view-header");
  const title = header?.querySelector<HTMLElement>(".view-header-title-container");
  header?.querySelectorAll(".praxis-header-bar").forEach((el) => el.remove());
  view?.removeClass("has-praxis-header");
  if (!view || !header || !title?.parentElement || getComputedStyle(header).display === "none") return null;
  view.addClass("has-praxis-header");
  const slot = createDiv({ cls: "praxis-toolbar praxis-header-bar" });
  title.parentElement.insertBefore(slot, title);
  return slot;
}

/** A small button with a label or icon and a down chevron. */
function phonePicker(parent: HTMLElement, text: string | null, icon: string | null, label: string): HTMLButtonElement {
  const b = parent.createEl("button", { cls: "praxis-cal-button praxis-phone-pick", attr: { "aria-label": label } });
  if (icon) setIcon(b.createSpan({ cls: "praxis-phone-pick-icon" }), icon);
  if (text) b.createSpan({ cls: "praxis-button-text", text });
  setIcon(b.createSpan({ cls: "praxis-phone-pick-chevron" }), "chevron-down");
  return b;
}

export function showBelow(menu: Menu, el: HTMLElement): void {
  const r = el.getBoundingClientRect();
  const m = menu as unknown as { showAtPosition?: (p: { x: number; y: number }) => void; showAtMouseEvent: (e: MouseEvent) => void };
  if (m.showAtPosition) m.showAtPosition({ x: r.left, y: r.bottom + 4 });
  else m.showAtMouseEvent(new MouseEvent("click", { clientX: r.left, clientY: r.bottom }));
}

/** Tap to open the menu; swipe up or down to step through the options. */
function pickerEvents(b: HTMLElement, count: number, current: number, pick: (i: number) => void, menu: () => Menu): void {
  let start: { x: number; y: number; id: number } | null = null;
  let swiped = false;
  b.addEventListener("pointerdown", (e) => {
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    swiped = false;
    try {
      b.setPointerCapture?.(e.pointerId);
    } catch {
      // Not a live pointer (synthetic events): the swipe still works without capture.
    }
  });
  b.addEventListener("pointermove", (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dy = e.clientY - start.y;
    b.toggleClass("is-swiping-up", dy <= -SWIPE);
    b.toggleClass("is-swiping-down", dy >= SWIPE);
  });
  const end = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    const step = swipeStep(e.clientX - start.x, e.clientY - start.y, current, count);
    const moved = Math.abs(e.clientY - start.y) >= SWIPE;
    start = null;
    b.removeClass("is-swiping-up", "is-swiping-down");
    if (moved) swiped = true;
    if (step !== undefined) pick(step);
  };
  b.addEventListener("pointerup", end);
  b.addEventListener("pointercancel", () => {
    start = null;
    b.removeClass("is-swiping-up", "is-swiping-down");
  });
  b.addEventListener("click", () => {
    if (swiped) {
      swiped = false;
      return;
    }
    showBelow(menu(), b);
  });
}

// ───────────────────────── narrow windows ─────────────────────────

const watched = new WeakSet<HTMLElement>();

/** Refits the toolbar whenever its width changes. */
function watchWidth(bar: HTMLElement): void {
  if (watched.has(bar) || typeof ResizeObserver === "undefined") return;
  watched.add(bar);
  let last = -1;
  new ResizeObserver(() => {
    const w = bar.clientWidth;
    if (w === 0 || w === last) return;
    last = w;
    fitViewBar(bar);
  }).observe(bar);
}

/** The right-hand side is pushed to the end, so what doesn't fit runs out on its left, which scrollWidth leaves out. */
function runsOver(el: Element | null | undefined): boolean {
  const first = el?.firstElementChild;
  return !!first && first.getBoundingClientRect().left < el.getBoundingClientRect().left - 1;
}

function overflows(el: Element | null): boolean {
  return !!el && el.scrollWidth > el.clientWidth + 1;
}

/** The toolbar's stages, fullest first, by the classes each one adds. */
const STAGES: string[][] = [
  [], // everything spelt out
  ["is-compact"], // icons only
  ["is-compact", "is-narrow"], // the view switcher is a menu button; the scales stay a toggle
  ["is-compact", "is-narrow", "is-stacked"], // as above, with the navigation on a row of its own
  ["is-compact", "is-narrow", "is-stacked", "is-tiny"], // the scales are a menu button too
];

/**
 * Picks the fullest toolbar that fits (see STAGES). At the two fullest stages the scales sit in the
 * middle of the window; when only that doesn't fit, they move off-centre rather than shrink.
 */
export function fitViewBar(bar: HTMLElement): number {
  const row = bar.querySelector<HTMLElement>(".praxis-viewbar");
  if (!row || bar.clientWidth === 0) return -1;
  // A view whose title changes length (the calendar: "Fri 6 Nov 2026", "2–8 November 2026") sets
  // data-fit to a wide sample. The stage is measured with that, so Day, Week, Month and Agenda look
  // the same at the same width; a longer real title is cut short with "…".
  const title = row.querySelector<HTMLElement>(".praxis-cal-title");
  const real = title?.dataset.fit ? title.textContent : null;
  if (title && real !== null) title.textContent = title.dataset.fit!;
  // The toggles' sliding thumbs still have the last stage's size, which would count as overflow.
  row.addClass("is-measuring");
  const fits = (stage: number, uneven: boolean) => {
    for (const cls of STAGES[STAGES.length - 1]) row.toggleClass(cls, STAGES[stage].includes(cls));
    row.toggleClass("is-uneven", uneven);
    row.dataset.stage = String(stage);
    return ![row, ...Array.from(row.children), title].some(overflows) && !runsOver(row.querySelector(".praxis-viewbar-right"));
  };
  const last = STAGES.length - 1;
  let stage = 0;
  while (stage < last && !fits(stage, false) && !(stage < 2 && fits(stage, true))) stage++;
  if (stage === last) fits(last, false);
  row.removeClass("is-measuring");
  if (title && real !== null) title.textContent = real;
  return stage;
}

// ───────────────────────── back and forward ─────────────────────────

interface LeafHistory {
  back?: unknown;
  forward?: unknown;
  backHistory?: unknown[];
  forwardHistory?: unknown[];
}

function canStep(leaf: WorkspaceLeaf, dir: "back" | "forward"): boolean {
  const h = (leaf as unknown as { history?: LeafHistory }).history;
  if (!h) return true;
  const list = dir === "back" ? h.backHistory ?? h.back : h.forwardHistory ?? h.forward;
  return Array.isArray(list) ? list.length > 0 : true;
}

function stepHistory(plugin: PraxisPlugin, leaf: WorkspaceLeaf, dir: "back" | "forward"): void {
  const l = leaf as unknown as { history?: LeafHistory; goBack?: () => unknown; goForward?: () => unknown };
  const fn = l.history?.[dir];
  if (typeof fn === "function") {
    void (fn as () => unknown).call(l.history);
    return;
  }
  const own = dir === "back" ? l.goBack : l.goForward;
  if (typeof own === "function") {
    void own.call(leaf);
    return;
  }
  // Older builds: the app's own command, on this tab.
  const app = plugin.app as unknown as { workspace: { setActiveLeaf?: (l: WorkspaceLeaf, o: { focus: boolean }) => void }; commands?: { executeCommandById: (id: string) => boolean } };
  app.workspace.setActiveLeaf?.(leaf, { focus: true });
  app.commands?.executeCommandById(dir === "back" ? "app:go-back" : "app:go-forward");
}

/** The commands in Obsidian's bottom bar on phones. Not in the public API, so only read, with care. */
export function navbarCommands(app: App): unknown[] | undefined {
  const set = (app.vault as unknown as { getConfig?: (key: string) => unknown }).getConfig?.("mobileNavbarCommands");
  return Array.isArray(set) ? set : undefined;
}

/**
 * Phones: the "+ Task" button at the bottom of a view (0.7.10). Since 0.9.2 it has the shape of
 * Obsidian's own "+" (new note) and a tick box and a name, and sits beside it where Obsidian for
 * Android draws one; anywhere else it keeps the corner.
 */
export function floatingAdd(app: App, parent: HTMLElement, onClick: () => void): HTMLButtonElement | null {
  if (!Platform.isPhone) return null;
  const b = parent.createEl("button", { cls: "praxis-fab", attr: { "aria-label": "Add task" } });
  setIcon(b, firstIcon("square-check-big", "check-square"));
  b.createSpan({ cls: "praxis-fab-label", text: "+ Task" });
  b.addEventListener("click", (e) => {
    e.preventDefault();
    onClick();
  });
  const place = () => {
    const width = parent.clientWidth;
    if (!width) return;
    const at = besidePlus(width, navbarCommands(app)?.length ?? 4);
    parent.toggleClass("has-fab-beside", !!at);
    b.style.setProperty("--praxis-fab-width", `${at?.width ?? FAB}px`);
    b.style.setProperty("--praxis-fab-end", `${at?.end ?? 16}px`);
  };
  place();
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(place).observe(parent);
  return b;
}
