import { setProjectColour } from "../ui/ink";
import { syntaxTree } from "@codemirror/language";
import { Extension, RangeSetBuilder, StateEffect } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate, WidgetType } from "@codemirror/view";
import { editorLivePreviewField } from "obsidian";
import { Model } from "../model/types";
import { ChipSpec, chipSpecs, noteLineChip } from "./chipSpecs";

/** Sent to every editor when the task index changes, so project colours stay current. */
export const refreshChips = StateEffect.define<null>();

const ICONS: Partial<Record<ChipSpec["kind"], string>> = {
  date: "📅",
  deadline: "⚑",
  repeat: "↻",
  remind: "🔔",
  done: "✓",
  note: "🗒",
};

class ChipWidget extends WidgetType {
  constructor(private spec: ChipSpec) {
    super();
  }
  eq(other: ChipWidget): boolean {
    const a = this.spec;
    const b = other.spec;
    return a.kind === b.kind && a.label === b.label && a.colour === b.colour && a.state === b.state && a.title === b.title;
  }
  toDOM(): HTMLElement {
    const s = this.spec;
    const el = createSpan();
    el.className = `praxis-lp-chip praxis-lp-${s.kind}${s.state ? ` is-${s.state}` : ""}`;
    if (s.colour) setProjectColour(el, s.colour);
    if (s.title) el.setAttribute("aria-label", s.title);
    const icon = ICONS[s.kind];
    if (icon) {
      const i = createSpan();
      i.className = "praxis-lp-icon";
      i.textContent = icon;
      el.append(i);
    }
    el.append(s.label);
    return el;
  }
  // Let clicks through, so clicking a chip puts the cursor on the line and shows the raw text.
  ignoreEvent(): boolean {
    return false;
  }
}

const HIDE = Decoration.replace({});

function inCodeOrFrontmatter(view: EditorView, pos: number): boolean {
  let node = syntaxTree(view.state).resolveInner(pos, 1) as { name: string; parent: unknown } | null;
  for (let i = 0; node && i < 6; i++) {
    if (/codeblock|frontmatter|hmd-codeblock|inline-code/i.test(node.name)) return true;
    node = node.parent as typeof node;
  }
  return false;
}

export interface ChipOptions {
  model: () => Model;
  today: () => string;
  colourOf: (path: string) => string | undefined;
  /** Editors currently showing chips, so the plugin can refresh them. */
  views: Set<EditorView>;
}

export function chipsExtension(opts: ChipOptions): Extension {
  const build = (view: EditorView): DecorationSet => {
    if (!view.state.field(editorLivePreviewField, false)) return Decoration.none;
    const builder = new RangeSetBuilder<Decoration>();
    const doc = view.state.doc;
    const sel = view.state.selection.ranges;
    const model = opts.model();
    const today = opts.today();
    for (const { from, to } of view.visibleRanges) {
      let pos = from;
      while (pos <= to) {
        const line = doc.lineAt(pos);
        pos = line.to + 1;
        // The line being edited shows its raw text.
        if (sel.some((r) => r.from <= line.to && r.to >= line.from)) continue;
        if (!/\[.\]/.test(line.text)) {
          // A task's note under it (0.8.12): "note:" shown as a small label.
          if (!/note:/i.test(line.text) || inCodeOrFrontmatter(view, line.from)) continue;
          const spec = noteLineChip((n) => (n >= 1 && n <= doc.lines ? doc.line(n).text : undefined), line.number);
          if (spec) builder.add(line.from + spec.from, line.from + spec.to, Decoration.replace({ widget: new ChipWidget(spec) }));
          continue;
        }
        if (inCodeOrFrontmatter(view, line.from)) continue;
        for (const spec of chipSpecs(line.text, model, today, opts.colourOf)) {
          const deco = spec.kind === "hidden" ? HIDE : Decoration.replace({ widget: new ChipWidget(spec) });
          builder.add(line.from + spec.from, line.from + spec.to, deco);
        }
      }
    }
    return builder.finish();
  };

  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(private view: EditorView) {
        this.decorations = build(view);
        opts.views.add(view);
      }
      update(u: ViewUpdate) {
        const modeChanged =
          u.startState.field(editorLivePreviewField, false) !== u.state.field(editorLivePreviewField, false);
        const refreshed = u.transactions.some((t) => t.effects.some((e) => e.is(refreshChips)));
        if (u.docChanged || u.viewportChanged || u.selectionSet || modeChanged || refreshed) {
          this.decorations = build(u.view);
        }
      }
      destroy() {
        opts.views.delete(this.view);
      }
    },
    { decorations: (v) => v.decorations },
  );
}
