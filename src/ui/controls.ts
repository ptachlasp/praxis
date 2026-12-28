/**
 * The controls kit (0.8.15): one look for every switch, chip and menu in Praxis.
 *
 * - Segmented control (pick one of two to five): a sunken track with a white thumb that slides to
 *   the chosen option. Any container whose buttons mark the chosen one with `is-active`,
 *   `aria-pressed="true"` or `aria-checked="true"` can become one with `segmented()`; the thumb
 *   follows on its own when the mark moves or the size changes.
 * - Chips (turn things on and off): round, with the option's own colour as a dot when off and a
 *   tint and tick when on. `chip()` adds the dot and tick to a button.
 * - Badges (facts, not clickable) and buttons are CSS only (`.praxis-badge`, `mod-cta`,
 *   `clickable-icon`).
 *
 * No `obsidian` import, so the pure parts can be unit-tested.
 */

/** A segment's place, as measured: left edge and width (px), and whether it's the chosen one. */
export interface SegmentBox {
  left: number;
  width: number;
  active: boolean;
}

/** Where the thumb goes: over the chosen segment, or nowhere when none is chosen or it has no size. */
export function thumbBox(items: SegmentBox[]): { left: number; width: number } | null {
  const on = items.find((i) => i.active);
  if (!on || on.width <= 0) return null;
  return { left: on.left, width: on.width };
}

/** Whether a segment is the chosen one, whichever way its code marks it. */
export function isChosen(el: Element): boolean {
  return el.classList.contains("is-active") || el.getAttribute("aria-pressed") === "true" || el.getAttribute("aria-checked") === "true";
}

const THUMB = "praxis-seg-thumb";
const wired = new WeakSet<HTMLElement>();
/**
 * Where each keyed control's thumb last stood, per pane, so a control drawn afresh (views redraw
 * their toolbars on every change) slides from the old choice to the new one rather than appearing.
 */
const lastBox = new WeakMap<Element, Map<string, { left: number; width: number }>>();
const keys = new WeakMap<HTMLElement, string>();

function memory(track: HTMLElement): Map<string, { left: number; width: number }> | null {
  const key = keys.get(track);
  if (!key) return null;
  const scope = track.closest(".workspace-leaf, .modal, .praxis-view") ?? track.ownerDocument.body;
  let m = lastBox.get(scope);
  if (!m) lastBox.set(scope, (m = new Map<string, { left: number; width: number }>()));
  return m;
}

/** The track's segments: its own buttons, not the thumb. */
function segments(track: HTMLElement): HTMLElement[] {
  return Array.from(track.children).filter((c): c is HTMLElement => c.tagName === "BUTTON");
}

/**
 * Makes a full-width control's options fit (0.9.3). When they don't, `data-tight` is "room" (less
 * space round each option), then "names" (in Status only the chosen one says its name), then "snug"
 * (phones). Measured, so it depends on the theme's font and text size, not on a fixed width. (An attribute rather than
 * a class, as the watcher below follows classes.)
 */
function fitSegmented(track: HTMLElement): void {
  if (!track.classList.contains("is-full")) return;
  delete track.dataset.tight;
  for (const step of ["room", "names", "snug"]) {
    if (track.scrollWidth <= track.clientWidth) return;
    track.dataset.tight = step;
  }
}

/** Moves the thumb over the chosen segment (hidden when none is). */
export function syncSegmented(track: HTMLElement): void {
  fitSegmented(track);
  const thumb = track.querySelector<HTMLElement>(`:scope > .${THUMB}`);
  if (!thumb) return;
  const box = thumbBox(segments(track).map((b) => ({ left: b.offsetLeft, width: b.offsetWidth, active: isChosen(b) })));
  track.classList.toggle("has-thumb", !!box);
  if (!box) {
    thumb.style.removeProperty("width");
    return;
  }
  thumb.style.transform = `translateX(${box.left}px)`;
  thumb.style.width = `${box.width}px`;
  memory(track)?.set(keys.get(track)!, box);
}

/**
 * Makes `track` a segmented control: adds the class, the thumb, and watchers that keep the thumb
 * on the chosen segment. Safe to call again on the same element. Returns `track`.
 */
