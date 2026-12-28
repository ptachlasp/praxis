/** Obsidian for Android's bottom row, in its own pixels: the bar's margins and padding, one of its
 * buttons, and the space its "+" takes at the end (with its margin). */
const ROW = { bar: 32, button: 48, spare: 112, plus: 72 };
/** Praxis's button: Obsidian's size, and the least it narrows to. */
export const FAB = 56;
const FAB_LEAST = 48;

/**
 * Where Praxis's button goes beside Obsidian's "+" (0.9.2): its width and its distance from the end
 * edge, or null when the bar's buttons leave no room. Counts every button the bar can show, since
 * back and forward come and go.
 */
export function besidePlus(width: number, buttons: number): { width: number; end: number } | null {
  const shown = Math.min(buttons, Math.floor((width - ROW.spare) / ROW.button));
  const room = width - ROW.plus - (ROW.bar + shown * ROW.button);
  const own = Math.min(FAB, room - 16);
  if (own < FAB_LEAST) return null;
  return { width: own, end: ROW.plus + Math.min(12, (room - own) / 2) };
}
