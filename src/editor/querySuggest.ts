import { App, Editor, EditorPosition, EditorSuggest, EditorSuggestContext, EditorSuggestTriggerInfo } from "obsidian";
import { Model } from "../model/types";
import { Completion, completeQuery, completionStart, inPraxisBlock } from "../query/complete";

/** Suggestions while typing a query inside a ```praxis block: Tab or Enter takes one. */
export class QuerySuggest extends EditorSuggest<Completion> {
  constructor(
    app: App,
    private model: () => Model,
  ) {
    super(app);
    this.limit = 12;
    // Tab takes the suggestion too, as Enter does.
    this.scope?.register([], "Tab", (e) => {
      (this as unknown as { suggestions?: { useSelectedItem(e: KeyboardEvent): void } }).suggestions?.useSelectedItem(e);
      return false;
    });
  }

  onTrigger(cursor: EditorPosition, editor: Editor): EditorSuggestTriggerInfo | null {
    const line = editor.getLine(cursor.line);
    if (line.slice(cursor.ch).trim()) return null;
    if (!inPraxisBlock((n) => editor.getLine(n), cursor.line)) return null;
    const before = line.slice(0, cursor.ch);
    const from = completionStart(before);
    const typed = before.slice(from);
    if (!typed.trim()) return null;
    return { start: { line: cursor.line, ch: from }, end: cursor, query: typed };
  }

  getSuggestions(ctx: EditorSuggestContext): Completion[] {
    return completeQuery(ctx.query, this.model(), this.limit);
  }

  renderSuggestion(item: Completion, el: HTMLElement): void {
    el.addClass("praxis-query-suggestion");
    el.setText(item.insert);
  }

  selectSuggestion(item: Completion): void {
    const ctx = this.context;
    if (!ctx) return;
    const text = item.insert + (item.more ? " " : "");
    ctx.editor.replaceRange(text, ctx.start, ctx.end);
    ctx.editor.setCursor({ line: ctx.start.line, ch: ctx.start.ch + text.length });
  }
}
