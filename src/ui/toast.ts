/**
 * A small message at the bottom of the window with an optional action button,
 * e.g. "Email the team" marked complete [Undo]. One at a time; a new one replaces the old.
 */
export class Toast {
  private el?: HTMLElement;
  private timer?: number;
  private hideTimer?: number;

  show(parts: { title?: string; text: string }, action?: { label: string; run: () => unknown }, ms = 5000): void {
    this.clearTimers();
    this.el?.remove();
    const el = activeDocument.body.createDiv({ cls: "praxis-toast", attr: { role: "status", "aria-live": "polite" } });
    this.el = el;
    // 0.8.8: only the title is shortened, so what happened ("marked done") always shows in full.
    const text = el.createSpan({ cls: "praxis-toast-text" });
    if (parts.title) {
      text.createSpan({ cls: "praxis-toast-quote", text: "\"" });
      text.createSpan({ cls: "praxis-toast-title", text: parts.title });
      text.createSpan({ cls: "praxis-toast-rest", text: `" ${parts.text}` });
    } else {
      text.createSpan({ cls: "praxis-toast-rest", text: parts.text });
    }
    if (action) {
      const btn = el.createEl("button", { text: action.label, cls: "mod-cta" });
      btn.addEventListener("click", () => {
        this.hide();
        action.run();
      });
    }
    // Stays up while the pointer is over it.
    el.addEventListener("mouseenter", () => this.clearTimers());
    el.addEventListener("mouseleave", () => this.schedule(2000));
    // Shown on the next frame so it slides in.
    window.requestAnimationFrame(() => {
      el.addClass("is-shown");
      this.clearFabs(el);
    });
    this.schedule(ms);
  }

  hide(): void {
    this.clearTimers();
    const el = this.el;
    if (!el) return;
    this.el = undefined;
    this.restoreFabs();
    el.removeClass("is-shown");
    this.hideTimer = window.setTimeout(() => el.remove(), 200);
  }

  destroy(): void {
    this.clearTimers();
    this.restoreFabs();
    if (this.hideTimer) window.clearTimeout(this.hideTimer);
    this.el?.remove();
    this.el = undefined;
  }

  private moved: HTMLElement[] = [];

  /** 0.8.8: a floating "+" under the message moves up while it shows, so it can still be tapped. */
  private clearFabs(el: HTMLElement): void {
    this.restoreFabs();
    // The message's own window (Obsidian can have pop-out windows).
    const win = el.ownerDocument.defaultView;
    if (!win?.getComputedStyle) return;
    const cs = win.getComputedStyle(el);
    // Where the message settles (its slide-in transform left out).
    const top = win.innerHeight - (parseFloat(cs.bottom) || 0) - el.offsetHeight;
    const box = el.getBoundingClientRect();
    el.ownerDocument.querySelectorAll<HTMLElement>("button.praxis-fab").forEach((fab) => {
      const r = fab.getBoundingClientRect();
      if (!r.height || r.left >= box.right || r.right <= box.left) return;
      // Beside Obsidian's own "+", below the message: nothing to clear (0.9.2).
      if (r.top >= top + el.offsetHeight) return;
      const lift = r.bottom - (top - 8);
      if (lift <= 0) return;
      fab.addClass("is-lifted");
      fab.style.transform = `translateY(-${Math.ceil(lift)}px)`;
      this.moved.push(fab);
    });
  }

  private restoreFabs(): void {
    for (const fab of this.moved) {
      fab.style.removeProperty("transform");
      fab.removeClass("is-lifted");
    }
    this.moved = [];
  }

  private schedule(ms: number): void {
    this.clearTimers();
    this.timer = window.setTimeout(() => this.hide(), ms);
  }

  private clearTimers(): void {
    if (this.timer) window.clearTimeout(this.timer);
    this.timer = undefined;
  }
}
