import { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";

/**
 * Watches for task lines you've just edited. When the cursor leaves such a line,
 * its text is passed on, so unknown +names can be asked about without
 * interrupting typing.
 */
export function editedLineWatcher(onLeave: (lineText: string) => void): Extension {
  return ViewPlugin.fromClass(
    class {
      /** Start positions of lines edited while the cursor was on them. */
      private dirty: number[] = [];

      update(u: ViewUpdate) {
        const state = u.state;
        if (u.docChanged) {
          this.dirty = this.dirty.map((p) => u.changes.mapPos(p));
          const typed = u.transactions.some((t) => t.isUserEvent("input") || t.isUserEvent("delete"));
          if (typed) {
            u.changes.iterChangedRanges((_fa, _ta, fromB, toB) => {
              const first = state.doc.lineAt(fromB).number;
              const last = state.doc.lineAt(Math.min(toB, state.doc.length)).number;
              for (let n = first; n <= last; n++) {
                const from = state.doc.line(n).from;
                if (!this.dirty.includes(from)) this.dirty.push(from);
              }
            });
          }
        }
        if (!this.dirty.length || !(u.selectionSet || u.docChanged)) return;
        const current = state.doc.lineAt(state.selection.main.head).number;
        const leaving = this.dirty.filter((p) => p <= state.doc.length && state.doc.lineAt(p).number !== current);
        if (!leaving.length) return;
        this.dirty = this.dirty.filter((p) => !leaving.includes(p));
        const texts = [...new Set(leaving.map((p) => state.doc.lineAt(p).text))];
        // Outside the update cycle: the callback may open a window.
        window.setTimeout(() => texts.forEach(onLeave), 0);
      }
    },
  );
}

export type { EditorView };
