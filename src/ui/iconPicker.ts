import { App, FuzzyMatch, FuzzySuggestModal, getIconIds, Modal, setIcon, TFile } from "obsidian";
import type { Project } from "../model/types";
import { displayName } from "../model/build";
import { projectInitials } from "../model/projectNote";
import { StampStyle, stampStyle } from "../model/stamps";
import { iconLink, isIconName, readIcon } from "../model/projectIcon";
import { iconFolder } from "../task/phoneFiles";
import { IconError, importFile, importUrl, vaultImages } from "./iconImport";

/** A short library of emoji, with words to find them by. */
export const EMOJI: [string, string][] = [
  ["📄", "page document paper writing"], ["📝", "memo note writing draft"], ["✍️", "writing hand pen"], ["📚", "books reading library"],
  ["📖", "book open reading"], ["📓", "notebook journal"], ["📑", "tabs bookmarks pages"], ["🗒️", "notepad spiral"],
  ["📰", "newspaper article press"], ["🖋️", "fountain pen"], ["✏️", "pencil"], ["📎", "paperclip"],
  ["⚙️", "gear cog settings research method"], ["🔬", "microscope science research lab"], ["🧪", "test tube experiment lab"], ["🧠", "brain psychology mind"],
  ["📊", "chart bar statistics data"], ["📈", "chart up growth trend"], ["📉", "chart down"], ["🔍", "magnifier search look"],
  ["🧮", "abacus maths calculation"], ["🧬", "dna genetics biology"], ["🔭", "telescope astronomy"], ["💡", "idea light bulb"],
  ["🎓", "graduation cap teaching students university"], ["🏫", "school building"], ["👩‍🏫", "teacher woman teaching"], ["👨‍🏫", "teacher man teaching"],
  ["🧑‍🎓", "student"], ["🗣️", "speaking talk lecture"], ["🎤", "microphone talk podcast"], ["🖥️", "computer desktop"],
  ["💻", "laptop computer code"], ["⌨️", "keyboard typing"], ["🖨️", "printer"], ["📱", "phone mobile"],
  ["📅", "calendar date"], ["🗓️", "calendar spiral planning"], ["⏰", "alarm clock time deadline"], ["⏳", "hourglass waiting time"],
  ["✅", "check done tick"], ["☑️", "ballot box tick"], ["📌", "pin pushpin"], ["📍", "location pin"],
  ["🗂️", "card index dividers admin files"], ["📁", "folder files"], ["🗄️", "filing cabinet admin"], ["📋", "clipboard admin forms"],
  ["📮", "postbox mail"], ["✉️", "envelope email mail"], ["📧", "email"], ["📞", "telephone call"],
  ["💼", "briefcase work business"], ["🏛️", "institution university government"], ["⚖️", "scales law ethics balance"], ["🛡️", "shield safety"],
  ["💰", "money bag funding grant"], ["💷", "pound money"], ["🧾", "receipt expenses"], ["🏦", "bank"],
  ["🤝", "handshake partnership collaboration"], ["👥", "people group team"], ["🧑‍🤝‍🧑", "people together"], ["💬", "speech chat discussion"],
  ["🌍", "globe world international"], ["🌱", "seedling growth new start"], ["🌳", "tree"], ["🌸", "blossom flower"],
  ["🏠", "house home"], ["🔧", "wrench fix repair"], ["🔨", "hammer build diy"], ["🛠️", "tools build"],
  ["🚗", "car travel"], ["✈️", "plane travel flight trip"], ["🧳", "luggage travel trip"], ["🗺️", "map travel"],
  ["🎨", "palette art design"], ["🎵", "music note"], ["🎸", "guitar music"], ["🎬", "film clapper video"],
  ["📷", "camera photo"], ["🎮", "game controller"], ["⚽", "football sport"], ["🏃", "running exercise"],
  ["❤️", "heart love health"], ["🩺", "stethoscope health medical"], ["🍎", "apple food health"], ["☕", "coffee"],
  ["⭐", "star important favourite"], ["🔥", "fire urgent hot"], ["🚀", "rocket launch"], ["🎯", "target goal aim"],
  ["🏆", "trophy award prize"], ["🎉", "party celebration"], ["🔒", "lock private secure"], ["🔑", "key"],
  ["❓", "question"], ["❗", "exclamation important"], ["⚠️", "warning"], ["🧩", "puzzle piece"],
];

