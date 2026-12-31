import { App, Modal, Platform, setIcon } from "obsidian";
import { BAR_STEPS, SAMPLE_LINE } from "../model/welcome";
import { drawLogo } from "./logo";
import { NEWS } from "../model/news";

export interface WelcomeStep {
  icon: string;
  name: string;
  desc: string;
  /** Leaves the welcome window open underneath. */
  stay?: boolean;
  run: () => void;
}

/** Next steps for someone new to Praxis (0.9.4): how to write a task, then buttons for the rest. */
export class WelcomeModal extends Modal {
  constructor(
    app: App,
    private version: string,
    private steps: WelcomeStep[],
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle("Welcome to Praxis");
    this.modalEl.addClass("praxis-welcome-modal");
    const banner = createDiv({ cls: "praxis-welcome-banner" });
    drawLogo(banner);
    banner.createDiv({ cls: "praxis-welcome-version", text: `Version ${this.version}` });
    this.modalEl.prepend(banner);
    const { contentEl } = this;
    contentEl.createEl("p", { cls: "praxis-welcome-intro", text: "Praxis finds the tasks in your notes and shows them on a calendar and a timeline." });
    this.news(contentEl.createDiv({ cls: "praxis-welcome-news" }));
    this.firstTask(contentEl.createDiv({ cls: "praxis-welcome-task" }));

    const list = contentEl.createDiv({ cls: "praxis-welcome-steps" });
    for (const step of this.steps) {
      const button = list.createEl("button", { cls: "praxis-welcome-step" });
      setIcon(button.createSpan({ cls: "praxis-welcome-icon" }), step.icon);
      const text = button.createSpan({ cls: "praxis-welcome-text" });
      text.createSpan({ cls: "praxis-welcome-name", text: step.name });
      text.createSpan({ cls: "praxis-welcome-desc", text: step.desc });
      button.addEventListener("click", () => {
        if (!step.stay) this.close();
        step.run();
      });
    }
    contentEl.createEl("p", { cls: "praxis-welcome-foot", text: "You can come back to this in Settings → Praxis → General." });
    // Obsidian would put the focus on the first button, as if it were the one to choose.
    contentEl.tabIndex = -1;
    window.setTimeout(() => contentEl.focus({ preventScroll: true }), 0);
  }

  /** What's new in this version, in short (0.9.5). */
  private news(el: HTMLElement): void {
    const head = el.createDiv({ cls: "praxis-welcome-head" });
    setIcon(head.createSpan({ cls: "praxis-welcome-icon" }), "sparkles");
    head.createSpan({ cls: "praxis-welcome-name", text: `${NEWS.version} update` });
    for (const [title, items] of [["New", NEWS.added], ["Fixed", NEWS.fixed]] as const) {
      el.createDiv({ cls: "praxis-welcome-newshead", text: title });
      const list = el.createEl("ul");
      for (const [lead, rest] of items) {
        const li = list.createEl("li");
        if (lead) li.createEl("strong", { text: lead });
        if (lead) li.appendText(" ");
        for (const part of rest.split(/(`[^`]+`|\{[a-z-]+\})/)) {
          if (part.startsWith("`")) li.createEl("code", { text: part.slice(1, -1) });
          else if (part.startsWith("{")) setIcon(li.createSpan({ cls: "praxis-welcome-inline", attr: { "aria-hidden": "true" } }), part.slice(1, -1));
          else li.appendText(part);
        }
      }
    }
  }

  /** How to write a task in a note, and how to open Quick Task. Instructions, not a button. */
  private firstTask(el: HTMLElement): void {
    const head = el.createDiv({ cls: "praxis-welcome-head" });
    setIcon(head.createSpan({ cls: "praxis-welcome-icon" }), "square-check-big");
    head.createSpan({ cls: "praxis-welcome-name", text: "Write your first task" });

    el.createEl("p", { text: "In any note, type:" });
    el.createEl("code", { cls: "praxis-welcome-line", text: SAMPLE_LINE });
    const accept = el.createEl("p");
    if (Platform.isMobile) accept.appendText("Go to the next line, and Praxis writes the date for you.");
    else {
      accept.appendText("Press ");
      accept.createEl("kbd", { text: "Tab" });
      accept.appendText(" and Praxis writes the date for you.");
    }

    const quick = el.createEl("p");
    quick.appendText("Not in a note? Use ");
    quick.createEl("strong", { text: "Quick Task" });
    if (Platform.isMobile) quick.appendText(": run “Praxis: Quick Task” from the command palette.");
    if (Platform.isPhone && activeDocument.body.hasClass("has-native-chrome")) el.createEl("p", { text: `You can also have it in the bottom bar. ${BAR_STEPS}` });
    if (Platform.isMobile) return;
    quick.appendText(": click ");
    setIcon(quick.createSpan({ cls: "praxis-welcome-inline", attr: { role: "img", "aria-label": "the plus icon" } }), "plus-circle");
    quick.appendText(" in the left sidebar.");
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
