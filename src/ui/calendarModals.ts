import { App, Modal, Setting } from "obsidian";
import { FeedEvent, feedWhen } from "../calendar/items";
import { CalendarFeed, FEED_COLOURS, nextFeedColour } from "../model/calendarFeed";
import { CalendarError, type Calendars } from "../obsidian/calendars";
import { todayISO } from "../task/datetime";
import { colourValue } from "./colours";

/** Where each service keeps a calendar's address. */
const WHERE: { name: string; steps: string[]; note: string }[] = [
  {
    name: "Google Calendar",
    steps: ["On a computer, open Google Calendar, then Settings.", "On the left, under “Settings for my calendars”, choose the calendar.", "Under “Integrate calendar”, copy “Secret address in iCal format”."],
    note: "Can't find it? Some work and school accounts don't allow it.",
  },
  {
    name: "Apple Calendar (iCloud)",
    steps: ["Open iCloud.com/calendar and sign in.", "Next to the calendar's name, choose Calendar Information.", "Turn on Public Calendar, then copy the link."],
    note: "This makes the calendar public: anyone who has the link can see it.",
  },
  {
    name: "Another calendar",
    steps: ["In its settings, look for a link to share or publish the calendar.", "Choose the iCal or .ics address, not the web page."],
    note: "",
  },
];

/** Adds an outside calendar, or changes one: its name, colour and address (0.9.5). */
export class CalendarFeedModal extends Modal {
  private data: CalendarFeed;
  private address = "";
  private busy = false;
  private closed = false;
  private problem!: HTMLElement;
  private go!: HTMLButtonElement;

  constructor(
    app: App,
    private calendars: Calendars,
    private feed: CalendarFeed | undefined,
    private onSaved: () => void,
  ) {
    super(app);
    const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
    this.data = feed ? { ...feed } : { id, name: "", colour: nextFeedColour(calendars.feeds), hidden: false };
  }

  onOpen(): void {
    const { contentEl } = this;
    this.setTitle(this.feed ? "Edit calendar" : "Add calendar");
    contentEl.addClass("praxis-modal", "praxis-feed-modal");
    const known = !!this.feed && this.calendars.hasAddress(this.feed.id);

    new Setting(contentEl)
      .setClass("praxis-feed-address")
      .setName("Address")
      .setDesc(known ? "This device has it already. Paste another only to change it." : "The calendar's iCal address. It works like a password, so it's kept on this device only, out of your notes and settings. Paste it once on each device.")
      .addText((t) => {
        t.setPlaceholder("https://… or webcal://…").onChange((v) => {
          this.address = v;
          this.problem.setText("");
        });
        // The address opens the calendar to anyone, so nothing should remember or correct it.
        t.inputEl.setAttrs({ autocomplete: "off", autocapitalize: "off", spellcheck: "false", inputmode: "url", "aria-label": "Address" });
        this.enterSaves(t.inputEl);
        window.setTimeout(() => t.inputEl.focus(), 0);
      });

    const help = contentEl.createDiv({ cls: "praxis-feed-help" });
    help.createDiv({ cls: "praxis-feed-help-title", text: "Where to find it" });
    for (const w of WHERE) {
      const d = help.createEl("details");
      d.createEl("summary", { text: w.name });
      const list = d.createEl("ol");
      for (const step of w.steps) list.createEl("li", { text: step });
      if (w.note) d.createEl("p", { text: w.note });
    }

    new Setting(contentEl).setName("Name").addText((t) => {
      t.setPlaceholder(this.feed ? "Calendar" : "The calendar's own name").setValue(this.data.name).onChange((v) => (this.data.name = v));
      t.inputEl.setAttr("aria-label", "Name");
      this.enterSaves(t.inputEl);
    });

    const colour = new Setting(contentEl).setName("Colour");
    const row = colour.controlEl.createDiv({ cls: "praxis-feed-colours", attr: { role: "radiogroup", "aria-label": "Colour" } });
    const names = FEED_COLOURS.includes(this.data.colour) ? FEED_COLOURS : [this.data.colour, ...FEED_COLOURS];
    for (const name of names) {
      const b = row.createEl("button", { cls: "praxis-feed-colour", attr: { type: "button", role: "radio", "aria-label": name, "aria-checked": String(name === this.data.colour) } });
      b.style.setProperty("--praxis-event-colour", colourValue(name) ?? "");
      b.addEventListener("click", () => {
        this.data.colour = name;
        row.querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
      });
    }

    this.problem = contentEl.createDiv({ cls: "praxis-feed-problem", attr: { role: "alert" } });
    const foot = contentEl.createDiv({ cls: "praxis-stamp-foot" });
    foot.createEl("button", { text: "Cancel", attr: { type: "button" } }).addEventListener("click", () => this.close());
    this.go = foot.createEl("button", { cls: "mod-cta", text: this.feed ? "Save" : "Add calendar", attr: { type: "button" } });
    this.go.addEventListener("click", () => void this.save());
  }

  private enterSaves(el: HTMLInputElement): void {
    el.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      void this.save();
    });
  }

  private async save(): Promise<void> {
    if (this.busy) return;
    const label = this.go.textContent ?? "";
    // A calendar already in the settings can be renamed on a device that hasn't its address.
    const address = this.address.trim() || !this.feed ? this.address : undefined;
    this.busy = this.go.disabled = true;
    this.problem.setText("");
    if (address?.trim()) this.go.setText("Checking…");
    try {
      const name = this.data.name.trim() || this.feed?.name || "";
      await this.calendars.save({ ...this.data, name }, address, () => !this.closed);
      if (this.closed) return;
      this.onSaved();
      this.close();
    } catch (e) {
      this.problem.setText(e instanceof CalendarError ? e.message : "The calendar couldn't be saved.");
    } finally {
      this.busy = this.go.disabled = false;
      this.go.setText(label);
    }
  }

  onClose(): void {
    this.closed = true;
    this.contentEl.empty();
  }
}

/** Text with its web addresses as links. Only https and http ones, and never anything else in the text. */
function linked(el: HTMLElement, text: string): void {
  let from = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]]/g)) {
    el.appendText(text.slice(from, m.index));
    el.createEl("a", { text: m[0], href: m[0], attr: { target: "_blank", rel: "noopener" } });
    from = m.index + m[0].length;
  }
  el.appendText(text.slice(from));
}

/** An event from an outside calendar: when, where and what it says. Read-only. */
export class FeedEventModal extends Modal {
  constructor(
    app: App,
    private event: FeedEvent,
    private calendar: string,
    private colour: string,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, event: e } = this;
    this.setTitle(e.title);
    contentEl.addClass("praxis-modal", "praxis-feed-event");
    contentEl.createDiv({ cls: "praxis-feed-when", text: feedWhen(e, Number(todayISO().slice(0, 4))) });
    const from = contentEl.createDiv({ cls: "praxis-feed-from" });
    from.style.setProperty("--praxis-event-colour", this.colour);
    from.createSpan({ cls: "praxis-feed-dot" });
    from.createSpan({ text: this.calendar });
    if (e.location) linked(contentEl.createDiv({ cls: "praxis-feed-where" }), e.location);
    if (e.notes) linked(contentEl.createDiv({ cls: "praxis-feed-notes" }), e.notes);
    if (e.link && !e.notes.includes(e.link)) linked(contentEl.createDiv({ cls: "praxis-feed-where" }), e.link);
    contentEl.createDiv({ cls: "praxis-note", text: "To change this event, use the calendar it comes from." });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
