import { Modal, Platform } from "obsidian";

/**
 * Phones (0.9.5): keeps a window in the space above the keyboard (the styles do that, with Obsidian's
 * own --keyboard-height), and the field in use in view when that space changes.
 */
export function keepAboveKeyboard(modal: Modal, scroller: HTMLElement): () => void {
  if (!Platform.isPhone || typeof ResizeObserver === "undefined") return () => undefined;
  modal.containerEl?.addClass("praxis-above-keyboard");
  const show = () => {
    const field = scroller.ownerDocument.activeElement;
    if (field && field !== scroller && scroller.contains(field)) field.scrollIntoView({ block: "nearest" });
  };
  const seen = new ResizeObserver(show);
  seen.observe(scroller);
  return () => seen.disconnect();
}
