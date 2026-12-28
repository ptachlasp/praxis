import { formatReminders } from "../task/remind";
import { parseTaskLine } from "../task/parse";
import type { LineConversion } from "./tasks";

/**
 * Writing Praxis task lines back in the Tasks plugin's emoji format (0.8), for anyone going back.
 * Pure functions, so every conversion can be shown before it's made.
 *
 * - A single date becomes ⏳ (scheduled). A span becomes 🛫 start and 📅 its last day.
 * - A {deadline} becomes 📅 and wins over a span's end, which is then kept as text.
 * - Repeats become 🔁; p1/p2/p3 become ⏫ 🔼 🔽; ✓date becomes ✅ (❌ on a cancelled task).
 * - Times, lengths, `until`, `skip`, `remind` and notes have no Tasks equivalent: kept as text in the title.
 * - Query blocks (0.8.11): ```praxis becomes ```tasks; lines only Praxis understands become comments.
 *   +Short markers stay where they are, as text.
 */

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const COUNT: Record<string, number> = { other: 2, second: 2, third: 3, fourth: 4 };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** A Praxis repeat ("every other week", "every monday every friday") as Tasks writes it. */
export function tasksRecurrence(repeat: string): string | undefined {
  const clauses = repeat.trim().toLowerCase().split(/\s+(?=every\s)/).map((c) => {
    const m = /^every\s+(?:(other|second|third|fourth|\d+)(?:st|nd|rd|th)?\s+)?([a-z]+?)s?$/.exec(c.trim());
    if (!m) return undefined;
    const n = m[1] ? COUNT[m[1]] ?? Number(m[1]) : 1;
    return { n, unit: m[2] };
  });
  if (!clauses.length || clauses.some((c) => !c || !c.n)) return undefined;
  const cs = clauses as { n: number; unit: string }[];
  const every = (n: number, unit: string) => (n === 1 ? `every ${unit}` : `every ${n} ${unit}s`);
  if (cs.every((c) => DAYS.includes(c.unit))) {
    // Several days share one rule only when they repeat at the same pace.
    if (cs.some((c) => c.n !== cs[0].n)) return undefined;
    return `${every(cs[0].n, "week")} on ${cs.map((c) => cap(c.unit)).join(", ")}`;
  }
  if (cs.length !== 1 || DAYS.includes(cs[0].unit)) return undefined;
  return every(cs[0].n, cs[0].unit);
}

const PRIORITY: Record<number, string> = { 1: "⏫", 2: "🔼", 3: "🔽" };

