import { App, Modal } from "obsidian";
import type { RepeatScope } from "../task/recurrence";

/**
 * Asks how far a change to a repeating task reaches: this one, this and following, or all.
 * `first` leaves out "This and following" (on the first occurrence it means the same as All).
 * Resolves to null when closed without choosing.
 */
export function askRepeatScope(app: App, action: "change" | "delete", first: boolean): Promise<RepeatScope | null> {
  return new Promise((resolve) => {
    let chosen: RepeatScope | null = null;
    const m = new (class extends Modal {
      onOpen() {
        this.setTitle(action === "delete" ? "Delete a repeating task" : "Change a repeating task");
        this.contentEl.addClass("praxis-modal", "praxis-repeat-scope");
        const list = this.contentEl.createDiv({ cls: "praxis-repeat-scope-options" });
        const options: [RepeatScope, string][] = [
          ["this", "This task only"],
          ...(first ? [] : ([["following", "This and following"]] as [RepeatScope, string][])),
          ["all", "All tasks in series"],
        ];
        options.forEach(([scope, label], i) => {
          const b = list.createEl("button", { text: label, cls: "praxis-repeat-scope-option" });
          b.dataset.scope = scope;
          if (i === 0) b.addClass("mod-cta");
          // A soft red, not Obsidian's solid one: the label stays easy to read.
          if (action === "delete" && scope === "all") b.addClass("praxis-danger");
          b.addEventListener("click", () => {
            chosen = scope;
            this.close();
          });
        });
        const cancel = this.contentEl.createDiv({ cls: "praxis-repeat-scope-cancel" }).createEl("button", { text: "Cancel" });
        cancel.addEventListener("click", () => this.close());
        window.setTimeout(() => (list.firstElementChild as HTMLElement | null)?.focus(), 0);
      }
      onClose() {
        this.contentEl.empty();
        resolve(chosen);
      }
    })(app);
    m.open();
  });
}
