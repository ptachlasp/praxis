import { App, getAllTags, normalizePath, TFile, TFolder } from "obsidian";
import { FrontmatterPatch, Move, NoteChange, patchFrontmatter } from "./itm";
import { MigrationRecord, readRecord } from "./record";
import { backupFolder, praxisFolders } from "../task/phoneFiles";

export type { MigrationRecord } from "./record";

export interface VaultSnapshot {
  texts: Map<string, string>;
  frontmatter: Map<string, Record<string, unknown>>;
  tags: Map<string, string[]>;
}

/** Reads every note (text, properties, tags) for planning. */
export async function readVault(app: App): Promise<VaultSnapshot> {
  const texts = new Map<string, string>();
  const frontmatter = new Map<string, Record<string, unknown>>();
  const tags = new Map<string, string[]>();
  for (const f of app.vault.getMarkdownFiles()) {
    texts.set(f.path, await app.vault.cachedRead(f));
    const cache = app.metadataCache.getFileCache(f);
    frontmatter.set(f.path, (cache?.frontmatter as Record<string, unknown>) ?? {});
    tags.set(f.path, (cache ? getAllTags(cache) : []) ?? []);
  }
  return { texts, frontmatter, tags };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Where backups went from 0.8 to 0.8.22 when no archive folder was set. */
const OLD_BACKUPS = "Praxis backups";

/** The folder that holds backups: the top folder of the archive setting ("Archive"), else the Praxis folder's own. */
export function migrationRoot(archiveFolder: string): string {
  const first = archiveFolder.replace(/^\/+/, "").split("/")[0];
  return first || backupFolder();
}

/** What a record's kind is called in messages. */
export function kindName(kind: MigrationRecord["kind"]): string {
  return { itm: "Integrated Task Manager", tasks: "Tasks", short: "a short name change", cleanup: "old done tasks deleted", "to-tasks": "back to the Tasks format" }[kind] ?? "a change";
}

async function ensureFolder(app: App, path: string): Promise<void> {
  const parts = normalizePath(path).split("/");
  let cur = "";
  for (const p of parts) {
    cur = cur ? `${cur}/${p}` : p;
    if (!app.vault.getAbstractFileByPath(cur)) await app.vault.createFolder(cur);
  }
}

async function freePath(app: App, path: string, folder = false): Promise<string> {
  if (!app.vault.getAbstractFileByPath(path) && !(await app.vault.adapter.exists(path))) return path;
  const m = folder ? [path, path, ""] : /^(.*?)(\.[^./]+)?$/.exec(path)!;
  for (let i = 2; ; i++) {
    const p = `${m[1]} ${i}${m[2] ?? ""}`;
    if (!app.vault.getAbstractFileByPath(p) && !(await app.vault.adapter.exists(p))) return p;
  }
}

export interface ApplyResult {
  /** Notes that changed after the review was made. If any did, nothing at all was written. */
  changedSince?: string[];
  folder: string;
  logPath: string;
  changed: number;
  moved: number;
  /** Notes left alone because they changed after the review was made. */
  skipped: string[];
}

/**
 * Makes the planned changes. Before anything is written, every note about to change is copied
 * into migration.json in a new dated folder; a readable log note goes beside it.
 */
export async function applyMigration(
  app: App,
  kind: MigrationRecord["kind"],
  changes: NoteChange[],
  moves: Move[],
  opts: { archiveFolder: string; planned: Map<string, string>; title: string; resolveLink: (target: string, from: string) => string | undefined },
): Promise<ApplyResult> {
  // Changes depend on each other (a hub's tasks leave it only because they arrive in the project),
  // so if any note changed since the review, nothing is written and the review is made again.
  const changedSince: string[] = [];
  for (const c of changes) {
    const f = app.vault.getAbstractFileByPath(c.path);
    const planned = opts.planned.get(c.path);
    if (!(f instanceof TFile) || (planned !== undefined && (await app.vault.read(f)) !== planned)) changedSince.push(c.path);
  }
  for (const m of moves) if (!(app.vault.getAbstractFileByPath(m.from) instanceof TFile)) changedSince.push(m.from);
  if (changedSince.length) return { changedSince, folder: "", logPath: "", changed: 0, moved: 0, skipped: [] };

  const now = new Date();
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}.${pad(now.getMinutes())}`;
  const folder = await freePath(app, `${migrationRoot(opts.archiveFolder)}/Praxis migration ${stamp}`, true);
  await ensureFolder(app, folder);

  // 1. Back up first.
  const record: MigrationRecord = { kind, date: now.toISOString(), writes: [], moves: [] };
  for (const c of changes) {
    const f = app.vault.getAbstractFileByPath(c.path);
    if (f instanceof TFile) record.writes.push({ path: c.path, before: await app.vault.read(f) });
  }
  const jsonPath = `${folder}/migration.json`;
  await app.vault.adapter.write(jsonPath, JSON.stringify(record, null, 1));

  // 2. Write. A note that changed since the review was made is left alone.
  const skipped: string[] = [];
  let changed = 0;
  for (const c of changes) {
    const f = app.vault.getAbstractFileByPath(c.path);
    if (!(f instanceof TFile)) continue;
    const w = record.writes.find((x) => x.path === c.path)!;
    if (opts.planned.has(c.path) && w.before !== opts.planned.get(c.path)) {
      skipped.push(c.path);
      continue;
    }
    if (c.text !== undefined && c.text !== w.before) await app.vault.modify(f, c.text);
    if (c.frontmatter) await app.fileManager.processFrontMatter(f, (fm: Record<string, unknown>) => patchFrontmatter(fm, c.frontmatter as FrontmatterPatch, (r) => opts.resolveLink(r, c.path)));
    w.after = await app.vault.read(f);
    if (w.after !== w.before) changed++;
  }
  record.writes = record.writes.filter((w) => w.after !== undefined && w.after !== w.before);

  // 3. Move (archive) last.
  for (const m of moves) {
    if (skipped.includes(m.from)) continue;
    const f = app.vault.getAbstractFileByPath(m.from);
    if (!(f instanceof TFile)) continue;
    const dir = m.to.includes("/") ? m.to.slice(0, m.to.lastIndexOf("/")) : "";
    if (dir) await ensureFolder(app, dir);
    const to = await freePath(app, m.to);
    await app.fileManager.renameFile(f, to);
    record.moves.push({ from: m.from, to });
  }
  await app.vault.adapter.write(jsonPath, JSON.stringify(record, null, 1));

  // 4. The log.
  const logPath = `${folder}/Migration log.md`;
  await app.vault.create(logPath, migrationLog(opts.title, now, changes.filter((c) => !skipped.includes(c.path)), record.moves, skipped));
  return { folder, logPath, changed, moved: record.moves.length, skipped };
}

const fence = (lines: string[]) => ["```", ...lines, "```"];

/** A readable account of the migration. Task lines sit in code blocks so they're never read as tasks. */
export function migrationLog(title: string, when: Date, changes: NoteChange[], moves: Move[], skipped: string[]): string {
  const out = [
    "---",
    "tags:",
    "  - no-task",
    "---",
    `# ${title}`,
    "",
    `Run on ${when.toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" })}. Every note was copied into \`migration.json\` in this folder before it was changed. To undo, go to Settings → Praxis → Maintenance → Undo the last change.`,
    "",
  ];
  if (skipped.length) {
    out.push("## Left alone", "", "These notes changed after the review was made, so they weren't touched:", "", ...skipped.map((p) => `- [[${p.replace(/\.md$/, "")}]]`), "");
  }
  out.push("## Changes", "");
  for (const c of changes) {
    out.push(`### ${c.path.replace(/\.md$/, "")}`, "", ...c.summary.map((s) => `- ${s}`), "");
    if (c.lines?.length) {
      const pairs = c.lines.flatMap((l) => (l.before ? [`before: ${l.before.trim()}`, `after:  ${l.after.trim()}`, ""] : [`added:  ${l.after.trim()}`]));
      out.push(...fence(pairs), "");
    }
  }
  if (moves.length) out.push("## Moved", "", ...moves.map((m) => `- ${m.from} → [[${m.to.replace(/\.md$/, "")}]]`), "");
  return out.join("\n");
}

