/**
 * Reminder cards inside Obsidian (0.8.4): a stack at the bottom right (across the top on phones).
 * Each due reminder is a card with Open, Snooze and Done. Reminders missed while Obsidian was
 * closed share one card, where each row can also be dismissed and all can be snoozed at once.
 * 0.8.13: Snooze opens a menu (the host builds it), on the missed card too. Plain DOM, no
 * `obsidian` import.
 */
import type { QueueItem } from "../task/reminderQueue";

export interface CardActions {
  open: (item: QueueItem) => void;
  done: (item: QueueItem) => void;
  /**
   * Opens the Snooze menu under `anchor` for these reminders. `after` is called once they have
   * been snoozed (not if the menu is closed without a pick).
   */
  snoozeMenu: (anchor: HTMLElement, items: QueueItem[], after: () => void) => void;
  /** Words under the title: "Starts 14:00 · Work". */
  describe: (item: QueueItem) => string;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = createEl(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export class ReminderCards {
  private stack?: HTMLElement;
  private cards = new Map<string, HTMLElement>();
  /** The reminders on screen, by key, including the missed card's rows. */
  private items = new Map<string, QueueItem>();
  /** What the missed card still holds, including any past the eight it lists (for Snooze all). */
  private missed: QueueItem[] = [];

  constructor(private actions: CardActions) {}

  private host(): HTMLElement {
    if (!this.stack || !this.stack.isConnected) {
      this.stack = el("div", "praxis-reminders");
      this.stack.setAttribute("role", "region");
      this.stack.setAttribute("aria-label", "Reminders");
      document.body.appendChild(this.stack);
    }
    return this.stack;
  }

  /** Whether a card for this reminder is up. */
  has(key: string): boolean {
    return this.cards.has(key);
  }

  show(item: QueueItem): void {
    if (this.cards.has(item.key)) return;
    const card = el("div", "praxis-reminder-card");
    card.setAttribute("role", "alertdialog");
    card.setAttribute("aria-label", `Reminder: ${item.title}`);
    card.dataset.key = item.key;
    const head = el("div", "praxis-reminder-head");
    head.append(el("span", "praxis-reminder-bell", "🔔"), el("span", "praxis-reminder-title", item.title));
    const close = el("button", "praxis-reminder-close clickable-icon", "×");
    close.setAttribute("aria-label", "Dismiss");
    close.addEventListener("click", () => this.remove(item.key));
    head.append(close);
    card.append(head, el("div", "praxis-reminder-text", this.actions.describe(item)));
    card.append(this.buttons(item));
    this.cards.set(item.key, card);
    this.items.set(item.key, item);
    this.host().appendChild(card);
    window.requestAnimationFrame(() => card.classList.add("is-shown"));
  }

  /** One card listing reminders missed while Obsidian was closed. */
  showMissed(items: QueueItem[]): void {
    if (!items.length) return;
    const key = "missed";
    this.remove(key);
    this.missed = [...items];
    const card = el("div", "praxis-reminder-card is-missed");
    card.setAttribute("role", "alertdialog");
    card.dataset.key = key;
    const head = el("div", "praxis-reminder-head");
    const title = el("span", "praxis-reminder-title");
    head.append(el("span", "praxis-reminder-bell", "🔔"), title);
    const close = el("button", "praxis-reminder-close clickable-icon", "×");
    close.setAttribute("aria-label", "Dismiss all");
    close.addEventListener("click", () => this.remove(key));
    head.append(close);
    card.append(head);
    const list = el("div", "praxis-reminder-list");
    for (const item of items.slice(0, 8)) {
      const row = el("div", "praxis-reminder-row");
      row.dataset.key = item.key;
      this.items.set(item.key, item);
      const top = el("div", "praxis-reminder-row-top");
      const words = el("div", "praxis-reminder-row-text");
      words.append(el("span", "praxis-reminder-row-title", item.title), el("span", "praxis-reminder-text", this.actions.describe(item)));
      const dismiss = el("button", "praxis-reminder-close praxis-reminder-dismiss clickable-icon", "×");
      dismiss.setAttribute("aria-label", "Dismiss this reminder");
      dismiss.addEventListener("click", () => this.dropRow(item.key));
      top.append(words, dismiss);
      row.append(top, this.buttons(item, () => this.dropRow(item.key)));
      list.append(row);
    }
    card.append(list);
    const more = el("div", "praxis-reminder-text praxis-reminder-more");
    list.append(more);
    const foot = el("div", "praxis-reminder-foot");
    const all = el("button", "praxis-reminder-snooze praxis-reminder-snooze-all");
    all.append(el("span", "", "Snooze all"), el("span", "praxis-reminder-caret", "▾"));
    all.setAttribute("aria-haspopup", "menu");
    all.addEventListener("click", () => this.actions.snoozeMenu(all, [...this.missed], () => this.remove(key)));
    foot.append(all);
    card.append(foot);
    this.cards.set(key, card);
    this.refreshMissed();
    this.host().appendChild(card);
    window.requestAnimationFrame(() => card.classList.add("is-shown"));
  }

  /** The missed card's title, "and N more" and Snooze all, after rows come and go. */
  private refreshMissed(): void {
    const card = this.cards.get("missed");
    if (!card) return;
    const n = this.missed.length;
    if (!n) return this.remove("missed");
    const title = card.querySelector(".praxis-reminder-title");
    if (title) title.textContent = `${n} reminder${n === 1 ? "" : "s"} went off while Obsidian was closed`;
    const listed = card.querySelectorAll(".praxis-reminder-row").length;
    const more = card.querySelector<HTMLElement>(".praxis-reminder-more");
    if (more) {
      more.textContent = n > listed ? `and ${n - listed} more` : "";
      more.toggleAttribute("hidden", n <= listed);
    }
    const foot = card.querySelector<HTMLElement>(".praxis-reminder-foot");
    foot?.toggleAttribute("hidden", n < 2);
  }

  /** Takes one reminder off the missed card (done, snoozed, dismissed or gone). */
  private dropRow(key: string): void {
    this.items.delete(key);
    this.missed = this.missed.filter((i) => i.key !== key);
    this.cards.get("missed")?.querySelector(`.praxis-reminder-row[data-key="${CSS.escape(key)}"]`)?.remove();
    this.refreshMissed();
  }

  private buttons(item: QueueItem, after?: () => void): HTMLElement {
    const row = el("div", "praxis-reminder-buttons");
    const finish = () => {
      if (after) after();
      else this.remove(item.key);
    };
    const add = (label: string, cls: string, run: () => void, tip?: string) => {
      const b = el("button", cls, label);
      if (tip) b.setAttribute("aria-label", tip);
      b.addEventListener("click", () => {
        run();
        finish();
      });
      row.append(b);
      return b;
    };
    add("Open", "praxis-reminder-open", () => this.actions.open(item));
    const snooze = el("button", "praxis-reminder-snooze");
    snooze.append(el("span", "", "Snooze"), el("span", "praxis-reminder-caret", "▾"));
    snooze.setAttribute("aria-haspopup", "menu");
    snooze.setAttribute("aria-label", "Snooze…");
    snooze.addEventListener("click", () => this.actions.snoozeMenu(snooze, [item], finish));
    row.append(snooze);
    add("Done", "praxis-reminder-done mod-cta", () => this.actions.done(item), "Mark the task done");
    return row;
  }

  /**
   * Takes down reminders that no longer stand (0.8.5): their task was done, deleted or changed.
   * Rows go from the missed card, which goes once it's empty.
   */
  prune(live: (item: QueueItem) => boolean): void {
    for (const [key, item] of [...this.items]) {
      if (live(item)) continue;
      this.items.delete(key);
      if (this.cards.has(key)) this.remove(key);
    }
    const gone = this.missed.filter((i) => !live(i));
    for (const i of gone) this.dropRow(i.key);
  }

  remove(key: string): void {
    this.items.delete(key);
    if (key === "missed") this.missed = [];
    const card = this.cards.get(key);
    if (!card) return;
    this.cards.delete(key);
    card.classList.remove("is-shown");
    window.setTimeout(() => card.remove(), 150);
  }

  destroy(): void {
    this.missed = [];
    this.cards.clear();
    this.items.clear();
    this.stack?.remove();
    this.stack = undefined;
  }
}
