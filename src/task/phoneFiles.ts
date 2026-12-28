/**
 * The Praxis folder: icons, backups and the phone app's files, all in one place that can be hidden in
 * Obsidian's Excluded files and still syncs (0.8.7). Its name and place are a setting (0.9).
 */
import { cleanFolder, folderProblem } from "../model/folders";

export const DEFAULT_FOLDER = "Praxis";
/** Before 0.8.7. */
export const OLD_PHONE_NOTE = "Praxis reminders.md";
export const OLD_PHONE_INBOX = "Praxis inbox";

/** What Praxis keeps in the folder; anything else there is yours, and is never moved. */
export const PRAXIS_ITEMS = ["reminders.md", "inbox", "widgets", "icons", "backups"];

let folder = DEFAULT_FOLDER;
let before: string[] = [];

/** Called when the settings load or change. `earlier` are the folders used before, newest first. */
export function setPraxisFolder(name: string, earlier: string[] = []): void {
  const clean = cleanFolder(name);
  folder = folderProblem(clean) ? DEFAULT_FOLDER : clean;
  before = earlier.filter((f) => f !== folder);
}

export const praxisFolder = (): string => folder;
export const phoneNote = (): string => `${folder}/reminders.md`;
export const phoneInbox = (): string => `${folder}/inbox`;
export const phoneWidgets = (): string => `${folder}/widgets`;
/** Where images you upload or fetch for projects are kept. */
export const iconFolder = (): string => `${folder}/icons`;
export const backupFolder = (): string => `${folder}/backups`;

/** The Praxis folders to look in: today's, then the ones before it, and always the first one of all. */
export const praxisFolders = (): string[] => [...new Set([folder, ...before, DEFAULT_FOLDER])];

/**
 * Every inbox tasks may be waiting in: a phone app that hasn't been told about a new folder goes on
 * using the old one, and its tasks mustn't be lost.
 */
export const inboxFolders = (): string[] => [...praxisFolders().map((f) => `${f}/inbox`), OLD_PHONE_INBOX];

/** Files Praxis and the app keep for each other: never read as tasks. */
export function isPhoneFile(path: string): boolean {
  return (
    path === OLD_PHONE_NOTE ||
    path.startsWith(`${OLD_PHONE_INBOX}/`) ||
    praxisFolders().some((f) => path === `${f}/reminders.md` || path.startsWith(`${f}/inbox/`) || path.startsWith(`${f}/widgets/`))
  );
}

/** Whether a note is the generated reminders note (so it may be removed when moving over). */
export function isGeneratedPhoneNote(text: string): boolean {
  return /^---\r?\npraxis: reminders\r?\n---/.test(text.replace(/^\ufeff/, ""));
}
