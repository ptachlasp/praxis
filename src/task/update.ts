import {
  formatCompletion,
  formatDeadline,
  formatDuration,
  formatGap,
  formatPriority,
  formatProject,
  formatSchedule,
  formatSkip,
  formatTag,
  formatUntil,
} from "./format";
import { parseTaskLine } from "./parse";
import { formatReminders } from "./remind";
import { STATUS_CHAR, TaskPatch, Token, TOKEN_ORDER, TokenKind } from "./types";

interface Edit {
  from: number;
  to: number;
  text: string;
  /** Canonical order of the inserted token, to keep same-position inserts in order. */
  order: number;
}

/**
 * Applies a patch to a task line, changing only what the patch changes.
 * Every other character of the line, including spacing, unknown text and
 * the order of existing tokens, is kept exactly as it was.
 */
export function updateTaskLine(line: string, patch: TaskPatch): string {
  const task = parseTaskLine(line);
  if (!task) throw new Error("Not a task line");
  const bodyStart = task.titleFrom;
  const edits: Edit[] = [];
  const removed = new Set<Token>();

  if (patch.status && patch.status !== task.status) {
    edits.push({ from: task.statusIndex, to: task.statusIndex + 1, text: STATUS_CHAR[patch.status], order: -1 });
  }
  if (patch.title !== undefined && patch.title.trim() !== task.title) {
    edits.push({ from: task.titleFrom, to: task.titleTo, text: patch.title.trim(), order: -1 });
  }

  const tokensOf = (kind: TokenKind) => task.tokens.filter((t) => t.kind === kind);

  const removeToken = (token: Token) => {
    removed.add(token);
    let from = token.from;
    while (from > bodyStart && /\s/.test(line[from - 1])) from--;
    let to = token.to;
    if (from === token.from) {
      // Nothing before it on the body (empty title): eat the following space instead.
      while (to < line.length && /\s/.test(line[to])) to++;
    }
    edits.push({ from, to, text: "", order: -1 });
  };

  const insertToken = (kind: TokenKind, text: string) => {
    const order = TOKEN_ORDER[kind];
    let anchor = task.titleTo;
    for (const t of task.tokens) {
      if (!removed.has(t) && TOKEN_ORDER[t.kind] < order && t.to > anchor) anchor = t.to;
    }
    let insert: string;
    if (anchor > bodyStart) {
      insert = ` ${text}`;
    } else {
      const following = line.slice(anchor).trim().length > 0;
      insert = following ? `${text} ` : text;
    }
    edits.push({ from: anchor, to: anchor, text: insert, order });
  };

  /** Sets, replaces or removes a single-occurrence token. */
  const setSingle = (kind: TokenKind, current: string | undefined, next: string | null | undefined) => {
    if (next === undefined) return;
    const existing = tokensOf(kind)[0];
    if (next === null) {
      if (existing) removeToken(existing);
      return;
    }
    if (current === next) return;
    if (existing) {
      edits.push({ from: existing.from, to: existing.to, text: next, order: TOKEN_ORDER[kind] });
    } else {
      insertToken(kind, next);
    }
  };

  // Scheduled: inherit the existing link style unless told otherwise.
  if (patch.scheduled !== undefined) {
    const next = patch.scheduled === null
      ? null
      : formatSchedule({ ...patch.scheduled, linked: patch.scheduled.linked ?? task.scheduled?.linked });
    setSingle("scheduled", task.scheduled && formatSchedule(task.scheduled), next);
    // An end time or span makes an old ITM duration redundant.
    if (patch.durationMinutes === undefined && patch.scheduled && (patch.scheduled.end || patch.scheduled.endDate)) {
      const duration = tokensOf("duration")[0];
      if (duration) removeToken(duration);
    }
  }
  if (patch.durationMinutes !== undefined) {
    setSingle(
      "duration",
      task.durationMinutes !== undefined ? formatDuration(task.durationMinutes) : undefined,
      patch.durationMinutes === null ? null : formatDuration(patch.durationMinutes),
    );
  }
  if (patch.after !== undefined) {
    setSingle("after", task.after && formatGap(task.after), patch.after === null ? null : formatGap(patch.after));
  }
  if (patch.deadline !== undefined) {
    const next = patch.deadline === null
      ? null
      : formatDeadline({ ...patch.deadline, linked: patch.deadline.linked ?? task.deadline?.linked });
    setSingle("deadline", task.deadline && formatDeadline(task.deadline), next);
  }
  if (patch.priority !== undefined) {
    setSingle(
      "priority",
      task.priority ? formatPriority(task.priority) : undefined,
      patch.priority === null ? null : formatPriority(patch.priority),
    );
  }
  if (patch.completion !== undefined) {
    const next = patch.completion === null
      ? null
      : formatCompletion({
          ...patch.completion,
          linked: patch.completion.linked ?? task.completion?.linked,
        });
    setSingle("completion", task.completion && formatCompletion(task.completion), next);
  }
  if (patch.note !== undefined) {
    const existing = tokensOf("note")[0];
    const label = existing ? /^note:/i.exec(existing.text)![0] : "note:";
    const next = patch.note === null || !patch.note.trim() ? null : `${label} ${patch.note.replace(/\s*\n\s*/g, " ").trim()}`;
    setSingle("note", existing?.text, next);
  }
  if (patch.blockId !== undefined) {
    setSingle("blockId", task.blockId && `^${task.blockId}`, patch.blockId === null ? null : `^${patch.blockId}`);
  }

  // Repeat can span several tokens ("every monday every friday"): replace them as a group.
  if (patch.repeat !== undefined) {
    const current = task.repeat ?? null;
    const next = patch.repeat === null ? null : patch.repeat.trim().toLowerCase().replace(/\s+/g, " ");
    if (current !== next) {
      const existing = tokensOf("repeat");
      existing.forEach(removeToken);
      if (next) insertToken("repeat", next);
    }
  }

  // until and skip belong to the repeat: removing the repeat removes them too.
  const dropRepeat = patch.repeat === null;
  const until = patch.until !== undefined ? patch.until : dropRepeat ? null : undefined;
  if (until !== undefined) setSingle("until", task.until && formatUntil(task.until), until === null ? null : formatUntil(until));
  const skip = patch.skip !== undefined ? patch.skip : dropRepeat ? null : undefined;
  if (skip !== undefined) {
    setSingle("skip", task.skip?.length ? formatSkip(task.skip) : undefined, skip === null || !skip.length ? null : formatSkip(skip));
  }

  if (patch.reminders !== undefined) {
    const next = patch.reminders === null || !patch.reminders.length ? null : formatReminders(patch.reminders);
    setSingle("remind", task.reminders?.length ? formatReminders(task.reminders) : undefined, next);
  }

  // Projects and tags are lists: rewrite the trailing group only when it changes.
  if (patch.projects !== undefined) {
    const current = task.projects.filter((p) => p.trailing).map((p) => p.name);
    const inline = new Set(task.projects.filter((p) => !p.trailing).map((p) => p.name));
    const next = unique(patch.projects).filter((p) => !inline.has(p));
    if (!sameList(current, next)) {
      tokensOf("project").forEach(removeToken);
      if (next.length) insertToken("project", next.map(formatProject).join(" "));
    }
  }
  if (patch.tags !== undefined) {
    const next = unique(patch.tags.map((t) => t.replace(/^#/, "")));
    if (!sameList(task.tags, next)) {
      tokensOf("tag").forEach(removeToken);
      if (next.length) insertToken("tag", next.map(formatTag).join(" "));
    }
  }

  return applyEdits(line, edits);
}

function applyEdits(line: string, edits: Edit[]): string {
  const sorted = [...edits].sort((a, b) => {
    if (a.from !== b.from) return b.from - a.from;
    const aInsert = a.from === a.to;
    const bInsert = b.from === b.to;
    if (aInsert !== bInsert) return aInsert ? 1 : -1; // removals/replacements first
    return b.order - a.order;
  });
  let out = line;
  for (const e of sorted) out = out.slice(0, e.from) + e.text + out.slice(e.to);
  return out;
}

function unique(list: string[]): string[] {
  return [...new Set(list.map((s) => s.trim()).filter(Boolean))];
}

function sameList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
