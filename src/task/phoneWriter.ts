/**
 * 0.8.9: which device writes the phone app's note. Pure, so it can be tested.
 *
 * One device writes `Praxis/reminders.md` at a time (two writing at once would leave Sync with two
 * versions). Before 0.8.9 that was simply the device where it was switched on, so if that computer
 * was off the phone's reminders and home-screen lists went stale. Now the note says who wrote it and
 * when; the writer writes at least every half hour; and any other device with Obsidian open takes
 * over when the note has gone quiet for an hour, or when a home-screen list's query has changed and
 * the note still has the old results a couple of minutes later. A writer that finds another device
 * has written since it last did steps back.
 */

/** Who last wrote the note, and when (ms). */
export interface NoteWriter {
  device: string;
  at: number;
}

/** The writer writes at least this often, even when nothing has changed. */
export const HEARTBEAT_MS = 30 * 60 * 1000;
/** Another device takes over once the note is this old. */
export const STALE_MS = 65 * 60 * 1000;
/** …or once a changed list query has gone unanswered this long. */
export const QUERY_GRACE_MS = 2 * 60 * 1000;

/** The `writer` recorded in the note's JSON, if any. */
export function readNoteWriter(text: string | undefined): NoteWriter | undefined {
  const data = noteData(text);
  const w = data?.writer as Partial<NoteWriter> | undefined;
  if (!w || typeof w.device !== "string" || typeof w.at !== "number") return undefined;
  return { device: w.device, at: w.at };
}

/** A query as lines, without blank ones or spaces at the ends (as the app compares them). */
export function normalQuery(q: string | undefined): string {
  return (q ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l)
    .join("\n");
}

/**
 * The lists whose query in their file isn't the one the note has results for (or that have no
 * results yet): a change on the phone that the writer hasn't answered.
 */
export function unansweredLists(files: { id: string; query: string }[], noteText: string | undefined): string[] {
  const widgets = (noteData(noteText)?.widgets ?? {}) as Record<string, { query?: string }>;
  return files.filter((f) => normalQuery(widgets[f.id]?.query) !== normalQuery(f.query)).map((f) => f.id);
}

export type WriterMove =
  /** This device writes: when something changed, or for the heartbeat. */
  | "write"
  /** Another device has taken over since this one last wrote: let it. */
  | "yield"
  /** The writer has gone quiet, or left a changed list unanswered: write here from now on. */
  | "take-over"
  /** Another device writes and is keeping up. */
  | "leave";

export interface WriterState {
  /** This device. */
  me: string;
  /** The synced setting: the writer's device id ("" = whoever switched it on, before 0.8.7). */
  setting: string;
  /** Who the note says wrote it; for a note from before 0.8.9, its last-modified time and no device. */
  note?: { device?: string; at: number };
  /** When this device last wrote the note (kept on the device). */
  lastWrote?: number;
  /** Since when a changed list has been waiting for an answer, as seen here. */
  unansweredSince?: number;
  now: number;
}

/** What this device should do about the note now. */
export function writerMove(s: WriterState): WriterMove {
  const mine = !s.setting || s.setting === s.me;
  const other = s.note?.device && s.note.device !== s.me ? s.note : undefined;
  if (mine) {
    // Someone else wrote after this device last did: they took over while this one was away.
    if (other && other.at > (s.lastWrote ?? 0)) return "yield";
    return "write";
  }
  if (!s.note || s.now - s.note.at > STALE_MS) return "take-over";
  if (s.unansweredSince !== undefined && s.now - s.unansweredSince >= QUERY_GRACE_MS) return "take-over";
  return "leave";
}

/** "a few seconds ago", "4 minutes ago", "2 hours ago", "3 days ago". */
export function agoText(ms: number): string {
  const min = Math.floor(ms / 60000);
  if (min < 1) return "a few seconds ago";
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"} ago`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.floor(h / 24);
  return `${d} days ago`;
}

function noteData(text: string | undefined): Record<string, unknown> | undefined {
  if (!text) return undefined;
  const m = /```json\s*\n([\s\S]*?)\n```/.exec(text);
  if (!m) return undefined;
  try {
    return JSON.parse(m[1]) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}