/** Finds the picture an icon links to, from the note it's written in. Set when Praxis loads. */
let imageUrl: (target: string, source: string) => string | null = () => null;
export function setIconImages(find: typeof imageUrl): void {
  imageUrl = find;
}

/** An image in place of an icon. Always as an <img>, so nothing inside an SVG can run. */
function iconImage(el: HTMLElement, src: string, onError: () => void): void {
  const img = el.createEl("img", { cls: "praxis-icon-image", attr: { alt: "", draggable: "false" } });
  img.addEventListener("error", onError);
  img.src = src;
}

/**
 * Draws an icon value: an image from the vault, a Lucide icon if Obsidian has it, otherwise the text
 * itself (an emoji). `source` is the note it's written in; `onMissing` runs if there's nothing to
 * draw, which for a broken image is only known later.
 */
export function drawIcon(el: HTMLElement, value: string, source = "", onMissing?: () => void): void {
  el.empty();
  // The colour dot (or, in a stamp, the initials) instead of a name or link.
  const missing = (label: string) => {
    el.empty();
    el.addClass("is-missing");
    el.setAttr("aria-label", label);
    onMissing?.();
  };
  const icon = readIcon(value);
  if (icon.kind === "image") {
    const src = imageUrl(icon.target, source);
    const gone = `Image not found: ${icon.target}`;
    if (src) iconImage(el, src, () => missing(gone));
    else missing(gone);
  } else if (icon.kind === "unusable") missing(`Not an image in your vault: ${icon.text}`);
  else if (icon.kind === "name") {
    setIcon(el, icon.name);
    if (!el.querySelector("svg")) setIcon(el, `lucide-${icon.name}`);
    if (!el.querySelector("svg")) missing(icon.name);
  } else el.setText(icon.text);
}

/** The small mark before a project's name: its icon if it has one, otherwise a dot in its colour. */
export function projectMark(parent: HTMLElement, p: Project): HTMLElement {
  if (!p.icon) return parent.createSpan({ cls: "praxis-project-dot" });
  const el = parent.createSpan({ cls: "praxis-project-icon" });
  drawIcon(el, p.icon, p.path);
  return el;
}

/** Whether an icon is an image of your own, not an emoji or one of Obsidian's icons. */
export function isImageIcon(icon: string | undefined): boolean {
  return !!icon && readIcon(icon).kind === "image";
}

/** What a stamp is drawn from: a project, or the choices in a window before they're saved. */
export type StampSource = Pick<Project, "name" | "title" | "icon" | "stamp"> & { path?: string };

/**
 * A project's stamp: a badge in its colour with its icon, or its initials.
 * Its shape is the project's `stamp` style (Standard: round and double-ringed); `style` overrides it.
 * An image fills a plain circle instead, whatever the style (0.8.21); if it's missing, the style is back.
 */
export function projectStamp(parent: HTMLElement, p: StampSource, style?: StampStyle): HTMLElement {
  const shape = style ?? stampStyle(p.stamp);
  const el = parent.createSpan({ cls: `praxis-stamp ${isImageIcon(p.icon) ? "is-image" : `is-${shape}`}` });
  el.dataset.stamp = shape;
  const inner = el.createSpan({ cls: "praxis-stamp-icon" });
  const initials = () => {
    el.removeClass("is-image");
    el.addClass(`is-${shape}`);
    inner.empty();
    inner.removeClass("is-missing");
    inner.addClass("is-initials");
    inner.setText(projectInitials(displayName(p as Project)));
  };
  if (p.icon) drawIcon(inner, p.icon, p.path, initials);
  else initials();
  return el;
}

/**
 * A stamp to click (0.8.21). `does` says what a click does: it's shown on a small button when the stamp
 * is pointed at, and is the name screen readers give. Touch screens show a pencil on it instead.
 */
