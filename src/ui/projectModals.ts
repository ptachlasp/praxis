import { colourValue, NAMED_COLOURS } from "./render";
import { App, Modal, Setting } from "obsidian";
import { displayName } from "../model/build";
import { isValidShort, NewProject, suggestShort } from "../model/projectNote";
import { Model } from "../model/types";
import { parseWhen } from "../nl/when";
import { humanDate } from "../task/datetime";
import { defaultStatus } from "../model/statuses";
import { groupsInOrder } from "../model/projectGroups";
import { IconPickerModal, stampButton } from "./iconPicker";
import { setProjectColour } from "./ink";
import { stampProperty, stampStyle } from "../model/stamps";
import { iconWithStamp, stampTiles } from "./stampPicker";


/** Creates a project note: title, short name, status, colour, deadline, description. */
export class NewProjectModal extends Modal {
  private data: NewProject = { title: "", short: "", status: "Planned" };
  private shortEdited = false;
  private shortInput?: HTMLInputElement;
  private shortNote!: HTMLElement;
  private deadlineText = "";
  private deadlineNote!: HTMLElement;
  private createButton?: HTMLButtonElement;
  private pathNote!: HTMLElement;
  private redrawStamps?: () => void;

  constructor(
    app: App,
    private model: Model,
    private today: string,
    private pathFor: (title: string) => string,
    private onCreate: (p: NewProject) => Promise<void>,
    preset: { short?: string; title?: string; group?: string } = {},
  ) {
    super(app);
    if (preset.short) {
      this.data.short = preset.short;
      this.shortEdited = true;
    }
    if (preset.title) this.data.title = preset.title;
    if (preset.group) this.data.group = preset.group;
  }

  private taken = (s: string) => this.model.byShort.has(s.toLowerCase());