export function segmented(track: HTMLElement, opts: { full?: boolean; label?: string; key?: string } = {}): HTMLElement {
  if (opts.key) keys.set(track, opts.key);
  track.classList.add("praxis-seg");
  if (opts.full) track.classList.add("is-full");
  if (opts.label && !track.getAttribute("aria-label")) track.setAttribute("aria-label", opts.label);
  if (!track.querySelector(`:scope > .${THUMB}`)) {
    const thumb = track.ownerDocument.createElement("span");
    thumb.className = THUMB;
    thumb.setAttribute("aria-hidden", "true");
    track.prepend(thumb);
  }
  for (const b of segments(track)) b.classList.add("praxis-seg-item");
  if (wired.has(track)) {
    syncSegmented(track);
    return track;
  }
  wired.add(track);
  const win = track.ownerDocument.defaultView;
  // Placed without sliding the first time, so a redrawn toolbar doesn't animate in from the left;
  // a keyed control starts where its last copy in this pane stood, then slides to the new choice.
  track.classList.add("is-placing");
  const sync = () => syncSegmented(track);
  const before = opts.key ? memory(track)?.get(opts.key) : undefined;
  const thumb = track.querySelector<HTMLElement>(`:scope > .${THUMB}`)!;
  if (before) {
    track.classList.add("has-thumb");
    thumb.style.transform = `translateX(${before.left}px)`;
    thumb.style.width = `${before.width}px`;
  } else sync();
  win?.requestAnimationFrame?.(() => {
    track.classList.remove("is-placing");
    void track.offsetWidth;
    sync();
    // A theme's font can arrive after the first draw and change every width. (Not before the slide
    // above has started, or the thumb would jump.)
    void track.ownerDocument.fonts?.ready.then(sync);
  });
  if (win?.MutationObserver) {
    new win.MutationObserver(() => {
      for (const b of segments(track)) if (!b.classList.contains("praxis-seg-item")) b.classList.add("praxis-seg-item");
      sync();
    }).observe(track, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "aria-pressed", "aria-checked"] });
  }
  if (win?.ResizeObserver) new win.ResizeObserver(sync).observe(track);
  return track;
}

/** Colour names a chip or icon can take; each maps to one of Obsidian's colour variables. */
export type Tone = "accent" | "red" | "orange" | "yellow" | "green" | "cyan" | "blue" | "purple" | "pink" | "grey";

/** The tone for a project status (the defaults; any other status takes the accent). */
export function statusTone(id: string, finished = false): Tone {
  switch (id) {
    case "doing":
      return "blue";
    case "todo":
      return "purple";
    case "waiting":
      return "orange";
    case "done":
      return "green";
    case "cancelled":
      return "grey";
    default:
      return finished ? "grey" : "accent";
  }
}

/** The tone for a task status in the edit window. */
export function taskStatusTone(s: string): Tone {
  switch (s) {
    case "doing":
      return "blue";
    case "waiting":
      return "orange";
    case "done":
      return "green";
    case "cancelled":
      return "red";
    default:
      return "grey";
  }
}

/** The CSS colour for a tone, from the theme. */
export function toneColour(t: Tone): string {
  switch (t) {
    case "accent":
      return "var(--interactive-accent)";
    case "grey":
      return "var(--text-muted)";
    default:
      return `var(--color-${t})`;
  }
}

const TICK = "M5 12.5l4.5 4.5L19 7.5";

/**
 * Turns a button into a chip: round, its tone's dot when off, tinted with a tick when on. The
 * button keeps its own `is-active` / `aria-pressed`; the look follows them. Returns the button.
 */
export function chip(b: HTMLElement, tone: Tone = "accent", opts: { dot?: boolean } = {}): HTMLElement {
  b.classList.add("praxis-chip-toggle");
  b.style.setProperty("--praxis-chip-colour", toneColour(tone));
  if (b.querySelector(":scope > .praxis-chip-mark")) return b;
  const doc = b.ownerDocument;
  const mark = doc.createElement("span");
  mark.className = "praxis-chip-mark";
  mark.setAttribute("aria-hidden", "true");
  if (opts.dot !== false) {
    const dot = doc.createElement("span");
    dot.className = "praxis-chip-dot";
    mark.appendChild(dot);
  } else mark.classList.add("no-dot");
  const NS = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "praxis-chip-tick");
  const p = doc.createElementNS(NS, "path");
  p.setAttribute("d", TICK);
  p.setAttribute("fill", "none");
  p.setAttribute("stroke", "currentColor");
  p.setAttribute("stroke-width", "3");
  p.setAttribute("stroke-linecap", "round");
  p.setAttribute("stroke-linejoin", "round");
  svg.appendChild(p);
  mark.appendChild(svg);
  b.prepend(mark);
  return b;
}
