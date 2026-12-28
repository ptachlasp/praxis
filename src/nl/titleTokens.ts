import { parseWhen } from "./when";

/**
 * Task-line markers typed into the edit window's title (0.8.1): `p1`–`p3`, `+Short` and `{deadline}`.
 * The title box moves them into their own fields, as Quick add reads them from its box.
 */
export type TitleToken =
  | { kind: "priority"; value: 1 | 2 | 3 }
  | { kind: "project"; value: string }
  | { kind: "deadline"; value: string };

/** One word (or a `{…}` group) read as a marker, or nothing. A deadline must be one day, with an optional time. */
export function readToken(word: string, today: string): TitleToken | undefined {
  let m: RegExpExecArray | null;
  if ((m = /^[pP]([123])$/.exec(word))) return { kind: "priority", value: Number(m[1]) as 1 | 2 | 3 };
  if ((m = /^\+(\p{L}[\p{L}\p{N}_-]*)$/u.exec(word))) return { kind: "project", value: m[1] };
  if ((m = /^\{([^{}]+)\}$/.exec(word))) {
    const s = parseWhen(m[1].trim(), today, true);
    if (s && !s.end && !s.endDate && !s.durationMinutes) return { kind: "deadline", value: m[1].trim() };
  }
  return undefined;
}

const LAST = /(^|\s)(\{[^{}]+\}|\S+)$/u;

/**
 * A marker just finished at the end of the title: the cursor is after the space typed after it,
 * with nothing but spaces beyond. Gives the title without it (ending in one space) and the cursor.
 */
export function tokenJustTyped(text: string, cursor: number, today: string): { token: TitleToken; text: string; cursor: number } | undefined {
  if (cursor < 2 || !/\s/.test(text[cursor - 1]) || text.slice(cursor).trim()) return undefined;
  const before = text.slice(0, cursor).replace(/\s+$/, "");
  const m = LAST.exec(before);
  if (!m) return undefined;
  const token = readToken(m[2], today);
  if (!token) return undefined;
  const kept = before.slice(0, m.index + m[1].length).replace(/\s+$/, "");
  // A title is never left empty: "p1" alone stays as typed.
  if (!kept.trim()) return undefined;
  const next = `${kept} `;
  return { token, text: next, cursor: next.length };
}

/** Markers at the end of the title, read from the end as Quick add does. The title keeps at least one word. */
export function trailingTokens(text: string, today: string): { title: string; tokens: TitleToken[] } {
  let rest = text.replace(/\s+$/, "");
  const tokens: TitleToken[] = [];
  for (let guard = 0; guard < 30; guard++) {
    const m = LAST.exec(rest);
    if (!m) break;
    const token = readToken(m[2], today);
    if (!token) break;
    const kept = rest.slice(0, m.index + m[1].length).replace(/\s+$/, "");
    if (!kept.trim()) break;
    tokens.unshift(token);
    rest = kept;
  }
  return { title: rest, tokens };
}
