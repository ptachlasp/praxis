/**
 * Folder and note paths typed in the settings (0.9). Pure.
 */

/** A folder as Obsidian writes it: no slashes at the ends, one between parts. */
export const cleanFolder = (text: string): string =>
  text
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean)
    .join("/");

/** What's wrong with a folder's name, in words for the person, or undefined if it's fine. */
export function folderProblem(folder: string): string | undefined {
  if (!folder) return "Give the folder a name.";
  if (/[\\:*?"<>|#^[\]\p{Cc}]/u.test(folder)) return 'A folder\'s name can\'t have any of these: \\ : * ? " < > | # ^ [ ]';
  if (folder.split("/").some((part) => part.startsWith("."))) return "A folder's name can't start with a full stop: Obsidian hides those.";
  return undefined;
}

/** Where a path is after something was renamed or moved: the thing itself, or a folder it's in. */
export function movedPath(path: string, from: string, to: string): string {
  if (path === from) return to;
  return path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
}

/** A note's path from a setting, where ".md" may be left out. */
export function notePath(setting: string): string {
  const path = cleanFolder(setting);
  return !path || /\.md$/i.test(path) ? path : `${path}.md`;
}

/** A tag as typed, without the # and anything a tag can't hold: "#Work/Project " → "Work/Project". */
export function cleanTag(text: string): string {
  const tag = text
    .replace(/[^\p{L}\p{N}_/-]/gu, "")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/{2,}/g, "/");
  // Obsidian doesn't read a number on its own as a tag.
  return /^\d*$/.test(tag) ? "" : tag;
}