/** Converts one Praxis task line. Lines that aren't tasks, or have nothing to convert, come back unchanged. */
export function toTasksLine(line: string): LineConversion {
  const t = parseTaskLine(line);
  const same = { before: line, after: line, notes: [] };
  if (!t) return same;
  if (!t.scheduled && !t.deadline && !t.repeat && !t.priority && !t.durationMinutes && !(t.completion && t.completion.style === "check")) return same;

  const notes: string[] = [];
  const text: string[] = []; // kept as text, after the title
  const meta: string[] = [];

  for (const p of t.projects.filter((p) => p.trailing)) text.push(`+${p.name}`);

  let start: string | undefined;
  let scheduled: string | undefined;
  let due: string | undefined;
  const s = t.scheduled;
  if (s?.endDate) {
    start = s.date;
    if (t.deadline) {
      text.push(`(until ${s.endDate})`);
      notes.push("the span's last day kept as text (the deadline is the due date)");
    } else due = s.endDate;
  } else if (s) scheduled = s.date;
  if (s?.start) {
    text.push(s.end ? `${s.start}-${s.end}` : s.start);
    notes.push("the time kept as text");
  }
  if (t.durationMinutes && !s?.end) {
    const h = Math.floor(t.durationMinutes / 60);
    const m = t.durationMinutes % 60;
    text.push(`${h ? `${h}h` : ""}${m ? `${m}m` : ""}`);
    notes.push("the length kept as text");
  }
  if (t.deadline) {
    due = t.deadline.date;
    if (t.deadline.time) {
      text.push(`(due ${t.deadline.time})`);
      notes.push("the deadline's time kept as text");
    }
  }

  if (t.repeat) {
    const rule = tasksRecurrence(t.repeat);
    if (rule) meta.push(`🔁 ${rule}`);
    else {
      text.push(t.repeat);
      notes.push(`repeat "${t.repeat}" kept as text: Tasks can't express it`);
    }
    if (t.until) {
      text.push(`until ${t.until}`);
      notes.push("the repeat's end (until) kept as text");
    }
    if (t.skip?.length) {
      text.push(`skip ${t.skip.join(", ")}`);
      notes.push("skipped dates kept as text");
    }
  }
  if (t.reminders?.length) {
    text.push(formatReminders(t.reminders));
    notes.push("reminders kept as text");
  }
  if (t.priority) meta.push(PRIORITY[t.priority]);
  if (start) meta.push(`🛫 ${start}`);
  if (scheduled) meta.push(`⏳ ${scheduled}`);
  if (due) meta.push(`📅 ${due}`);
  if (t.completion) meta.push(`${t.status === "cancelled" ? "❌" : "✅"} ${t.completion.date}`);

  if (t.note) text.push(`note: ${t.note}`);
  const tags = t.tags.map((x) => `#${x}`);
  const parts = [t.title.trim(), ...text, ...tags, ...meta, ...(t.blockId ? [`^${t.blockId}`] : [])].filter(Boolean);
  const after = `${t.quote}${t.indent}${t.bullet} [${t.statusChar}] ${parts.join(" ")}`;
  return { before: line, after, notes };
}

/**
 * Query lines only Praxis understands (0.8.11): projects, sequences, reminders, and its own
 * hide/show fields. Back to Tasks keeps them as comments (`# …`), which Tasks skips.
 */
const PRAXIS_ONLY = [
  /\bprojects?\b/i,
  /^is (not )?(held up|waiting|step|sequence)$/i,
  /^(has|no) reminders?$/i,
  /^(is )?(not )?overdue$/i,
  /^(hide|show) (waiting|steps|copy button|reminder|project|task count)$/i,
];

/** One query line as Tasks would take it, or a comment when only Praxis understands it. */
export function toTasksQueryLine(line: string): { after: string; note?: string } {
  const t = line.trim();
  if (!t || t.startsWith("#")) return { after: line };
  // "happening" is Praxis's spelling of "happens" (0.8.7).
  const fixed = line.replace(/\bhappening\b/gi, "happens");
  if (PRAXIS_ONLY.some((rx) => rx.test(t))) return { after: `# Praxis only: ${t}`, note: `"${t}" kept as a comment (Praxis only)` };
  return fixed === line ? { after: line } : { after: fixed, note: "happening → happens" };
}

/** Converts a whole note; code blocks are left alone, but ```praxis query blocks become ```tasks (0.8.11). */
export function toTasksNote(text: string): { text: string; changes: (LineConversion & { line: number })[] } {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const changes: (LineConversion & { line: number })[] = [];
  let fence: string | null = null;
  let query = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const f = /^\s*(`{3,}|~{3,})/.exec(l);
    if (f) {
      if (!fence) {
        fence = f[1];
        query = /^\s*(`{3,}|~{3,})\s*praxis\s*$/i.test(l);
        if (query) {
          const after = l.replace(/praxis\s*$/i, "tasks");
          lines[i] = after;
          changes.push({ before: l, after, notes: ["query block back to Tasks"], line: i });
        }
      } else if (l.trim().startsWith(fence)) {
        fence = null;
        query = false;
      }
      continue;
    }
    if (fence) {
      if (query) {
        const q = toTasksQueryLine(l);
        if (q.after !== l) {
          lines[i] = q.after;
          changes.push({ before: l, after: q.after, notes: q.note ? [q.note] : [], line: i });
        }
      }
      continue;
    }
    const c = toTasksLine(l);
    if (c.after !== c.before) {
      lines[i] = c.after;
      changes.push({ ...c, line: i });
    }
  }
  return { text: lines.join(eol), changes };
}
