import { MarkdownRenderChild, setIcon } from "obsidian";
import { queryMarkdown } from "../export/copyText";
import { emptyResultHint, parseQuery, runQuery } from "../query/query";
import { handleLinks, renderResult } from "./render";
import type PraxisPlugin from "../main";

/** Renders a ```praxis code block as a live task list. */
export class QueryBlock extends MarkdownRenderChild {
  constructor(
    containerEl: HTMLElement,
    private source: string,
    private sourcePath: string,
    private plugin: PraxisPlugin,
  ) {
    super(containerEl);
  }

  onload(): void {
    this.containerEl.addClass("praxis-query-block");
    handleLinks(this.plugin.app, this.containerEl, () => this.sourcePath);
    this.registerEvent(this.plugin.index.on("changed", () => this.render()));
    this.render();
  }

  private render(): void {
    const el = this.containerEl;
    el.empty();
    if (!this.plugin.index.ready) {
      el.createDiv({ cls: "praxis-empty", text: "Praxis is reading your tasks…" });
      return;
    }
    const host = this.plugin.host();
    const ctx = { today: host.today, model: host.model, queryPath: this.sourcePath };
    const query = parseQuery(this.source, ctx);
    const result = runQuery(query, host.model.tasks, ctx);
    const hint = result.shown ? undefined : emptyResultHint(this.source, host.model.tasks, ctx);
    renderResult(host, el, query, result, this, { emptyHint: hint });
    // 0.8.10: a small copy button in the corner copies the results as Markdown.
    if (result.shown && !query.hidden.has("copy button")) {
      const b = el.createEl("button", { cls: "praxis-copy-button clickable-icon", attr: { "aria-label": "Copy these tasks" } });
      setIcon(b, "copy");
      el.prepend(b);
      const title = this.sourcePath.split("/").pop()!.replace(/\.md$/, "");
      b.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        void this.plugin.copyTasks(queryMarkdown(result, { title, today: host.today }));
      });
    }
  }
}
