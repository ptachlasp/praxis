import { AbstractInputSuggest, App, TAbstractFile, TFile, TFolder } from "obsidian";

/** Suggests the vault's folders, or its notes, under a box in the settings (0.9). */
export class PathSuggest extends AbstractInputSuggest<TAbstractFile> {
  constructor(
    app: App,
    private box: HTMLInputElement,
    private kind: "folder" | "note",
    private picked: (path: string) => void,
  ) {
    super(app, box);
  }

  protected getSuggestions(typed: string): TAbstractFile[] {
    const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
    const all: TAbstractFile[] = this.kind === "note" ? this.app.vault.getMarkdownFiles() : this.app.vault.getAllFolders();
    return all.filter((f) => words.every((w) => f.path.toLowerCase().includes(w))).sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path)).slice(0, 50);
  }

  renderSuggestion(item: TAbstractFile, el: HTMLElement): void {
    el.setText(shown(item));
  }

  selectSuggestion(item: TAbstractFile): void {
    this.box.value = shown(item);
    this.picked(shown(item));
    this.close();
  }
}

const shown = (item: TAbstractFile): string => (item instanceof TFile ? item.path.replace(/\.md$/i, "") : item instanceof TFolder ? item.path : "");
