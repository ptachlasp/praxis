import { EditorSelection, Extension, Prec, StateEffect, StateField, Transaction } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, keymap, WidgetType } from "@codemirror/view";
import { suggestTyping, Suggestion } from "../nl/suggest";

/** A suggestion at an absolute document position. */
export interface ActiveHint extends Suggestion {
  lineFrom: number;
  /** Cursor position the hint belongs to. */
  head: number;
}

export interface HintOptions {
  today: () => string;
  linkDates: () => boolean;
  /** Off: no hint is shown (0.8 setting). */
  enabled?: () => boolean;
}

const dismiss = StateEffect.define<null>();

class HintWidget extends WidgetType {
  constructor(private hint: ActiveHint) {
    super();
  }
  eq(other: HintWidget): boolean {
    return other.hint.label === this.hint.label && other.hint.insert === this.hint.insert;
  }
  toDOM(view: EditorView): HTMLElement {
    const el = createSpan();
    el.className = "praxis-hint";
    // A message only (e.g. a time after a span): no arrow, no Tab, nothing to tap.
    if (this.hint.kind === "notice") {
      el.classList.add("is-notice");
      el.textContent = this.hint.label;
      return el;
    }
    // Already written the Praxis way: just the ✓ and what it means (0.7.11).
    if (this.hint.label.startsWith("✓")) {
      el.classList.add("is-confirmed");
      el.textContent = this.hint.label;
      return el;
    }
    el.setAttribute("aria-label", "Press Tab (or tap) to use this date");
    const label = createSpan();
    label.className = "praxis-hint-label";
    label.textContent = `→ ${this.hint.label}`;
    const key = createEl("kbd");
    key.className = "praxis-hint-key";
    key.textContent = "Tab";
    el.append(label, key);
    // Tapping the hint accepts it (phones have no Tab key).
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      acceptHint(view);
    });
    return el;
  }
  ignoreEvent(): boolean {
    return false;
  }
}

/**
 * Works out the hint after each change. Hints appear while typing or deleting (at the end of a
 * task line, or before its metadata) and go away when the cursor moves or Escape is pressed.
 */
export function hintField(opts: HintOptions) {
  return StateField.define<ActiveHint | null>({
    create: () => null,
    update(value, tr: Transaction) {
      if (tr.effects.some((e) => e.is(dismiss))) return null;
      if (opts.enabled && !opts.enabled()) return null;
      const sel = tr.state.selection;
      if (sel.ranges.length !== 1 || !sel.main.empty) return null;
      const head = sel.main.head;
      // Typing and deleting both look again, so Backspace back to "3pm" brings the hint back.
      const typed = tr.docChanged && (tr.isUserEvent("input.type") || tr.isUserEvent("input.complete") || tr.isUserEvent("delete"));
      if (!typed) {
        // Keep an existing hint only if nothing moved.
        return value && !tr.docChanged && value.head === head ? value : null;
      }
      const line = tr.state.doc.lineAt(head);
      const s = suggestTyping(line.text, head - line.from, opts.today(), opts.linkDates());
      return s ? { ...s, lineFrom: line.from, head } : null;
    },
    provide: (f) =>
      EditorView.decorations.from(f, (hint): DecorationSet =>
        hint ? Decoration.set([Decoration.widget({ widget: new HintWidget(hint), side: 1 }).range(hint.head)]) : Decoration.none,
      ),
  });
}

let activeField: StateField<ActiveHint | null> | null = null;

/** Replaces the typed phrase with the suggestion. Returns false if there was nothing to accept. */
export function acceptHint(view: EditorView): boolean {
  if (!activeField) return false;
  const hint = view.state.field(activeField, false);
  if (!hint || hint.kind === "notice") return false;
  const from = hint.lineFrom + hint.from;
  const to = hint.lineFrom + hint.to;
  // Typed a space after the phrase: the cursor stays after it.
  const gap = Math.max(0, hint.head - to);
  view.dispatch({
    changes: { from, to, insert: hint.insert },
    selection: EditorSelection.cursor(from + hint.insert.length + gap),
    effects: dismiss.of(null),
    userEvent: "input.complete.praxis",
  });
  return true;
}

const dismissListeners = new Set<(view: EditorView) => void>();

/** Told when Escape dismisses a hint (the line is to stay as typed). Returns a function to stop. */
export function onHintDismissed(fn: (view: EditorView) => void): () => void {
  dismissListeners.add(fn);
  return () => dismissListeners.delete(fn);
}

function dismissHint(view: EditorView): boolean {
  if (!activeField || !view.state.field(activeField, false)) return false;
  view.dispatch({ effects: dismiss.of(null) });
  dismissListeners.forEach((fn) => fn(view));
  return true;
}

export function hintExtension(opts: HintOptions): Extension {
  const field = hintField(opts);
  activeField = field;
  return [
    field,
    Prec.highest(
      keymap.of([
        { key: "Tab", run: acceptHint },
        { key: "Escape", run: dismissHint },
      ]),
    ),
  ];
}
