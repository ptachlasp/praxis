import { EditorSelection, Extension, Prec, StateEffect, StateField, Transaction } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, keymap, WidgetType } from "@codemirror/view";
import { GuideTrigger, guideTriggerInLine, offerLabel } from "../nl/guide";
import { GuideStrip } from "../ui/guideStrip";

/**
 * The fill-in strip in a note (0.8). Typing a repeat ("every day"), a keyword ("recur") or "span"
 * at the end of a task line shows the strip under the line; "from" only offers it. Tab moves the
 * cursor into the strip, Escape closes it and leaves the text as typed.
 */

export interface GuideOptions {
  today: () => string;
  linkDates: () => boolean;
  enabled?: () => boolean;
  /** The time for date-only reminders (0.8.7). */
  remindTime?: () => string;
}

interface ActiveGuide {
  trigger: GuideTrigger;
  lineFrom: number;
  lineTo: number;
  head: number;
  /** False while only offered ("from"): a pill, until Tab or a tap opens the strip. */
  open: boolean;
}

const closeGuide = StateEffect.define<null>();
const openGuide = StateEffect.define<null>();
const strips = new WeakMap<HTMLElement, GuideStrip>();

const keyOf = (g: ActiveGuide) => {
  const t = g.trigger;
  return [t.kind, t.from, t.to, t.repeat ?? "", t.date ?? "", t.time ?? "", g.lineFrom, g.open].join("|");
};

function finish(view: EditorView, g: ActiveGuide, insert: string): void {
  const from = g.lineFrom + g.trigger.from;
  const to = g.lineFrom + g.trigger.to;
  view.dispatch({
    changes: { from, to, insert },
    selection: EditorSelection.cursor(from + insert.length),
    effects: closeGuide.of(null),
    userEvent: "input.complete.praxis",
  });
  view.focus();
}

class StripWidget extends WidgetType {
  constructor(
    private guide: ActiveGuide,
    private opts: GuideOptions,
  ) {
    super();
  }
  eq(other: StripWidget): boolean {
    return keyOf(other.guide) === keyOf(this.guide);
  }
  toDOM(view: EditorView): HTMLElement {
    const strip = new GuideStrip(this.guide.trigger, {
      today: this.opts.today,
      linkDates: this.opts.linkDates,
      onDone: (insert) => finish(view, this.guide, insert),
      remindTime: this.opts.remindTime,
      onCancel: () => {
        view.dispatch({ effects: closeGuide.of(null) });
        view.focus();
      },
    });
    const el = strip.el;
    el.classList.add("praxis-guide-in-note");
    strips.set(el, strip);
    // Leaving the strip for somewhere other than the note closes it.
    el.addEventListener("focusout", () =>
      window.setTimeout(() => {
        if (!strip.focused && !view.hasFocus && el.isConnected) view.dispatch({ effects: closeGuide.of(null) });
      }, 150),
    );
    return el;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

class OfferWidget extends WidgetType {
  constructor(private trigger: GuideTrigger) {
    super();
  }
  eq(other: OfferWidget): boolean {
    return other.trigger.kind === this.trigger.kind;
  }
  toDOM(view: EditorView): HTMLElement {
    const el = createSpan();
    el.className = "praxis-hint is-guide-offer";
    el.setAttribute("aria-label", this.trigger.kind === "remind" ? "Press Tab (or tap) to fill in a reminder" : "Press Tab (or tap) to fill in a span");
    const label = createSpan();
    label.className = "praxis-hint-label";
    label.textContent = offerLabel(this.trigger);
    const key = createEl("kbd");
    key.className = "praxis-hint-key";
    key.textContent = "Tab";
    el.append(label, key);
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      enterGuide(view);
    });
    return el;
  }
  ignoreEvent(): boolean {
    return false;
  }
}

let activeField: StateField<ActiveGuide | null> | null = null;

function guideField(opts: GuideOptions) {
  return StateField.define<ActiveGuide | null>({
    create: () => null,
    update(value, tr: Transaction) {
      if (tr.effects.some((e) => e.is(closeGuide))) return null;
      if (opts.enabled && !opts.enabled()) return null;
      if (value && tr.effects.some((e) => e.is(openGuide))) return { ...value, open: true };
      const sel = tr.state.selection;
      if (sel.ranges.length !== 1 || !sel.main.empty) return null;
      const head = sel.main.head;
      const typed = tr.docChanged && (tr.isUserEvent("input.type") || tr.isUserEvent("input.complete") || tr.isUserEvent("delete"));
      if (!typed) return value && !tr.docChanged && value.head === head ? value : null;
      // Our own writes (an accepted hint, a finished strip) don't open it again.
      if (tr.isUserEvent("input.complete.praxis")) return null;
      const line = tr.state.doc.lineAt(head);
      const trigger = guideTriggerInLine(line.text, head - line.from);
      return trigger ? { trigger, lineFrom: line.from, lineTo: line.to, head, open: !trigger.offer } : null;
    },
    provide: (f) =>
      EditorView.decorations.from(f, (g): DecorationSet => {
        if (!g) return Decoration.none;
        return g.open
          ? Decoration.set([Decoration.widget({ widget: new StripWidget(g, opts), block: true, side: 1 }).range(g.lineTo)])
          : Decoration.set([Decoration.widget({ widget: new OfferWidget(g.trigger), side: 1 }).range(g.head)]);
      }),
  });
}

/** Tab: the cursor goes into the strip's first box (an offered strip opens first). */
export function enterGuide(view: EditorView): boolean {
  if (!activeField) return false;
  const g = view.state.field(activeField, false);
  if (!g) return false;
  if (!g.open) view.dispatch({ effects: openGuide.of(null) });
  const focus = () => {
    const el = view.dom.querySelector<HTMLElement>(".praxis-guide-in-note");
    const strip = el ? strips.get(el) : undefined;
    strip?.focusFirst();
    return !!strip;
  };
  if (!focus()) window.setTimeout(focus, 0);
  return true;
}

function escapeGuide(view: EditorView): boolean {
  if (!activeField || !view.state.field(activeField, false)) return false;
  view.dispatch({ effects: closeGuide.of(null) });
  // Not "handled": a date hint showing at the same time closes on the same Escape.
  return false;
}

/** True while the cursor is in a strip in this editor (the line under it is still being written). */
export function guideHasFocus(view: EditorView): boolean {
  const active = view.dom.ownerDocument.activeElement;
  return !!active && view.dom.contains(active) && !!(active as HTMLElement).closest?.(".praxis-guide");
}

export function guideExtension(opts: GuideOptions): Extension {
  const field = guideField(opts);
  activeField = field;
  return [
    field,
    Prec.highest(
      keymap.of([
        { key: "Tab", run: enterGuide },
        { key: "Escape", run: escapeGuide },
      ]),
    ),
  ];
}