export function stampButton(parent: HTMLElement, p: StampSource, does: string, onClick: () => void): { button: HTMLButtonElement; stamp: HTMLElement } {
  const button = parent.createEl("button", { cls: "praxis-stamp-button", attr: { type: "button" } });
  const stamp = projectStamp(button, p);
  stamp.addClass("is-clickable");
  stamp.setAttr("aria-hidden", "true");
  setIcon(button.createSpan({ cls: "praxis-stamp-pencil", attr: { "aria-hidden": "true" } }), "pencil");
  button.createSpan({ cls: "praxis-stamp-tip", text: does });
  button.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
  });
  return { button, stamp };
}

/** Every Lucide icon name Obsidian has (without the "lucide-" prefix). */
function lucideNames(): string[] {
  try {
    return [...new Set(getIconIds().map((id) => id.replace(/^lucide-/, "")))].filter(isIconName).sort();
  } catch {
    return [];
  }
}

/** A few icons to show before anything is searched for. */
const STARTER = [
  "book-open", "pen-tool", "file-text", "graduation-cap", "presentation", "flask-conical", "microscope", "brain", "bar-chart-2",
  "line-chart", "calculator", "settings", "users", "user", "briefcase", "building-2", "landmark", "mail", "calendar", "clock",
  "folder", "clipboard-list", "lightbulb", "rocket", "target", "star", "heart", "home", "wrench", "globe", "plane", "music",
  "camera", "palette", "code", "database", "megaphone", "message-circle", "award", "shield", "coins", "leaf",
];

/** Finds an image already in the vault. */
class VaultImageModal extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private onPick: (file: TFile) => void,
  ) {
    super(app);
    this.limit = 40;
    this.emptyStateText = "No images found.";
    this.setPlaceholder("Search the images in your vault");
  }

  getItems(): TFile[] {
    return vaultImages(this.app);
  }

  getItemText(f: TFile): string {
    return f.path;
  }

  renderSuggestion(match: FuzzyMatch<TFile>, el: HTMLElement): void {
    const f = match.item;
    el.addClass("praxis-image-suggestion");
    const thumb = el.createSpan({ cls: "praxis-image-thumb" });
    iconImage(thumb, this.app.vault.getResourcePath(f), () => thumb.empty());
    const text = el.createDiv({ cls: "praxis-image-text" });
    text.createDiv({ text: f.name });
    if (f.parent && f.parent.path !== "/") text.createDiv({ cls: "praxis-image-folder", text: f.parent.path });
  }

  onChooseItem(f: TFile): void {
    this.onPick(f);
  }
}

/** Choose an icon: an image of your own, an emoji from a short list, any Obsidian (Lucide) icon by name, or paste one. */
export class IconPickerModal extends Modal {
  private query = "";
  private gridEl!: HTMLElement;
  private noteEl!: HTMLElement;
  private isOpen = false;
  private busy = false;
  private readonly names = lucideNames();

