import type { NoteBlock } from "../task/note";
import { ParsedTask } from "../task/types";
import type { ProjectStatusDef } from "./statuses";
import type { SequenceInfo, StepInfo } from "./sequence";

/** What the index knows about one note, gathered from Obsidian's metadata cache. */
export interface NoteInput {
  path: string;
  basename: string;
  frontmatter?: Record<string, unknown>;
  /** Every tag in the note, with "#", as Obsidian's getAllTags returns them. */
  tags: string[];
  headings: { line: number; level: number; text: string }[];
  tasks: { line: number; parentLine: number; parsed: ParsedTask; noteBlock?: NoteBlock }[];
}

export interface Project {
  path: string;
  /** The note's file name without extension. */
  name: string;
  /** The note's `title` property, if it has one. */
  title?: string;
  /** The main short name, shown on pills. */
  short?: string;
  /** Every short name the project answers to (the main one first). */
  shorts: string[];
  /** The id of its project status (see ProjectStatusDef). */
  status: string;
  /** The `status:` text as written in the note. */
  statusText?: string;
  colour?: string;
  deadline?: string;
  start?: string;
  end?: string;
  parentPath?: string;
  description?: string;
  /** Its `group` property (e.g. Work), for grouping projects other than by status. */
  group?: string;
  /** Its `icon` property: an emoji, the name of an Obsidian (Lucide) icon, or a link to an image (0.8.19; see projectIcon.ts). */
  icon?: string;
  /** Its `stamp` property: the shape of its badge (see STAMP_STYLES). None means Standard. */
  stamp?: string;
  /** Another project uses the same short name. */
  duplicateShort: boolean;
}

export type ProjectSource = "marker" | "note" | "property" | "parent" | "none";

export interface IndexedTask extends ParsedTask {
  /** "path:line" (zero-based line). */
  id: string;
  path: string;
  basename: string;
  lineNo: number;
  heading?: string;
  /** Under the plan heading of its note. */
  inPlan: boolean;
  parentId?: string;
  childIds: string[];
  depth: number;
  /** Resolved project note paths, in priority order. */
  projectPaths: string[];
  projectSource: ProjectSource;
  /** +markers that matched no project's short name. */
  unknownProjects: string[];
  /** Tags of the note the task is in, with "#". */
  noteTags: string[];
  /** The task's note: on its line (`note: …`), on the lines under it, or both (line first). */
  note?: string;
  /** Where the note under the task is, if there is one. */
  noteBlock?: NoteBlock;
  /** A step of a sequence: a numbered task under a parent (0.8.11). */
  step?: StepInfo;
  /** A parent whose numbered subtasks are a sequence (0.8.11). */
  sequence?: SequenceInfo;
}

export interface Model {
  tasks: IndexedTask[];
  byId: Map<string, IndexedTask>;
  projects: Map<string, Project>;
  /** Lower-cased short name to projects (more than one = duplicate). */
  byShort: Map<string, Project[]>;
  /** Each project's tasks in next-step order (open first, then closed). */
  projectTasks: Map<string, IndexedTask[]>;
  /** Position of a task in its first project's order. */
  projectOrder: Map<string, number>;
  /** Project statuses in your order. */
  statuses: ProjectStatusDef[];
}

export interface BuildOptions {
  planHeading: string;
  excludeTag: string;
  /** Resolves a wikilink target to a note path, as Obsidian would. */
  resolveLink: (linktext: string, sourcePath: string) => string | undefined;
  /** Project statuses (default: In progress, Planned, Waiting, Done, Cancelled). */
  statuses?: ProjectStatusDef[];
  /** The tag that makes a note a project (default: project). */
  projectTag?: string;
}
