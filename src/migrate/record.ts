import { Move } from "./itm";

/** What a migration did, saved (before anything is written) so it can be undone. */
export interface MigrationRecord {
  /** "short": a project's short name rewritten in its tasks (0.7.13). */
  /** "cleanup": old done tasks deleted; "to-tasks": task lines written back in the Tasks format (0.8). */
  kind: "itm" | "tasks" | "short" | "cleanup" | "to-tasks";
  /** When it ran (ISO). */
  date: string;
  writes: { path: string; before: string; after?: string }[];
  moves: Move[];
  undone?: string;
}

/** A note's path as Praxis would have written it: inside the vault, and in no hidden folder. */
export function isNotePath(path: unknown): path is string {
  return typeof path === "string" && /\.md$/i.test(path) && !/^[a-z]:|[\\\p{Cc}]/iu.test(path) && path.split("/").every((part) => part !== "" && !part.startsWith("."));
}

/**
 * A migration.json's contents, or undefined if it isn't a record Praxis could have made. Undo writes
 * and moves whatever the record names, so nothing in the file is taken on trust (0.9).
 */
export function readRecord(json: string): MigrationRecord | undefined {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (!isObject(data)) return undefined;
  const { kind, date, writes, moves, undone } = data;
  if (typeof kind !== "string" || typeof date !== "string" || Number.isNaN(Date.parse(date))) return undefined;
  if (undone !== undefined && typeof undone !== "string") return undefined;
  if (!Array.isArray(writes) || !Array.isArray(moves)) return undefined;
  const goodWrite = (w: unknown) => isObject(w) && isNotePath(w.path) && typeof w.before === "string" && (w.after === undefined || typeof w.after === "string");
  const goodMove = (m: unknown) => isObject(m) && isNotePath(m.from) && isNotePath(m.to);
  return writes.every(goodWrite) && moves.every(goodMove) ? (data as unknown as MigrationRecord) : undefined;
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
