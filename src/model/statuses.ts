/**
 * Project statuses: your own list, in your order. Each has the name written in project notes,
 * other names that also count as it (older names, ITM's), and whether it counts as finished
 * (folded away in the project list, hidden on the timeline by default).
 */
export interface ProjectStatusDef {
  id: string;
  name: string;
  /** Other names that count as this status (lower case). */
  matches: string[];
  finished: boolean;
}

export const DEFAULT_STATUSES: ProjectStatusDef[] = [
  { id: "doing", name: "In progress", matches: ["in progress", "doing", "started", "active"], finished: false },
  { id: "todo", name: "Planned", matches: ["planned", "to do", "todo"], finished: false },
  { id: "waiting", name: "Waiting", matches: ["waiting", "blocked", "on hold", "paused"], finished: false },
  { id: "done", name: "Done", matches: ["done", "complete", "completed"], finished: true },
  { id: "cancelled", name: "Cancelled", matches: ["cancelled", "canceled"], finished: true },
];

const norm = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, " ").trim();

/** The status a note's `status:` text means. Missing or unrecognised text counts as the default status. */
export function resolveStatus(text: string | undefined, statuses: ProjectStatusDef[]): string {
  const s = norm(text ?? "");
  if (s) {
    for (const st of statuses) if (norm(st.name) === s || st.matches.some((m) => norm(m) === s) || st.id === s) return st.id;
  }
  return defaultStatus(statuses).id;
}

/** Where projects without a (recognised) status go: "Planned" if it exists, else the first unfinished status. */
export function defaultStatus(statuses: ProjectStatusDef[]): ProjectStatusDef {
  return statuses.find((s) => s.id === "todo") ?? statuses.find((s) => !s.finished) ?? statuses[0] ?? DEFAULT_STATUSES[1];
}

export function statusById(statuses: ProjectStatusDef[], id: string): ProjectStatusDef | undefined {
  return statuses.find((s) => s.id === id);
}

export function statusName(statuses: ProjectStatusDef[], id: string): string {
  return statusById(statuses, id)?.name ?? id;
}

export function isFinishedStatus(statuses: ProjectStatusDef[], id: string): boolean {
  return statusById(statuses, id)?.finished ?? false;
}

/** A status by its name, an older name, or its id; for queries. */
export function findStatus(statuses: ProjectStatusDef[], text: string): ProjectStatusDef | undefined {
  const s = norm(text);
  return statuses.find((st) => norm(st.name) === s || st.matches.some((m) => norm(m) === s) || st.id === s);
}

/** Keeps a renamed status answering to its old name, so notes still using it keep working. */
export function renameStatus(st: ProjectStatusDef, name: string): ProjectStatusDef {
  const old = norm(st.name);
  const matches = st.matches.includes(old) ? st.matches : [...st.matches, old];
  return { ...st, name: name.trim(), matches: matches.filter((m) => m !== norm(name)).concat(norm(name)) };
}

