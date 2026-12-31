/** Which note a new task goes into (0.9.5). Pure. */
import { parseTaskLine } from "../task/parse";
import { displayName } from "./build";
import { Project } from "./types";

/** A project's own note (else the daily note), always the daily note, or always one note. */
export type TasksGoTo = "project" | "daily" | "note";

export interface TaskTarget {
  kind: TasksGoTo;
  /** The note's path. */
  path: string;
  /** The name shown after "Goes into". */
  name: string;
  /** The name in the menu. */
  menuName: string;
}

/**
 * Where new tasks go, from saved settings. Before 0.9.5 everyone without one note of their own was on
 * "daily"; they move to project notes once. `projectNotes` marks settings that have been through this.
 */
export function readTasksGoTo(saved: { tasksGoTo?: unknown; projectNotes?: unknown }): TasksGoTo {
  if (saved.tasksGoTo === "note") return "note";
  if (saved.tasksGoTo === "daily" && saved.projectNotes === true) return "daily";
  return "project";
}

/** The first project named on a task line, wherever its +Short is. */
export function projectOfLine(line: string, byShort: Map<string, Project[]>): Project | undefined {
  for (const mention of parseTaskLine(line)?.projects ?? []) {
    const project = byShort.get(mention.name.toLowerCase())?.[0];
    if (project) return project;
  }
  return undefined;
}

/** The notes a task can go into; the first is the usual one, by the setting. */
export function taskTargets(goTo: TasksGoTo, dailyPath: string, notePath: string, project?: Project): TaskTarget[] {
  const bare = (path: string) => path.replace(/\.md$/, "");
  const daily: TaskTarget = { kind: "daily", path: dailyPath, name: bare(dailyPath), menuName: `Daily note: ${bare(dailyPath).split("/").pop()}` };
  const own: TaskTarget[] = project ? [{ kind: "project", path: project.path, name: displayName(project), menuName: `Project note: ${displayName(project)}` }] : [];
  if (goTo === "note" && notePath) return [{ kind: "note", path: notePath, name: bare(notePath), menuName: `Your note: ${bare(notePath)}` }, ...own, daily];
  return goTo === "project" ? [...own, daily] : [daily, ...own];
}