export interface FoundMigration {
  folder: string;
  record: MigrationRecord;
}

/** Earlier migrations (newest first), from their migration.json files. */
export async function findMigrations(app: App, archiveFolder: string): Promise<FoundMigration[]> {
  // Backups made before an archive folder was set (or after it changed) are still found.
  const roots = [...new Set([migrationRoot(archiveFolder), ...praxisFolders().map((f) => `${f}/backups`), OLD_BACKUPS, "Archive"])];
  const out: FoundMigration[] = [];
  for (const child of roots.flatMap((r) => {
    const root = app.vault.getAbstractFileByPath(r);
    return root instanceof TFolder ? root.children : [];
  })) {
    if (!(child instanceof TFolder) || !child.name.startsWith("Praxis migration")) continue;
    const json = `${child.path}/migration.json`;
    if (!(await app.vault.adapter.exists(json))) continue;
    const record = readRecord(await app.vault.adapter.read(json));
    if (record) out.push({ folder: child.path, record }); // a damaged one is left out
  }
  return out.sort((a, b) => b.record.date.localeCompare(a.record.date));
}

/** Notes changed (or moved away) since a migration, which an undo would have to leave alone. */
export async function editedSince(app: App, found: FoundMigration): Promise<string[]> {
  const out: string[] = [];
  const movedTo = new Map(found.record.moves.map((m) => [m.from, m.to]));
  for (const w of found.record.writes) {
    const f = app.vault.getAbstractFileByPath(movedTo.get(w.path) ?? w.path);
    if (!(f instanceof TFile) || (await app.vault.read(f)) !== w.after) out.push(w.path);
  }
  for (const m of found.record.moves) if (!(app.vault.getAbstractFileByPath(m.to) instanceof TFile)) out.push(m.to);
  return [...new Set(out)];
}