  onOpen(): void {
    this.setTitle("New project");
    this.contentEl.addClass("praxis-modal", "praxis-new-project");
    new Setting(this.contentEl).setName("Title").addText((t) => {
      t.setPlaceholder("e.g. Street survey 2026").setValue(this.data.title);
      t.inputEl.addClass("praxis-editor-input");
      t.onChange((v) => {
        this.data.title = v;
        if (!this.shortEdited && this.shortInput) {
          this.data.short = suggestShort(v, this.taken);
          this.shortInput.value = this.data.short;
        }
        this.refresh();
      });
      this.enterSubmits(t.inputEl);
      window.setTimeout(() => t.inputEl.focus(), 0);
    });
    const short = new Setting(this.contentEl).setName("Short name").setDesc("Used in tasks as +Name.");
    short.addText((t) => {
      t.setValue(this.data.short);
      this.shortInput = t.inputEl;
      t.onChange((v) => {
        this.data.short = v.trim().replace(/^\+/, "");
        this.shortEdited = true;
        this.refresh();
      });
      this.enterSubmits(t.inputEl);
    });
    this.shortNote = short.descEl.createDiv({ cls: "praxis-editor-preview" });
    new Setting(this.contentEl).setName("Status").addDropdown((d) => {
      const open = this.model.statuses.filter((s) => !s.finished);
      for (const s of open) d.addOption(s.name, s.name);
      this.data.status = defaultStatus(this.model.statuses).name;
      d.setValue(this.data.status).onChange((v) => (this.data.status = v));
    });
    // Colour: a name from the list, or a hex code of your own.
    const colour = new Setting(this.contentEl).setName("Colour");
    const swatch = colour.controlEl.createSpan({ cls: "praxis-swatch" });
    const show = (v?: string) => {
      const css = colourValue(v);
      if (css) swatch.style.background = css;
      else swatch.style.removeProperty("background");
      swatch.toggleClass("is-empty", !css);
      this.redrawStamps?.();
    };
    let custom: HTMLInputElement | undefined;
    colour.addDropdown((d) => {
      d.addOption("", "None");
      for (const c of Object.keys(NAMED_COLOURS)) d.addOption(c, c.charAt(0).toUpperCase() + c.slice(1));
      d.addOption("custom", "Custom (hex)…");
      d.setValue("").onChange((v) => {
        custom?.toggleClass("is-hidden", v !== "custom");
        if (v === "custom") {
          custom?.focus();
          this.data.colour = colourValue(custom?.value) ? custom!.value.trim() : undefined;
        } else this.data.colour = v || undefined;
        show(this.data.colour);
      });
    });
    colour.addText((t) => {
      custom = t.inputEl;
      t.setPlaceholder("#3a7bd5");
      t.inputEl.addClass("praxis-colour-hex", "is-hidden");
      t.onChange((v) => {
        const ok = !!colourValue(v);
        t.inputEl.toggleClass("is-invalid", !!v.trim() && !ok);
        this.data.colour = ok ? (/^[0-9a-f]{6}$/i.test(v.trim()) ? `#${v.trim()}` : v.trim()) : undefined;
        show(this.data.colour);
      });
    });
    show();
    // Icon (optional): click the stamp to choose or upload one, as in the stamp window (0.8.21).
    const iconSetting = new Setting(this.contentEl).setName("Icon").setDesc("Optional. Without one, the stamp shows the project's initials.");
    const look = () => ({ name: this.data.title.trim() || "New project", icon: this.data.icon, colour: this.data.colour, stamp: this.data.stamp });
    const drawIconButton = () => {
      const el = iconSetting.controlEl;
      el.empty();
      setProjectColour(el, colourValue(this.data.colour) ?? "var(--text-muted)");
      stampButton(el, look(), this.data.icon ? "Change icon" : "Choose icon", () =>
        new IconPickerModal(this.app, this.data.icon, (icon) => {
          this.data.icon = icon ?? undefined;
          this.redrawStamps?.();
        }).open(),
      );
    };
    // Stamp: the shape of the project's badge, shown with the icon (or initials) and colour chosen above.
    const stamp = new Setting(this.contentEl).setName("Stamp").setDesc("The shape of its badge.");
    stamp.settingEl.addClass("praxis-stamp-setting");
    const drawTiles = stampTiles(
      stamp.controlEl,
      look,
      () => stampStyle(this.data.stamp),
      (s) => {
        this.data.stamp = stampProperty(s) ?? undefined;
        this.data.icon = iconWithStamp(this.data.icon);
        drawIconButton();
      },
    );
    this.redrawStamps = () => {
      drawTiles();
      drawIconButton();
    };
    // Group (e.g. Work): bundles projects together when grouping by group.
    const groups = groupsInOrder([...this.model.projects.values()].map((p) => p.group), []);
    new Setting(this.contentEl)
      .setName("Group")
      .setDesc(groups.length ? `Optional, e.g. ${groups.slice(0, 3).join(", ")}` : "Optional, e.g. Work or Home")
      .addText((t) => {
        const list = this.contentEl.createEl("datalist", { attr: { id: "praxis-groups" } });
        for (const g of groups) list.createEl("option", { attr: { value: g } });
        t.inputEl.setAttr("list", "praxis-groups");
        t.setValue(this.data.group ?? "").onChange((v) => (this.data.group = v.trim() || undefined));
        this.enterSubmits(t.inputEl);
      });
    const deadline = new Setting(this.contentEl).setName("Deadline").setDesc("Optional, e.g. 15 dec");
    deadline.addText((t) => {
      t.setPlaceholder("e.g. 15 dec");
      t.onChange((v) => {
        this.deadlineText = v;
        this.refresh();
      });
      this.enterSubmits(t.inputEl);
    });
    this.deadlineNote = deadline.descEl.createDiv({ cls: "praxis-editor-preview" });
    new Setting(this.contentEl).setName("Description").addText((t) => {
      t.setPlaceholder("Optional, one line");
      t.onChange((v) => (this.data.description = v.trim() || undefined));
      this.enterSubmits(t.inputEl);
    });
    this.pathNote = this.contentEl.createDiv({ cls: "praxis-note" });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) => {
        b.setButtonText("Create").setCta().onClick(() => void this.submit());
        this.createButton = b.buttonEl;
      });
    this.refresh();
  }

  private enterSubmits(input: HTMLInputElement): void {
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        void this.submit();
      }
    });
  }

  /** Checks the fields; returns an error message, or undefined when ready. */
  private problem(): string | undefined {
    if (!this.data.title.trim()) return "Give the project a title.";
    if (!this.data.short) return "Give it a short name.";
    if (!isValidShort(this.data.short)) return "A short name is one word, starting with a letter (hyphens are fine).";
    if (this.taken(this.data.short)) {
      const p = this.model.byShort.get(this.data.short.toLowerCase())![0];
      return `+${this.data.short} is already used by ${displayName(p)}.`;
    }
    if (this.deadlineText.trim()) {
      const d = parseWhen(this.deadlineText, this.today, true);
      if (!d || d.endDate) return "Can't read the deadline.";
    }
    return undefined;
  }

  private refresh(): void {
    this.redrawStamps?.();
    const problem = this.problem();
    this.shortNote.setText(
      this.data.short && isValidShort(this.data.short) && !this.taken(this.data.short) ? `Tasks will use +${this.data.short}` : "",
    );
    const d = this.deadlineText.trim() ? parseWhen(this.deadlineText, this.today, true) : undefined;
    this.deadlineNote.setText(d && !d.endDate ? `Due ${humanDate(d.date, Number(this.today.slice(0, 4)))}` : "");
    this.pathNote.setText(problem ?? `Creates ${this.pathFor(this.data.title)}`);
    this.pathNote.toggleClass("is-error", !!problem && !!this.data.title.trim());
    if (this.createButton) this.createButton.disabled = !!problem;
  }

  private async submit(): Promise<void> {
    if (this.problem()) return;
    const d = this.deadlineText.trim() ? parseWhen(this.deadlineText, this.today, true) : undefined;
    this.close();
    await this.onCreate({ ...this.data, title: this.data.title.trim(), deadline: d?.date });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** Asked when a task uses a +name that no project answers to. */
export class UnknownShortModal extends Modal {
  private chosen = "";

  constructor(
    app: App,
    private short: string,
    private model: Model,
    private actions: {
      addToProject: (projectPath: string, short: string) => Promise<void>;
      createProject: (short: string) => void;
      ignore: (short: string) => void;
    },
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(`Which project is +${this.short}?`);
    this.contentEl.addClass("praxis-modal", "praxis-unknown-short");
    this.contentEl.createEl("p", { text: `No project uses the short name ${this.short} yet.` });
    const projects = [...this.model.projects.values()].sort((a, b) => displayName(a).localeCompare(displayName(b)));
    const existing = new Setting(this.contentEl)
      .setName("Add it to an existing project")
      .setDesc("Added alongside its current short name.");
    existing.addDropdown((d) => {
      d.addOption("", "Choose a project…");
      for (const p of projects) d.addOption(p.path, `${displayName(p)}${p.short ? ` (${p.shorts.join(", ")})` : ""}`);
      d.onChange((v) => (this.chosen = v));
    });
    existing.addButton((b) =>
      b.setButtonText("Add").onClick(async () => {
        if (!this.chosen) return;
        this.close();
        await this.actions.addToProject(this.chosen, this.short);
      }),
    );
    new Setting(this.contentEl)
      .setName("Create a new project")
      .setDesc(`A new project note with the short name ${this.short}.`)
      .addButton((b) =>
        b
          .setButtonText("New project…")
          .setCta()
          .onClick(() => {
            this.close();
            this.actions.createProject(this.short);
          }),
      );
    new Setting(this.contentEl)
      .addButton((b) =>
        b.setButtonText(`Never ask about +${this.short}`).onClick(() => {
          this.actions.ignore(this.short);
          this.close();
        }),
      )
      .addButton((b) => b.setButtonText("Not now").onClick(() => this.close()));
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
