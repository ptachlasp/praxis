/**
 * "Open Praxis Calendar" on Obsidian's New tab screen (0.7.11). Obsidian has no API for this, so it
 * adds an item to the screen's own list of actions. If Obsidian changes that screen, nothing is
 * added and nothing breaks.
 *
 * 0.7.12: the item is a copy of one of Obsidian's own actions (same element, classes and inner
 * layout, so it follows the theme), with its label and icon swapped for Praxis's. With nothing to
 * copy, it's a plain item as before.
 */
export const NEW_TAB_ACTION = "praxis-empty-action";
const LABEL = "Open Praxis Calendar";
const ICON = "calendar-days";

/** Adds the action to one New tab screen. Returns true if it was added. */
export function addNewTabAction(container: HTMLElement | undefined, open: () => void, setIcon?: (el: HTMLElement, icon: string) => void): boolean {
  try {
    const list = container?.querySelector<HTMLElement>(".empty-state-action-list");
    if (!list || list.querySelector(`.${NEW_TAB_ACTION}`)) return false;
    const actions = Array.from(list.querySelectorAll<HTMLElement>(":scope > .empty-state-action"));
    const close = actions.find((c) => /^close\b/i.test(c.textContent?.trim() ?? ""));
    // Copy a plain action (not Close, not one picked out as the main action), else any but Close.
    const plain = (a: HTMLElement) => a !== close && !/\bmod-(cta|warning)\b/.test(a.className);
    const template = actions.find(plain) ?? actions.find((a) => a !== close) ?? actions[0];
    const item = template ? copyAction(template, setIcon) : plainAction();
    item.classList.add(NEW_TAB_ACTION);
    if (!item.matches("button, a") && !item.hasAttribute("role")) item.setAttribute("role", "button");
    if (!item.matches("button, a") && !item.hasAttribute("tabindex")) item.setAttribute("tabindex", "0");
    item.setAttribute("aria-label", LABEL);
    item.addEventListener("click", (e) => {
      e.preventDefault();
      open();
    });
    item.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open();
      }
    });
    // Before "Close", if it's there, so closing stays last.
    list.insertBefore(item, close ?? null);
    matchWidth(item, actions);
    return true;
  } catch {
    return false;
  }
}

function plainAction(): HTMLElement {
  const item = createDiv();
  item.className = "empty-state-action";
  item.textContent = LABEL;
  return item;
}

/** A copy of one of Obsidian's actions with Praxis's label and icon. */
function copyAction(template: HTMLElement, setIcon?: (el: HTMLElement, icon: string) => void): HTMLElement {
  const item = template.cloneNode(true) as HTMLElement;
  item.removeAttribute("id");
  for (const el of Array.from(item.querySelectorAll("[id]"))) el.removeAttribute("id");
  item.removeAttribute("aria-label");
  item.removeAttribute("data-tooltip-position");
  // The icon: keep its holder, draw the calendar in it.
  const svg = item.querySelector("svg");
  let iconHolder: HTMLElement | null = null;
  if (svg) {
    const parent = svg.parentElement!;
    if (parent !== item && parent.children.length === 1) {
      iconHolder = parent;
      parent.replaceChildren();
    } else {
      iconHolder = createSpan();
      iconHolder.className = "praxis-empty-action-icon";
      parent.replaceChild(iconHolder, svg);
    }
    if (setIcon) setIcon(iconHolder, ICON);
  }
  // The label: the first piece of text says "Open Praxis Calendar"; the rest (a hotkey, say) goes.
  const walker = item.ownerDocument.createTreeWalker(item, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n.textContent ?? "").trim()) texts.push(n as Text);
  if (!texts.length) item.append(LABEL);
  texts.forEach((t, i) => {
    if (i === 0) {
      t.textContent = LABEL;
      return;
    }
    let el = t.parentElement;
    t.remove();
    // Drop elements left empty (no text, no icon), up to the item itself.
    while (el && el !== item && !(el.textContent ?? "").trim() && !el.querySelector("svg") && el !== iconHolder) {
      const up: HTMLElement | null = el.parentElement;
      el.remove();
      el = up;
    }
  });
  return item;
}

/** When Obsidian's actions all have the same width, the new one takes it too. */
function matchWidth(item: HTMLElement, actions: HTMLElement[]): void {
  const widths = actions.map((a) => a.getBoundingClientRect().width).filter((w) => w > 0);
  if (widths.length < 2 || Math.max(...widths) - Math.min(...widths) > 1) return;
  if (Math.abs(item.getBoundingClientRect().width - widths[0]) > 1) item.style.width = `${widths[0]}px`;
}