/** Puts notes back as they were before a migration, except any edited since (listed). */
export async function undoMigration(app: App, found: FoundMigration): Promise<{ restored: number; skipped: string[] }> {
  const { record, folder } = found;
  const skipped: string[] = [];
  let restored = 0;
  // Moves back first, so restored text lands at the original paths.
  for (const m of [...record.moves].reverse()) {
    const f = app.vault.getAbstractFileByPath(m.to);
    if (f instanceof TFile && !app.vault.getAbstractFileByPath(m.from)) {
      const dir = m.from.includes("/") ? m.from.slice(0, m.from.lastIndexOf("/")) : "";
      if (dir) await ensureFolder(app, dir);
      await app.fileManager.renameFile(f, m.from);
    } else skipped.push(m.to);
  }
  for (const w of [...record.writes].reverse()) {
    const f = app.vault.getAbstractFileByPath(w.path);
    if (!(f instanceof TFile)) {
      skipped.push(w.path);
      continue;
    }
    const now = await app.vault.read(f);
    if (now === w.after) {
      await app.vault.modify(f, w.before);
      restored++;
    } else if (now !== w.before) skipped.push(w.path);
  }
  record.undone = new Date().toISOString();
  await app.vault.adapter.write(`${folder}/migration.json`, JSON.stringify(record, null, 1));
  const log = app.vault.getAbstractFileByPath(`${folder}/Migration log.md`);
  if (log instanceof TFile) {
    await app.vault.append(
      log,
      `\n## Undone\n\nUndone on ${new Date().toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" })}: ${restored} note${restored === 1 ? "" : "s"} restored.${skipped.length ? ` Left alone because they changed since: ${skipped.join(", ")}.` : ""}\n`,
    );
  }
  return { restored, skipped };
}