  constructor(
    app: App,
    private current: string | undefined,
    private onPick: (icon: string | null) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle("Choose an icon");
    this.contentEl.addClass("praxis-modal", "praxis-icon-picker");
    this.isOpen = true;
    this.renderOwn();
    const top = this.contentEl.createDiv({ cls: "praxis-icon-top" });
    const search = top.createEl("input", { type: "text", cls: "praxis-icon-search", attr: { placeholder: "Search, e.g. book, chart, teaching" } });
    search.addEventListener("input", () => {
      this.query = search.value.trim().toLowerCase();
      this.renderGrid();
    });
    const usePasted = () => {
      const text = paste.value.trim();
      if (!text) return;
      // A web address here is an image to fetch, not an emoji.
      if (/^https?:/i.test(text)) void this.bring(() => importUrl(this.app, text, () => this.isOpen));
      else this.pick(text);
    };
    const paste = top.createEl("input", { type: "text", cls: "praxis-icon-paste", attr: { placeholder: "Or paste any emoji", "aria-label": "Paste an emoji" } });
    paste.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) usePasted();
    });
    const use = top.createEl("button", { text: "Use" });
    use.addEventListener("click", () => usePasted());
    if (this.current) {
      const remove = top.createEl("button", { text: "No icon" });
      remove.addEventListener("click", () => {
        this.close();
        this.onPick(null);
      });
    }
    this.gridEl = this.contentEl.createDiv({ cls: "praxis-icon-sections" });
    this.renderGrid();
    window.setTimeout(() => search.focus(), 0);
  }

  /** Your own image (0.8.19): from this device, the vault, or a web address. */
  private renderOwn(): void {
    const own = this.contentEl.createDiv({ cls: "praxis-icon-own" });
    own.createDiv({ cls: "praxis-icon-heading", text: "Your own image" });
    const row = own.createDiv({ cls: "praxis-icon-own-row" });
    const file = row.createEl("input", { type: "file", cls: "praxis-icon-file", attr: { accept: "image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.svg", "aria-label": "Image file" } });
    file.addEventListener("change", () => {
      const chosen = file.files?.[0];
      if (chosen) void this.bring(() => importFile(this.app, chosen, () => this.isOpen));
      // So that choosing the same file again counts as a change.
      file.value = "";
    });
    const upload = row.createEl("button", { text: "Upload…", attr: { type: "button" } });
    upload.addEventListener("click", () => file.click());
    const vault = row.createEl("button", { text: "From vault…", attr: { type: "button" } });
    vault.addEventListener("click", () => new VaultImageModal(this.app, (f) => this.pick(iconLink(f.path))).open());
    const web = row.createDiv({ cls: "praxis-icon-web" });
    const link = web.createEl("input", { type: "url", cls: "praxis-icon-link", attr: { placeholder: "Or paste an image's web address", "aria-label": "Web address of an image", spellcheck: "false" } });
    const useLink = () => {
      const text = link.value.trim();
      if (text) void this.bring(() => importUrl(this.app, text, () => this.isOpen));
    };
    link.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) useLink();
    });
    web.createEl("button", { text: "Use", attr: { type: "button", "aria-label": "Use the image at this address" } }).addEventListener("click", useLink);
    this.noteEl = own.createDiv({ cls: "praxis-icon-note", attr: { role: "status" } });
  }

  /** Runs an upload or download, saying how it's going, then picks the image it saved. */
  private async bring(run: () => Promise<string | null>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.noteEl.removeClass("is-error");
    this.noteEl.setText("Getting the image…");
    try {
      const path = await run();
      if (path && this.isOpen) this.pick(iconLink(path));
    } catch (e) {
      if (!(e instanceof IconError)) console.error("Praxis: icon image", e);
      this.noteEl.addClass("is-error");
      this.noteEl.setText(e instanceof IconError ? e.message : "The image couldn't be saved in your vault.");
    } finally {
      this.busy = false;
    }
  }

  private pick(icon: string): void {
    this.close();
    this.onPick(icon);
  }

  private renderGrid(): void {
    const el = this.gridEl;
    el.empty();
    const q = this.query;
    const words = q.split(/\s+/).filter(Boolean);
    const emoji = EMOJI.filter(([e, k]) => !words.length || words.every((w) => k.includes(w) || e === w));
    const icons = q ? this.names.filter((n) => words.every((w) => n.includes(w))).slice(0, 160) : STARTER.filter((n) => !this.names.length || this.names.includes(n));
    const section = (title: string, items: string[], label: (i: string) => string) => {
      if (!items.length) return;
      el.createDiv({ cls: "praxis-icon-heading", text: title });
      const grid = el.createDiv({ cls: "praxis-icon-grid" });
      for (const item of items) {
        const b = grid.createEl("button", { cls: "praxis-icon-choice", attr: { "aria-label": label(item) } });
        drawIcon(b, item);
        if (item === this.current) b.addClass("is-active");
        b.addEventListener("click", () => this.pick(item));
      }
    };
    const mine = vaultImages(this.app, iconFolder()).filter((f) => words.every((w) => f.basename.toLowerCase().includes(w)));
    section("Your images", mine.map((f) => iconLink(f.path)), (l) => mine.find((f) => iconLink(f.path) === l)?.basename ?? l);
    section("Emoji", emoji.map(([e]) => e), (e) => EMOJI.find(([x]) => x === e)?.[1].split(" ")[0] ?? e);
    section(q ? "Icons" : "Icons (search for more)", icons, (n) => n);
    if (!el.childElementCount) el.createDiv({ cls: "praxis-empty is-small", text: "Nothing found. Paste an emoji instead." });
  }

  onClose(): void {
    this.isOpen = false;
    this.contentEl.empty();
  }
}
