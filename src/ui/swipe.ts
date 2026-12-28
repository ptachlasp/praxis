/** How far a finger must travel up or down on a picker to count as a swipe. */
export const SWIPE = 24;

/**
 * Which option a vertical swipe picks: up for the next, down for the previous, stopping at the
 * ends. Undefined when the movement wasn't a vertical swipe or there's nowhere to go.
 */
export function swipeStep(dx: number, dy: number, current: number, count: number): number | undefined {
  if (Math.abs(dy) < SWIPE || Math.abs(dy) <= Math.abs(dx)) return undefined;
  const next = current + (dy < 0 ? 1 : -1);
  return next >= 0 && next < count ? next : undefined;
}

/** How far a finger must travel sideways to change the date, in pixels. */
export const SWIPE_ACROSS = 56;

/** Touches this near the screen's edges are left to Obsidian, in pixels. */
const EDGE_ZONE = 20;

/** Which way a sideways swipe goes: left for the next dates, right for the previous; 0 when it wasn't one. */
export function swipeAcross(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < SWIPE_ACROSS || Math.abs(dx) < Math.abs(dy) * 1.6) return 0;
  return dx < 0 ? 1 : -1;
}

/**
 * Calls `go` for sideways swipes on `el` while `on()` holds (0.8.18). Obsidian opens its side panels
 * with the same movement, so while it's on the touches stay here, except from the screen's edges.
 */
export function swipeSideways(el: HTMLElement, on: () => boolean, go: (dir: -1 | 1, from: HTMLElement) => void): void {
  let start: { x: number; y: number; from: HTMLElement } | null = null;
  let across = false;
  el.addEventListener(
    "touchstart",
    (e) => {
      start = null;
      across = false;
      if (!on() || e.touches.length !== 1) return;
      const { clientX: x, clientY: y } = e.touches[0];
      if (x < EDGE_ZONE || x > window.innerWidth - EDGE_ZONE) return;
      e.stopPropagation();
      start = { x, y, from: e.target as HTMLElement };
    },
    { passive: true },
  );
  el.addEventListener(
    "touchmove",
    (e) => {
      if (!start) return;
      const dx = Math.abs(e.touches[0].clientX - start.x);
      const dy = Math.abs(e.touches[0].clientY - start.y);
      if (!across && dy > 10 && dy > dx) start = null; // scrolling
      else if (dx > 10) across = true;
      if (across) e.stopPropagation();
    },
    { passive: true },
  );
  el.addEventListener("touchend", (e) => {
    const s = start;
    start = null;
    if (!s || !across) return;
    e.stopPropagation();
    const dir = swipeAcross(e.changedTouches[0].clientX - s.x, e.changedTouches[0].clientY - s.y);
    if (!dir) return;
    e.preventDefault(); // no tap on what the finger was over
    go(dir, s.from);
  });
  el.addEventListener("touchcancel", () => (start = null));
}

/** The new dates come in from the side they were swiped from. */
export function slideIn(el: HTMLElement, dir: -1 | 1): void {
  if (!el.animate || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  el.animate([{ transform: `translateX(${dir * 28}px)`, opacity: 0.4 }, { transform: "none", opacity: 1 }], { duration: 160, easing: "ease-out" });
}
