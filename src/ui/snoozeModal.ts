import { App, Modal, setIcon } from "obsidian";
import { DatePicker } from "./datePicker";
import { addDays, todayISO } from "../task/datetime";
import { customSnooze } from "../task/snoozeChoices";

/**
 * Snooze → Custom… (0.8.13): a day and a time, tomorrow at the time for date-only tasks to start.
 * Since 0.8.14 the day is picked on a small month, with ready-made times, as in Quick add.
 * Calls `onPick` with "YYYY-MM-DD HH:MM" once a time still to come is chosen.
 */
export class SnoozeModal extends Modal {
  constructor(
    app: App,
    private opts: { count: number; defaultTime: string; now: () => Date; onPick: (until: string) => void },
  ) {
    super(app);
  }

  onOpen(): void {
    const n = this.opts.count;
    this.setTitle(n > 1 ? `Snooze ${n} reminders until…` : "Snooze until…");
    this.modalEl.addClass("praxis-snooze-window");
    const c = this.contentEl;
    c.addClass("praxis-modal", "praxis-snooze-modal");
    // 0.8.14: the same day and time picker as everywhere else, drawn in the window.
    const today = todayISO(this.opts.now());
    const picker = new DatePicker(c, {
      today,
      current: addDays(today, 1),
      time: this.opts.defaultTime,
      mode: "datetime",
      needTime: true,
      inline: true,
      bare: true,
      setIcon,
      onPick: () => undefined,
    });
    picker.el.addClass("praxis-snooze-picker");
    const time = picker.el.querySelector<HTMLInputElement>(".praxis-picker-time-input");
    time?.addClass("praxis-snooze-time");
    const error = c.createDiv({ cls: "praxis-snooze-error" });
    const buttons = c.createDiv({ cls: "modal-button-container" });
    const cancel = buttons.createEl("button", { text: "Cancel" });
    cancel.addEventListener("click", () => this.close());
    const ok = buttons.createEl("button", { text: "Snooze", cls: "mod-cta" });
    const submit = () => {
      const v = picker.value();
      const r = customSnooze(v.date, v.time ?? "", this.opts.now());
      if ("error" in r) {
        error.setText(r.error);
        return;
      }
      this.close();
      this.opts.onPick(r.until);
    };
    ok.addEventListener("click", submit);
    time?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        submit();
      }
    });
    picker.el.addEventListener("click", () => error.setText(""));
    window.setTimeout(() => time?.focus(), 0);
  }

  onClose(): void {
    this.contentEl.replaceChildren();
  }
}
