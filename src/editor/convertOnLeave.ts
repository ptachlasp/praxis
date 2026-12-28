import { Extension, Transaction } from "@codemirror/state";
import { guideHasFocus } from "./guide";
import { EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { convertOnLeave, Suggestion } from "../nl/suggest";
import { onHintDismissed } from "./hint";

export interface ConvertOptions {
  enabled: () => boolean;
  today: () => string;
  linkDates: () => boolean;
  /** Told after a line was rewritten, with a way to put the typed text back. */
  converted: (s: Suggestion, undo: () => void) => void;
}

/** The user event Praxis's own rewrite carries, so it isn't taken for typing. */
export const CONVERT_EVENT = "praxis.convert";

/**
 * Rewrites a task line typed in plain words when the cursor leaves it (0.7.8), as if Tab had been
 * pressed on the hint: "2026-11-07 08:00 every day for 4 days" becomes "… every day until
 * 2026-11-10". Only lines typed on just now; Escape on the hint keeps that line as typed.
 */
export function convertOnLeaveExtension(o: ConvertOptions): Extension {
  return ViewPlugin.fromClass(
    class {
      /** Start positions of lines typed on since the cursor arrived. */
      private dirty: number[] = [];
      /** Lines where Escape said "leave it as typed". */
      private kept = new Set<number>();
      private stopListening: () => void;

      constructor(private view: EditorView) {
        this.stopListening = onHintDismissed((v) => {
          if (v !== this.view) return;
          this.kept.add(v.state.doc.lineAt(v.state.selection.main.head).from);
        });
      }

      destroy() {
        this.stopListening();
      }

      update(u: ViewUpdate) {
        const state = u.state;
        if (u.docChanged) {
          const map = (p: number) => u.changes.mapPos(p);
          this.dirty = this.dirty.map(map);
          this.kept = new Set([...this.kept].map(map));
          const typed = u.transactions.some((t) => !t.isUserEvent(CONVERT_EVENT) && (t.isUserEvent("input") || t.isUserEvent("delete")));
          if (typed) {
            u.changes.iterChangedRanges((_fa, _ta, fromB, toB) => {
              const first = state.doc.lineAt(fromB).number;
              const last = state.doc.lineAt(Math.min(toB, state.doc.length)).number;
              for (let n = first; n <= last; n++) {
                const from = state.doc.line(n).from;
                this.kept.delete(from);
                if (!this.dirty.includes(from)) this.dirty.push(from);
              }
            });
          }
        }
        if (!this.dirty.length || !(u.selectionSet || u.docChanged || u.focusChanged)) return;
        // Leaving the editor altogether counts as leaving the line.
        const away = u.focusChanged && !u.view.hasFocus;
        const current = state.doc.lineAt(state.selection.main.head).number;
        const leaving = this.dirty.filter((p) => p <= state.doc.length && (away || state.doc.lineAt(p).number !== current));
        if (!leaving.length) return;
        this.dirty = this.dirty.filter((p) => !leaving.includes(p));
        const go = leaving.filter((p) => !this.kept.has(p));
        leaving.forEach((p) => this.kept.delete(p));
        if (!go.length || !o.enabled()) return;
        // Outside the update cycle: a view can't be changed while it updates.
        window.setTimeout(() => go.forEach((p) => this.convert(p)), 0);
      }

      private convert(pos: number) {
        const view = this.view;
        const doc = view.state.doc;
        if (pos > doc.length) return;
        const line = doc.lineAt(pos);
        // The cursor may have come back meanwhile: then it's still being typed, and leaving it
        // again converts it.
        // So is a line whose fill-in strip has the cursor (0.8).
        if ((view.hasFocus || guideHasFocus(view)) && doc.lineAt(view.state.selection.main.head).number === line.number) {
          if (!this.dirty.includes(line.from)) this.dirty.push(line.from);
          return;
        }
        const s = convertOnLeave(line.text, o.today(), o.linkDates());
        if (!s) return;
        const from = line.from + s.from;
        const to = line.from + s.to;
        const typed = line.text.slice(s.from, s.to);
        view.dispatch({
          changes: { from, to, insert: s.insert },
          userEvent: CONVERT_EVENT,
          annotations: Transaction.addToHistory.of(true),
        });
        // Undo from the message: only if the text is still as Praxis wrote it.
        let at = from;
        const undo = () => {
          const d = view.state.doc;
          if (at + s.insert.length > d.length || d.sliceString(at, at + s.insert.length) !== s.insert) return;
          view.dispatch({ changes: { from: at, to: at + s.insert.length, insert: typed }, userEvent: CONVERT_EVENT });
        };
        o.converted(s, () => {
          at = findAgain(view, at, s.insert);
          undo();
        });
      }
    },
  );
}

/** The rewritten text's position now, searching near where it was (lines above may have changed). */
function findAgain(view: EditorView, at: number, text: string): number {
  const doc = view.state.doc.toString();
  if (doc.slice(at, at + text.length) === text) return at;
  const before = doc.lastIndexOf(text, at);
  const after = doc.indexOf(text, at);
  if (before < 0) return after;
  if (after < 0) return before;
  return at - before <= after - at ? before : after;
}
