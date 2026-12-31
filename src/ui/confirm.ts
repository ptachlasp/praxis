import { App, Modal, Setting } from "obsidian";

/** Asks a yes/no question in a small window; resolves true for yes. */
export function confirmModal(app: App, title: string, body: string, yes: string, warning = true): Promise<boolean> {
  return new Promise((resolve) => {
    let answered = false;
    const m = new (class extends Modal {
      onOpen() {
        this.setTitle(title);
        this.contentEl.createEl("p", { text: body });
        new Setting(this.contentEl)
          .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
          .addButton((b) =>
            (warning ? b.setButtonText(yes).setDestructive().setCta() : b.setButtonText(yes).setCta())
              .onClick(() => {
                answered = true;
                this.close();
              }),
          );
      }
      onClose() {
        resolve(answered);
      }
    })(app);
    m.open();
  });
}
