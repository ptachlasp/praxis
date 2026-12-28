import { App, TFile, TFolder } from "obsidian";
import { isGeneratedPhoneNote, phoneNote, PRAXIS_ITEMS } from "../task/phoneFiles";

/** Makes a folder, and any it's in, if they aren't there yet. */
export async function ensureFolder(app: App, path: string): Promise<void> {
  let at = "";
  for (const part of path.split("/")) {
    at = at ? `${at}/${part}` : part;
    if (!app.vault.getAbstractFileByPath(at)) await app.vault.createFolder(at);
  }
}

/** Praxis's own things in a folder, by name. */
export function praxisItems(app: App, folder: string): string[] {
  return PRAXIS_ITEMS.filter((name) => app.vault.getAbstractFileByPath(`${folder}/${name}`));
}

/** A name nothing else has in a folder: "a.png", then "a 2.png". */
function freeName(app: App, folder: string, name: string): string {
  const m = /^(.*?)(\.[^.]+)?$/.exec(name);
  for (let i = 1; ; i++) {
    const tried = i === 1 ? name : `${m?.[1] ?? name} ${i}${m?.[2] ?? ""}`;
    if (!app.vault.getAbstractFileByPath(`${folder}/${tried}`)) return tried;
  }
}

/**
 * Moves Praxis's own things from one folder to another through Obsidian, so links to icons follow.
 * Your own notes in the old folder stay; it's removed only if nothing is left in it. Nothing is ever
 * overwritten: where both places have a file of the same name, the one moved is numbered.
 */
export async function movePraxisItems(app: App, from: string, to: string): Promise<void> {
  const { vault, fileManager } = app;
  await ensureFolder(app, to);
  for (const name of praxisItems(app, from)) {
    const item = vault.getAbstractFileByPath(`${from}/${name}`);
    const there = vault.getAbstractFileByPath(`${to}/${name}`);
    if (!item) continue;
    // A note of your own that happens to have this name.
    if (item instanceof TFile && !isGeneratedPhoneNote(await vault.read(item))) continue;
    if (!there) await fileManager.renameFile(item, `${to}/${name}`);
    else if (item instanceof TFolder && there instanceof TFolder) {
      for (const child of [...item.children]) await fileManager.renameFile(child, `${to}/${name}/${freeName(app, `${to}/${name}`, child.name)}`);
      await removeIfEmpty(app, `${from}/${name}`);
    } else if (item instanceof TFile) {
      await fileManager.trashFile(item); // Praxis writes this note afresh
    }
  }
  await removeIfEmpty(app, from);
}

async function removeIfEmpty(app: App, path: string): Promise<void> {
  const folder = app.vault.getAbstractFileByPath(path);
  if (folder instanceof TFolder && !folder.children.length) await app.fileManager.trashFile(folder);
}

/**
 * The folder another of your devices has moved the reminders note to, if this device's own note has
 * gone: plugin settings don't always sync, but the note does.
 */
export async function folderFromOtherDevice(app: App): Promise<string | undefined> {
  if (app.vault.getAbstractFileByPath(phoneNote())) return undefined;
  for (const f of app.vault.getMarkdownFiles()) {
    if (!f.path.endsWith("/reminders.md")) continue;
    if (isGeneratedPhoneNote(await app.vault.read(f))) return f.path.slice(0, -"/reminders.md".length);
  }
  return undefined;
}
