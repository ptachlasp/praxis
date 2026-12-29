import { App, Modal } from "obsidian";
import { SYNTAX } from "../model/welcome";

const GUIDE = "https://github.com/ptachlasp/praxis/blob/main/docs/guide.md";

/** The basics of a task line on one short page, opened from the welcome window (0.9.4). */
export class SyntaxModal extends Modal {
  constructor(app: App) {
    super(app);
  }

  onOpen(): void {
    this.setTitle("Praxis syntax");
    this.modalEl.addClass("praxis-syntax-modal");
    const { contentEl } = this;
    contentEl.createEl("p", { cls: "praxis-syntax-intro", text: "Write the title first, then add any of these. Type dates in plain words, and Praxis writes them out." });
    const list = contentEl.createEl("dl", { cls: "praxis-syntax-list" });
    for (const row of SYNTAX) {
      const item = list.createDiv({ cls: "praxis-syntax-row" });
      const term = item.createEl("dt");
      term.createSpan({ cls: "praxis-syntax-name", text: row.name });
      term.createEl("code", { text: row.write });
      withCode(item.createEl("dd"), row.also);
    }
    const more = contentEl.createEl("p", { cls: "praxis-syntax-more", text: "There's more in the " });
    more.createEl("a", { text: "full guide", href: GUIDE });
    more.appendText(".");
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** Text whose `backticked` parts are shown as code. */
function withCode(el: HTMLElement, text: string): void {
  text.split("`").forEach((part, i) => {
    if (i % 2) el.createEl("code", { text: part });
    else if (part) el.appendText(part);
  });
}
