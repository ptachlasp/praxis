import { ItemView, setIcon, WorkspaceLeaf } from "obsidian";
import { emptyResultHint, parseQuery, runQuery } from "../query/query";
import { addDays } from "../task/datetime";
import { segmented, Tone, toneColour } from "./controls";
import { FilterBar } from "./filterBar";
import { firstIcon } from "./viewBar";
import { handleLinks, renderResult } from "./render";
import { floatingAdd } from "./viewBar";
import { projectProgress } from "../model/projectNote";
import type PraxisPlugin from "../main";

export const VIEW_LISTS = "praxis-lists";

export type ListTab = "today" | "overdue" | "upcoming";

/** The three lists, each with its own icon and colour (0.8.15). */
const TABS: { id: ListTab; label: string; icons: string[]; tone: Tone }[] = [
  { id: "today", label: "Today", icons: ["sun"], tone: "orange" },
  { id: "overdue", label: "Overdue", icons: ["circle-alert", "alert-circle"], tone: "red" },
  { id: "upcoming", label: "Upcoming", icons: ["calendar-arrow-up", "calendar-clock", "arrow-right"], tone: "blue" },
];

/** The ready-made lists, written as ordinary queries. */
export function listQuery(tab: ListTab, today: string, upcomingDays: number): string {
  switch (tab) {
    case "today":
      return "not done\nhide waiting\nhappens today\nsort by time";
    case "overdue":
      return "not done\nhide waiting\n(scheduled before today) OR (due before today)\nsort by happens";
    case "upcoming":
      return `not done\nhide waiting\nhappens ${addDays(today, 1)} ${addDays(today, upcomingDays)}\ngroup by happens`;
  }
}

/** Today, Overdue and Upcoming, each narrowed by the shared filter bar. */
export class ListsView extends ItemView {
  private bodyEl!: HTMLElement;
  private tabsEl!: HTMLElement;
  private filterWrap!: HTMLElement;

  constructor(
    leaf: WorkspaceLeaf,
    private plugin: PraxisPlugin,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_LISTS;
  }
  getDisplayText(): string {
    return "Praxis tasks";
  }
  getIcon(): string {
    return "list-checks";
  }

  async onOpen(): Promise<void> {
    const root = this.contentEl;
    root.empty();
    root.addClass("praxis-view", "praxis-lists-view");
    this.tabsEl = root.createDiv({ cls: "praxis-tabs" });
    // The filter starts folded away; the small button beside the tabs opens it (lit when one is set).
    this.filterWrap = root.createDiv({ cls: "praxis-lists-filter is-hidden" });
    new FilterBar(this.app, this.filterWrap, this.plugin.filterStore("lists"), () => this.render(),
      "Narrow the list, e.g. project is Survey");
    this.bodyEl = root.createDiv({ cls: "praxis-view-body" });
    handleLinks(this.app, this.bodyEl, () => "");
    floatingAdd(this.app, root, () => this.plugin.quickAdd());
    this.registerEvent(this.plugin.index.on("changed", () => this.render()));
    this.render();
  }

  private get tab(): ListTab {
    return this.plugin.settings.listsTab;
  }

  private render(): void {
    const host = this.plugin.host();
    const ctx = { today: host.today, model: host.model };
    const userQuery = this.plugin.settings.viewQueries.lists ?? "";
    const days = this.plugin.settings.upcomingDays;

    // Tabs with counts (filters only; the user's query narrows them too).
    this.tabsEl.empty();
    // A segmented control (0.8.15): the thumb slides from the last list to this one.
    const seg = this.tabsEl.createDiv({ cls: "praxis-tab-seg", attr: { role: "tablist", "aria-label": "Lists" } });
    for (const t of TABS) {
      const q = parseQuery(`${listQuery(t.id, host.today, days)}\n${userQuery}`, ctx);
      const count = this.plugin.index.ready ? runQuery(q, host.model.tasks, ctx).matched : 0;
      const btn = seg.createEl("button", { cls: "praxis-tab", attr: { role: "tab", "aria-selected": String(t.id === this.tab) } });
      btn.style.setProperty("--praxis-tone", toneColour(t.tone));
      setIcon(btn.createSpan({ cls: "praxis-seg-icon" }), firstIcon(...t.icons));
      btn.createSpan({ cls: "praxis-tab-label", text: t.label });
      if (count) btn.createSpan({ cls: `praxis-count${t.id === "overdue" ? " is-overdue" : ""}`, text: String(count) });
      if (t.id === this.tab) btn.addClass("is-active");
      btn.addEventListener("click", () => {
        this.plugin.settings.listsTab = t.id;
        void this.plugin.saveSettings();
        this.render();
      });
    }
    segmented(seg, { key: "lists", full: true });
    const search = this.tabsEl.createEl("button", { cls: "praxis-tab-search clickable-icon", attr: { "aria-label": "Search tasks" } });
    setIcon(search, "search");
    search.addEventListener("click", () => this.plugin.searchTasks());
    const filter = this.tabsEl.createEl("button", { cls: "praxis-tab-filter clickable-icon", attr: { "aria-label": "Filter" } });
    setIcon(filter, "filter");
    if (userQuery.trim()) filter.addClass("is-active");
    if (!this.filterWrap.hasClass("is-hidden")) filter.addClass("is-open");
    filter.addEventListener("click", () => {
      const open = this.filterWrap.hasClass("is-hidden");
      this.filterWrap.toggleClass("is-hidden", !open);
      filter.toggleClass("is-open", open);
      if (open) this.filterWrap.querySelector<HTMLTextAreaElement>("textarea")?.focus();
    });

    const el = this.bodyEl;
    el.empty();
    if (!this.plugin.index.ready) {
      el.createDiv({ cls: "praxis-empty", text: "Praxis is reading your tasks…" });
      return;
    }
    const base = listQuery(this.tab, host.today, days);
    const query = parseQuery(`${base}\n${userQuery}`, ctx);
    const result = runQuery(query, host.model.tasks, ctx);
    const empty =
      this.tab === "today" ? "Nothing scheduled or due today." : this.tab === "overdue" ? "Nothing overdue." : `Nothing in the next ${days === 1 ? "day" : `${days} days`}.`;
    const hint = result.shown || !userQuery.trim() ? undefined : emptyResultHint(`${base}\n${userQuery}`, host.model.tasks, ctx);
    // Today: how much of the day is done (tasks happening today, matching the filter; cancelled ones aside).
    if (this.tab === "today") {
      const all = runQuery(parseQuery(`happens today\n${userQuery}`, ctx), host.model.tasks, ctx).groups.flatMap((g) => g.tasks);
      const { done, total } = projectProgress(all);
      if (total) {
        const prog = el.createDiv({ cls: "praxis-progress praxis-today-progress" });
        const bar = prog.createDiv({ cls: "praxis-progress-bar" });
        bar.createDiv({ cls: "praxis-progress-fill" }).style.width = `${Math.round((done / total) * 100)}%`;
        prog.createSpan({ cls: "praxis-progress-text", text: `${done} of ${total} done today` });
      }
    }
    renderResult(host, el, query, result, this, { emptyText: empty, emptyHint: hint });
  }
}
