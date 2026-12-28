import { setProjectColour } from "../ui/ink";
import { matchProjects } from "../nl/fieldSuggest";
import { projectStamp } from "../ui/iconPicker";
import {
  App,
  Editor,
  EditorPosition,
  EditorSuggest,
  EditorSuggestContext,
  EditorSuggestTriggerInfo,
} from "obsidian";
import { displayName } from "../model/build";
import { Model, Project } from "../model/types";
import { isTaskLine } from "../task/parse";
import { projectColour } from "../ui/render";

/** Typing + in a task line lists projects; choosing one inserts its short name. */
export class ProjectSuggest extends EditorSuggest<Project> {
  constructor(
    app: App,
    private model: () => Model,
  ) {
    super(app);
    this.limit = 30;
  }

  onTrigger(cursor: EditorPosition, editor: Editor): EditorSuggestTriggerInfo | null {
    const line = editor.getLine(cursor.line);
    if (!isTaskLine(line)) return null;
    const before = line.slice(0, cursor.ch);
    const m = /(^|\s)\+([\p{L}\p{N}_-]*)$/u.exec(before);
    if (!m) return null;
    // Only after the checkbox.
    const box = line.indexOf("] ");
    const start = m.index + m[1].length;
    if (box < 0 || start <= box) return null;
    return { start: { line: cursor.line, ch: start }, end: cursor, query: m[2] };
  }

  getSuggestions(ctx: EditorSuggestContext): Project[] {
    return matchProjects(this.model().projects.values(), ctx.query);
  }

  renderSuggestion(p: Project, el: HTMLElement): void {
    el.addClass("praxis-project-suggestion");
    const colour = projectColour(p);
    if (colour) setProjectColour(el, colour);
    projectStamp(el, p).addClass("is-small");
    el.createSpan({ cls: "praxis-suggest-short", text: p.short });
    el.createSpan({ cls: "praxis-suggest-title", text: displayName(p) });
  }

  selectSuggestion(p: Project): void {
    const ctx = this.context;
    if (!ctx) return;
    const line = ctx.editor.getLine(ctx.end.line);
    const nextChar = line.charAt(ctx.end.ch);
    const insert = `+${p.short}${nextChar === " " ? "" : " "}`;
    ctx.editor.replaceRange(insert, ctx.start, ctx.end);
    ctx.editor.setCursor({ line: ctx.end.line, ch: ctx.start.ch + insert.length + (nextChar === " " ? 1 : 0) });
  }
}
