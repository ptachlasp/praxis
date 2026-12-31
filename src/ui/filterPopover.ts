import { App } from "obsidian";
import { FilterBar, FilterStore } from "./filterBar";

/** What counts as still being in the box: Obsidian's menus and windows open outside it (presets, Save as preset…). */
const OUTSIDE_HELPERS = ".menu, .modal-container, .suggestion-container";

/**
 * The filter, the same in every view: a small box that opens under the filter button and lies over the
 * page, so nothing moves. It closes on a click elsewhere, on Escape, or with the button again; the
 * filter itself stays on, and its button stays lit.
 */
export class FilterPopover {
  readonly el: HTMLElement;
  private bar: FilterBar;
  /** Under the filter box: a view's own choices (the timeline's statuses and projects). */
  readonly extra: HTMLElement;
  /** Lines the filter can't read: shown in the box while it's open, so typing never moves the page. */
  private readonly problems: HTMLElement;
  private unwatch: (() => void) | null = null;

  constructor(
    app: App,
    /** The view's page; the box is placed inside it. */
    private root: HTMLElement,
    store: FilterStore,
    private onChange: () => void,
    placeholder: string,
    /** Called when the box opens or closes. */
    private onToggle: () => void = () => undefined,
  ) {
    this.el = root.createDiv({ cls: "praxis-filter-pop is-hidden", attr: { role: "dialog", "aria-label": "Filter" } });
    this.bar = new FilterBar(app, this.el, store, onChange, placeholder);
    this.problems = this.el.createDiv({ cls: "praxis-filter-problems" });
    this.extra = this.el.createDiv({ cls: "praxis-filter-extra" });
    // Suggestions close first: they stop the Escape that closed them.
    this.el.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      this.close();
      this.button()?.focus();
    });
  }

  get isOpen(): boolean {
    return !this.el.hasClass("is-hidden");
  }

  /** The filter button in a toolbar that has just been drawn. `on` lights it: a filter is set. */
  drawButton(b: HTMLButtonElement, on: boolean): void {
    b.addClass("praxis-filter-button");
    b.toggleClass("is-active", on);
    this.markButton(b);
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  open(): void {
    if (this.isOpen) return;
    this.el.removeClass("is-hidden");
    // It had no size while it was closed.
    this.bar.autoSize();
    this.watch();
    this.changed();
    const box = this.el.querySelector<HTMLTextAreaElement>("textarea");
    box?.focus();
    box?.setSelectionRange(box.value.length, box.value.length);
  }

  close(): void {
    if (!this.isOpen) return;
    this.el.addClass("is-hidden");
    this.unwatch?.();
    this.unwatch = null;
    this.changed();
  }

  /** Where a view writes what's wrong with the filter: in the box while it's open, else on the page. */
  problemsIn(page: HTMLElement): HTMLElement {
    this.problems.empty();
    return this.isOpen ? this.problems : page;
  }

  /** Under the button, its right edge in line with it, and always inside the page. */
  place(): void {
    if (!this.isOpen) return;
    const page = this.root.getBoundingClientRect();
    if (!page.width) return;
    const b = this.button()?.getBoundingClientRect();
    const gap = 8;
    const width = this.el.offsetWidth;
    const right = b?.width ? page.right - b.right : gap;
    const top = b?.width ? b.bottom - page.top + 6 : gap;
    this.el.style.setProperty("--praxis-pop-right", `${Math.max(gap, Math.min(right, page.width - width - gap))}px`);
    this.el.style.setProperty("--praxis-pop-top", `${Math.max(gap, top)}px`);
  }

  /** Toolbars are redrawn often, so the button is looked up each time. Phones have none: it's in the ⋮ menu. */
  private button(): HTMLElement | null {
    return this.root.querySelector<HTMLElement>(".praxis-filter-button");
  }

  private changed(): void {
    this.onToggle();
    // What's wrong with the filter moves between the box and the page.
    if (this.root.querySelector(".praxis-errors")) this.onChange();
    const b = this.button();
    if (b) this.markButton(b);
    this.place();
  }

  private markButton(b: HTMLElement): void {
    b.toggleClass("is-open", this.isOpen);
    b.setAttr("aria-haspopup", "dialog");
    b.setAttr("aria-expanded", String(this.isOpen));
  }

  private watch(): void {
    const doc = this.root.ownerDocument;
    const outside = (e: PointerEvent) => {
      const at = e.target as HTMLElement | null;
      // A choice in the box may redraw it, so look at where the click began, not where it is now.
      if (e.composedPath().includes(this.el) || at?.closest?.(OUTSIDE_HELPERS) || this.button()?.contains(at)) return;
      this.close();
    };
    doc.addEventListener("pointerdown", outside, true);
    const seen = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      // Closed along with its tab.
      if (!this.root.isConnected) this.close();
      else this.place();
    });
    seen?.observe(this.root);
    this.unwatch = () => {
      doc.removeEventListener("pointerdown", outside, true);
      seen?.disconnect();
    };
  }

  /** The view is closing. */
  destroy(): void {
    this.unwatch?.();
    this.unwatch = null;
  }
}
