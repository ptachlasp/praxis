import { App, Modal, TFile } from "obsidian";
import { leafForNote } from "./render";
import { Issue, ISSUE_LABEL, IssueKind, Report } from "../check/analyse";
import { formatDuration, showTime } from "../task/datetime";
import { displayName } from "../model/build";
import { Model } from "../model/types";
import { ParsedTask, STATUS_LABEL } from "../task/types";

/** Shows how Praxis reads one task line. Read-only. */
export class InspectModal extends Modal {
  constructor(
    app: App,
    private task: ParsedTask,
    private model?: Model,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, task } = this;
    this.setTitle("How Praxis reads this task");
    contentEl.addClass("praxis-modal");
    contentEl.createEl("pre", { cls: "praxis-raw", text: task.line });

    const rows: [string, string][] = [
      ["Title", task.title || "(empty)"],
      ["Status", STATUS_LABEL[task.status]],
      ["Projects", task.projects.map((p) => this.describeProject(p.name, p.trailing)).join("; ")],
      ["Scheduled", task.scheduled ? describeSchedule(task) : ""],
      ["Duration", task.durationMinutes ? formatDuration(task.durationMinutes) : ""],
      ["Deadline", task.deadline ? `${task.deadline.date}${task.deadline.time ? ` ${showTime(task.deadline.time)}` : ""}` : ""],
      ["Repeats", task.repeat ?? ""],
      ["Priority", task.priority ? `p${task.priority}` : ""],
      ["Tags", task.allTags.map((t) => `#${t}`).join(" ")],
      ["Completed", task.completion?.date ?? ""],
      ["Move to", task.destination ?? ""],
      ["Block id", task.blockId ?? ""],
    ];
    const table = contentEl.createEl("table", { cls: "praxis-table" });
    for (const [label, value] of rows) {
      if (!value) continue;
      const tr = table.createEl("tr");
      tr.createEl("th", { text: label });
      tr.createEl("td", { text: value });
    }
    contentEl.createEl("p", { cls: "praxis-note", text: "Nothing has been changed." });
  }

  private describeProject(name: string, trailing: boolean): string {
    const where = trailing ? "" : ", mid-title";
    if (!this.model) return `+${name}${where}`;
    const matches = this.model.byShort.get(name.toLowerCase()) ?? [];
    if (!matches.length) return `+${name} (no project uses this short name${where})`;
    const dup = matches.length > 1 ? `; ${matches.length} projects share this short name` : "";
    return `+${name} → ${displayName(matches[0])}${where}${dup}`;
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

function describeSchedule(task: ParsedTask): string {
  const s = task.scheduled!;
  if (s.endDate) return `${s.date} to ${s.endDate}`;
  const time = s.start ? ` ${showTime(s.start)}${s.end ? `–${showTime(s.end)}` : ""}` : "";
  return s.date + time;
}

/** Shows the vault compatibility report. Read-only. */
export class ReportModal extends Modal {
  constructor(app: App, private report: Report, private excludedFiles: number, private templates = 0, private leftOut = 0) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, report } = this;
    this.setTitle("How Praxis reads your tasks");
    contentEl.addClass("praxis-modal");
    contentEl.createEl("p", {
      text: `Read ${report.tasks} task${report.tasks === 1 ? "" : "s"} in ${report.files} note${report.files === 1 ? "" : "s"}. Nothing was changed.` +
        (this.excludedFiles
          ? ` ${this.excludedFiles} ${this.excludedFiles === 1 ? "note was" : "notes were"} skipped because of the excluded tag.`
          : "") +
        (this.templates ? ` ${this.templates} ${this.templates === 1 ? "template was" : "templates were"} skipped.` : "") +
        (this.leftOut ? ` ${this.leftOut} ${this.leftOut === 1 ? "note" : "notes"} in folders you've left out ${this.leftOut === 1 ? "was" : "were"} skipped.` : ""),
    });

    const counts: [string, number][] = [
      ["Open", report.open],
      ["Done or cancelled", report.closed],
      ["Scheduled", report.scheduled],
      ["With a start time", report.timed],
      ["With a time range", report.ranges],
      ["Multi-day spans", report.spans],
      ["With a duration", report.durations],
      ["With a deadline", report.deadlines],
      ["Recurring", report.recurring],
      ["With +project markers", report.withProjects],
    ];
    const table = contentEl.createEl("table", { cls: "praxis-table" });
    for (const [label, n] of counts) {
      const tr = table.createEl("tr");
      tr.createEl("th", { text: label });
      tr.createEl("td", { text: String(n) });
    }

    if (!report.issues.length) {
      contentEl.createEl("p", { text: "No lines need checking: every task's details were recognised." });
      return;
    }

    contentEl.createEl("h4", { text: `Lines worth a look (${report.issues.length})` });
    contentEl.createEl("p", {
      cls: "praxis-note",
      text: "Not errors: text that looks like task details but stayed in the title. Click to open.",
    });
    const groups = new Map<IssueKind, Issue[]>();
    for (const issue of report.issues) {
      const list = groups.get(issue.kind) ?? [];
      list.push(issue);
      groups.set(issue.kind, list);
    }
    for (const [kind, issues] of groups) {
      const details = contentEl.createEl("details", { cls: "praxis-issues" });
      details.createEl("summary", { text: `${ISSUE_LABEL[kind]} (${issues.length})` });
      const list = details.createEl("ul");
      for (const issue of issues.slice(0, 200)) {
        const li = list.createEl("li");
        const link = li.createEl("a", { text: `${issue.source.path}:${issue.source.line + 1}`, href: "#" });
        link.addEventListener("click", (e) => {
          e.preventDefault();
          void this.openAt(issue.source.path, issue.source.line);
        });
        li.createEl("code", { text: issue.source.text.trim() });
      }
      if (issues.length > 200) list.createEl("li", { text: `…and ${issues.length - 200} more` });
    }
  }

  private async openAt(path: string, line: number): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    await leafForNote(this.app, file.path, false).openFile(file, { eState: { line } });
    this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
