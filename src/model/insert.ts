/**
 * Adds a line to a note's text, under a heading if one is given. Pure, so it can be
 * tested; the Obsidian side wraps it in vault.process.
 *
 * - With a heading that exists: after the last non-blank line of that section.
 * - With a heading that doesn't exist: a new "## heading" section at the end.
 * - Without a heading: after the last non-blank line of the note.
 *
 * The line may be several lines (a task with its note under it); they're written together.
 */
export function insertLine(data: string, line: string, heading?: string): string {
  const eol = data.includes("\r\n") ? "\r\n" : "\n";
  const lines = data.split(/\r?\n/);
  const trailingNewline = data.endsWith("\n");
  if (trailingNewline) lines.pop();
  const added = line.split(/\r?\n/);

  const lastContent = (from: number, to: number) => {
    for (let i = to - 1; i >= from; i--) if (lines[i].trim()) return i;
    return from - 1;
  };

  const wanted = heading?.trim().replace(/^#+\s*/, "").toLowerCase();
  if (wanted) {
    const at = lines.findIndex((l) => {
      const m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
      return !!m && m[2].trim().toLowerCase() === wanted;
    });
    if (at >= 0) {
      const level = /^(#{1,6})/.exec(lines[at])![1].length;
      let end = lines.length;
      for (let i = at + 1; i < lines.length; i++) {
        const m = /^(#{1,6})\s/.exec(lines[i]);
        if (m && m[1].length <= level) {
          end = i;
          break;
        }
      }
      const after = Math.max(at, lastContent(at + 1, end));
      lines.splice(after + 1, 0, ...added);
      return lines.join(eol) + (trailingNewline ? eol : "");
    }
    const last = lastContent(0, lines.length);
    const head = lines.slice(0, last + 1);
    const block = [...(head.length ? [""] : []), `## ${heading!.trim().replace(/^#+\s*/, "")}`, "", ...added];
    return [...head, ...block].join(eol) + eol;
  }

  if (!data.trim()) return added.join(eol) + eol;
  const last = lastContent(0, lines.length);
  lines.splice(last + 1, 0, ...added);
  return lines.join(eol) + (trailingNewline ? eol : "");
}
