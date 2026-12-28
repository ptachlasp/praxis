import { setProjectColour } from "./ink";
import { App, Modal } from "obsidian";
import { STAMP_STYLES, StampStyle, stampStyle } from "../model/stamps";
import { colourValue, NAMED_COLOURS } from "./colours";
import { IconPickerModal, isImageIcon, projectStamp, stampButton, StampSource } from "./iconPicker";

/** A project's look: the stamp's shape, its icon and its colour. */
export interface ProjectLook {
  stamp: StampStyle;
  icon?: string;
  colour?: string;
}

/** The icon a project keeps when a stamp is picked: an emoji or icon sits on the stamp, an image takes its place. */
export function iconWithStamp(icon: string | undefined): string | undefined {
  return isImageIcon(icon) ? undefined : icon;
}

/**
 * The stamp gallery as a row of tiles, each drawn with the project's initials (or its emoji or icon) and
 * colour. An image of the project's own isn't put on them (0.8.21): none is chosen while it's in use, and
 * picking one goes back to the initials, which `onPick` does with `iconWithStamp`.
 * Returns a function that redraws it (after the icon, colour, name or choice changes).
 */
export function stampTiles(parent: HTMLElement, source: () => StampSource & { colour?: string }, current: () => StampStyle, onPick: (style: StampStyle) => void): () => void {
  const row = parent.createDiv({ cls: "praxis-stamp-tiles", attr: { role: "radiogroup", "aria-label": "Stamp style" } });
  const back = parent.createDiv({ cls: "praxis-stamp-back" });
  const draw = () => {
    row.empty();
    const own = source();
    const image = isImageIcon(own.icon);
    const p = { ...own, icon: iconWithStamp(own.icon) };
    back.setText(image ? "Pick one to go back to the initials. Your image stays in your vault." : "");
    setProjectColour(row, colourValue(p.colour) ?? "var(--text-muted)");
    for (const s of STAMP_STYLES) {
      const on = !image && current() === s.id;
      const b = row.createEl("button", { cls: "praxis-stamp-tile", attr: { type: "button", role: "radio", "aria-checked": String(on), "aria-label": `${s.name}: ${s.hint}` } });
      b.dataset.stamp = s.id;
      b.toggleClass("is-active", on);
      projectStamp(b, p, s.id);
      b.createSpan({ cls: "praxis-stamp-tile-name", text: s.name });
      b.addEventListener("click", () => {
        onPick(s.id);
        draw();
      });
    }
  };
  draw();
  return draw;
}

/** Choose a project's stamp style, with its colour beside it and a live preview; its icon is changed by clicking the preview. */
export class StampPickerModal extends Modal {
  private look: ProjectLook;
  private redraw: (() => void)[] = [];

  constructor(
    app: App,
    private project: StampSource & { colour?: string },
    private displayName: string,
    private onSave: (look: ProjectLook) => void,
  ) {
    super(app);
    this.look = { stamp: stampStyle(project.stamp), icon: project.icon, colour: project.colour };
  }

  private source = (): StampSource & { colour?: string } => ({ path: this.project.path, name: this.project.name, title: this.project.title, icon: this.look.icon, colour: this.look.colour, stamp: this.look.stamp });

  private changed(): void {
    for (const f of this.redraw) f();
  }

  /** The icon window: an upload, an image from the vault, an emoji or an icon, or none. */
  private chooseIcon(): void {
    new IconPickerModal(this.app, this.look.icon, (icon) => {
      this.look.icon = icon ?? undefined;
      this.changed();
    }).open();
  }

  onOpen(): void {
    this.setTitle("Stamp, icon and colour");
    this.contentEl.addClass("praxis-modal", "praxis-stamp-picker");
    const top = this.contentEl.createDiv({ cls: "praxis-stamp-picker-top" });

    // The preview: the stamp as it will look on the project's card (click it to change the icon), and small, as in lists.
    const preview = top.createDiv({ cls: "praxis-stamp-preview", attr: { "aria-label": "Preview" } });
    this.redraw.push(() => {
      const focused = !!preview.querySelector(".praxis-stamp-button:focus");
      preview.empty();
      setProjectColour(preview, colourValue(this.look.colour) ?? "var(--text-muted)");
      const { button, stamp } = stampButton(preview, this.source(), this.look.icon ? "Change icon" : "Choose icon", () => this.chooseIcon());
      stamp.addClass("is-large");
      if (focused) button.focus();
      const line = preview.createDiv({ cls: "praxis-stamp-preview-line" });
      projectStamp(line, this.source()).addClass("is-small");
      line.createSpan({ cls: "praxis-stamp-preview-name", text: this.displayName });
    });

    const options = top.createDiv({ cls: "praxis-stamp-options" });
    options.createDiv({ cls: "praxis-stamp-label", text: "Stamp" });
    this.redraw.push(stampTiles(options, this.source, () => this.look.stamp, (s) => {
      this.look.stamp = s;
      this.look.icon = iconWithStamp(this.look.icon);
      this.changed();
    }));

    // Colour: a name from the list, or a hex code.
    options.createDiv({ cls: "praxis-stamp-label", text: "Colour" });
    const colours = options.createDiv({ cls: "praxis-stamp-colours" });
    const hexRow = options.createDiv({ cls: "praxis-stamp-row" });
    const hex = hexRow.createEl("input", { type: "text", cls: "praxis-colour-hex", attr: { placeholder: "#3a7bd5", "aria-label": "Colour as a hex code", spellcheck: "false" } });
    const named = (c?: string) => !!c && Object.keys(NAMED_COLOURS).includes(c.trim().toLowerCase());
    if (this.look.colour && !named(this.look.colour)) hex.value = this.look.colour;
    hex.addEventListener("input", () => {
      const v = hex.value.trim();
      const ok = !!colourValue(v) && !named(v);
      hex.toggleClass("is-invalid", !!v && !ok);
      if (ok) this.look.colour = /^[0-9a-f]{6}$/i.test(v) ? `#${v}` : v;
      else if (!v && !named(this.look.colour)) this.look.colour = undefined;
      else if (!ok) return;
      this.changed();
    });
    this.redraw.push(() => {
      colours.empty();
      const swatch = (name: string | undefined, css: string | undefined) => {
        const on = name ? this.look.colour?.trim().toLowerCase() === name : !this.look.colour;
        const b = colours.createEl("button", { cls: "praxis-stamp-colour", attr: { type: "button", "aria-label": name ? name.charAt(0).toUpperCase() + name.slice(1) : "No colour", "aria-pressed": String(on) } });
        b.toggleClass("is-active", on);
        b.toggleClass("is-none", !name);
        if (css) b.style.setProperty("background", css);
        b.addEventListener("click", () => {
          this.look.colour = name;
          hex.value = "";
          hex.removeClass("is-invalid");
          this.changed();
        });
      };
      swatch(undefined, undefined);
      for (const [name, css] of Object.entries(NAMED_COLOURS)) swatch(name, css);
    });

    const foot = this.contentEl.createDiv({ cls: "praxis-stamp-foot" });
    foot.createEl("button", { text: "Cancel", attr: { type: "button" } }).addEventListener("click", () => this.close());
    const save = foot.createEl("button", { cls: "mod-cta praxis-stamp-save", text: "Save", attr: { type: "button" } });
    save.addEventListener("click", () => {
      this.close();
      this.onSave({ ...this.look });
    });
    this.changed();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
