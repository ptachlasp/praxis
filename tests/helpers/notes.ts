import { parse as parseYaml } from "yaml";
import { NoteInput } from "../../src/model/types";
import { readNoteBlock } from "../../src/task/note";
import { parseTaskLine } from "../../src/task/parse";

/** Builds a NoteInput from Markdown roughly the way Obsidian's metadata cache would. */
export function note(path: string, text: string): NoteInput {
  const lines = text.split("\n");
  let frontmatter: Record<string, unknown> | undefined;
  let start = 0;
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    frontmatter = parseYaml(lines.slice(1, end).join("\n")) ?? {};
    start = end + 1;
  }
  const headings: NoteInput["headings"] = [];
  const tasks: NoteInput["tasks"] = [];
  const tags = new Set<string>();
  const fmTags = frontmatter?.tags;
  for (const t of Array.isArray(fmTags) ? fmTags : typeof fmTags === "string" ? [fmTags] : []) tags.add(`#${t}`);
  const stack: { indent: number; line: number }[] = [];
  let fence = false;
  for (let i = start; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*```/.test(l)) { fence = !fence; continue; }
    if (fence) continue;
    const h = /^(#{1,6})\s+(.*)$/.exec(l);
    if (h) { headings.push({ line: i, level: h[1].length, text: h[2].trim() }); stack.length = 0; continue; }
    for (const m of l.matchAll(/(?:^|\s)(#[\p{L}\p{N}_/-]+)/gu)) tags.add(m[1]);
    const li = /^(\s*)(?:[-*+]|\d+[.)])\s/.exec(l);
    // Indented text under a list item (a note, say) doesn't end the list.
    if (!li) { if (l.trim() === "" || /^\s+\S/.test(l)) continue; stack.length = 0; continue; }
    const indent = li[1].replace(/\t/g, "    ").length;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const parentLine = stack.length ? stack[stack.length - 1].line : -1;
    stack.push({ indent, line: i });
    const parsed = parseTaskLine(l);
    if (parsed) tasks.push({ line: i, parentLine, parsed, noteBlock: readNoteBlock(lines, i) });
  }
  const basename = path.split("/").pop()!.replace(/\.md$/, "");
  return { path, basename, frontmatter, tags: [...tags], headings, tasks };
}

/** Link resolution by basename, enough for tests. */
export function linkResolver(paths: string[]) {
  return (target: string) => paths.find((p) => p.replace(/\.md$/, "").split("/").pop()!.toLowerCase() === target.toLowerCase() || p === target || p === `${target}.md`);
}
