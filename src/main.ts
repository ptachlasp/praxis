import { clearInk, refreshInk } from "./ui/ink";
import { setRemindDefaultTime } from "./nl/remindWords";
import { insertDuplicate } from "./task/duplicate";
import { EditorView } from "@codemirror/view";
import { getAllTags, Menu, Notice, Platform, Plugin, setIcon, TFile, WorkspaceLeaf } from "obsidian";
import { NameModal } from "./ui/filterBar";
import { QuerySuggest } from "./editor/querySuggest";
import { ProjectLook, StampPickerModal } from "./ui/stampPicker";
import { SearchModal } from "./ui/searchModal";
import { ChangeShortModal, ShortChangedModal } from "./ui/shortModals";
import { CleanupModal } from "./ui/cleanupModal";
import { planCleanup } from "./task/cleanup";
import { keepBothShorts, planShortRename, replaceShort, ShortTracker } from "./model/shortRename";
import { applyMigration, findMigrations, readVault, undoMigration } from "./migrate/run";
import { stampProperty } from "./model/stamps";
import { IconPickerModal, setIconImages } from "./ui/iconPicker";
import { describeIcon, isImagePath, readIcon } from "./model/projectIcon";
import { chipsExtension, refreshChips } from "./editor/chips";
import { hintExtension } from "./editor/hint";
import { guideExtension } from "./editor/guide";
import { ProjectSuggest } from "./editor/projectSuggest";
import { addLineToNote, dailyNotePath, dayOf, getOrCreateDailyNote, templaterFolder } from "./obsidian/dailyNotes";
import { isClosed } from "./task/types";
import { updateTaskLine } from "./task/update";
import { QuickAddModal } from "./ui/quickAdd";
import { WelcomeModal } from "./ui/welcomeModal";
import { SyntaxModal } from "./ui/syntaxModal";
import { BAR_STEPS, isNewcomer } from "./model/welcome";
import { NEWS } from "./model/news";
import { MigrateModal } from "./ui/migrateModal";
import { addNewTabAction } from "./ui/newTab";
import { TaskEdit, TaskEditorModal } from "./ui/taskEditor";
import { analyse, SourceLine } from "./check/analyse";
import { IndexedTask } from "./model/types";
import { replaceTaskLine } from "./obsidian/edit";
import { changedRegion, readNoteBlock, rewriteTask } from "./task/note";
import { PraxisIndex } from "./obsidian/index";
import { DEFAULT_SETTINGS, listed, NEW_INSTALL_SETTINGS, PraxisSettings, PraxisSettingTab } from "./settings";
import { addDays, setLocale, systemLocale, todayISO } from "./task/datetime";
import { postponeDayPatch, postponePatch } from "./task/postpone";
import { parseWhen } from "./nl/when";
import { parseTaskLine } from "./task/parse";
import { parentPatchFor } from "./model/sequence";
import { applyStepEdits, StepEdit } from "./task/steps";
import { completeOccurrence, deleteOccurrence, editOccurrence, lineAtOccurrence, primaryDate, RepeatScope, toggleTaskLine } from "./task/recurrence";
import { askRepeatScope } from "./ui/repeatScope";
import { FilterStore } from "./ui/filterBar";
import { ListsView, VIEW_LISTS } from "./ui/listsView";
import { InspectModal, ReportModal } from "./ui/modals";
import { ProjectsView, VIEW_PROJECTS } from "./ui/projectsView";
import { CalendarView, VIEW_CALENDAR } from "./ui/calendarView";
import { TimelineView, VIEW_TIMELINE } from "./ui/timelineView";
import { Project } from "./model/types";
import { addShort, projectFileName, projectNoteContent, unknownShorts } from "./model/projectNote";
import { compareByOrder, renameInOrder, reorder } from "./model/projectOrder";
import { groupKey, groupsInOrder, renameGroupInOrder } from "./model/projectGroups";
import { SAMPLE_FOLDER, samplePages } from "./model/samplePages";
import { addProjectTag, defaultProjectTemplate, fillProjectTemplate, isInFolder, projectTemplatePath, skippedTemplateFolders } from "./model/projectTemplate";
import { NewProjectModal, UnknownShortModal } from "./ui/projectModals";
import { editedLineWatcher } from "./editor/unknownShorts";
import { convertOnLeaveExtension } from "./editor/convertOnLeave";
import { displayName } from "./model/build";
import { normalizePath } from "obsidian";
import { Schedule, TaskPatch } from "./task/types";
import { QueryBlock } from "./ui/queryBlock";
import { leafForNote, openAt, projectColour, RenderHost } from "./ui/render";
import { Toast } from "./ui/toast";
import type { Copied } from "./export/copyText";
import { ReminderService, STORE as REMINDER_STORE } from "./obsidian/reminders";
import { PhoneInbox } from "./obsidian/phoneInbox";
import { Calendars } from "./obsidian/calendars";
import { confirmModal } from "./ui/confirm";
import { readFeeds } from "./model/calendarFeed";
import { DEFAULT_FOLDER, isGeneratedPhoneNote, OLD_PHONE_NOTE, phoneWidgets, praxisFolder, setPraxisFolder } from "./task/phoneFiles";
import { cleanFolder, folderProblem, movedPath, notePath } from "./model/folders";
import { ensureFolder, folderFromOtherDevice, movePraxisItems, praxisItems } from "./obsidian/praxisFolder";
import { showTaskMenu } from "./ui/taskMenu";
import { StatusModal } from "./ui/statusModal";
import { firstIcon, navbarCommands, showBelow, type MainView } from "./ui/viewBar";
import { projectOfLine, readTasksGoTo, taskTargets, type TasksGoTo, type TaskTarget } from "./model/taskTarget";
import type { CalendarMode } from "./calendar/layout";
import { deleteLines, diffLines, LineChange, plainTitle, revertText, subtreeLength, UndoStack } from "./undo/lines";
import { humanDate } from "./task/datetime";

interface Tick {
  change: LineChange;
  time: number;
  title: string;
  /** What the message says once it's undone, e.g. "is open again". */
  undone: string;
  /** A sequence's parent ticked or reopened with its step (0.8.11), undone with it. */
  also?: LineChange;
}

/** Whether the keyboard is in something you type into, where Ctrl+Z belongs to that field. */
function isTyping(el: Element | null): boolean {
  if (!el?.instanceOf(HTMLElement)) return false;
  if (el.isContentEditable || el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  if (el.tagName === "INPUT") return !["checkbox", "radio", "button", "submit", "reset"].includes((el as HTMLInputElement).type);
  return false;
}

/** On this device, "1" once the bottom bar tip has been given (0.9.5). */
const BAR_TIP = "praxis-bar-tip";
/** Icons in the menu under Quick Task's "Goes into" (0.9.5). */
const TARGET_ICONS: Record<TasksGoTo, string> = { project: "folder-kanban", daily: "calendar-days", note: "file-text" };

export default class PraxisPlugin extends Plugin {
  settings: PraxisSettings = DEFAULT_SETTINGS;
  index!: PraxisIndex;
  reminders!: ReminderService;
  phoneInbox!: PhoneInbox;
  /** Outside calendars (0.9.5). */
  calendars!: Calendars;
  private day = todayISO();
  private chipViews = new Set<EditorView>();
  /** Short names already asked about this session. */
  private askedShorts = new Set<string>();
  private toast = new Toast();
  private ticks = new UndoStack<Tick>();
  /** Praxis is on for the first time here (0.9.4). */
  private newcomer = false;

  async onload(): Promise<void> {
    await this.loadSettings();
    this.applyLocale();
    setRemindDefaultTime(this.settings.remindTime);

    this.index = new PraxisIndex(this.app, () => this.settings);
    // The project template isn't a project, and its tasks aren't real tasks. Nor are other templates'.
    this.index.ignore = (path) => path === this.projectTemplatePath() || this.isTemplate(path) || this.isLeftOut(path) || PhoneInbox.holds(path) || (this.settings.phoneReminders && path === this.reminders?.phonePath());
    this.index.watch((ref) => this.registerEvent(ref));
    // 0.8.19: project icons can be images in the vault.
    setIconImages((target, source) => {
      const file = this.app.metadataCache.getFirstLinkpathDest(target, source) ?? this.app.vault.getAbstractFileByPath(target);
      return file instanceof TFile && isImagePath(file.path) ? this.app.vault.getResourcePath(file) : null;
    });
    this.register(() => setIconImages(() => null));
    // 0.8.16: project names readable on their tints, worked out again when the theme changes.
    this.app.workspace.onLayoutReady(() => refreshInk(this.app));
    this.registerEvent(this.app.workspace.on("css-change", () => refreshInk(this.app)));
    this.register(() => clearInk(this.app));
    // Reminders (0.8.4): looked for every 30 seconds while Obsidian is open, and on each change.
    this.reminders = new ReminderService(this);
    this.register(() => this.reminders.stop());
    this.registerEvent(this.index.on("changed", () => this.reminders.tick()));
    // The phone app's inbox (0.8.6): brought in once the index is ready, and whenever files arrive.
    this.phoneInbox = new PhoneInbox(this);
    this.register(() => this.phoneInbox.stop());
    // Outside calendars (0.9.5): nothing goes online until someone adds one.
    this.calendars = new Calendars(this);
    this.register(() => this.calendars.stop());
    // Obsidian reads the settings straight away for its search, so what they mention comes first.
    this.addSettingTab(new PraxisSettingTab(this.app, this));
    const inboxFile = (f: { path: string }) => {
      if (PhoneInbox.holds(f.path)) this.phoneInbox.soon();
      // A home-screen list added, changed or removed in the app: run its query.
      if (f.path.startsWith(`${phoneWidgets()}/`)) this.reminders.phoneSoon();
    };
    this.app.workspace.onLayoutReady(() => {
      void this.index.initialise().then(async () => {
        await this.adoptFolder();
        this.phoneInbox.soon();
        void this.movePhoneFiles();
      });
      this.reminders.start();
      void this.calendars.start();
      // Looked at every 5 minutes, and on coming back to Obsidian: a sleeping device misses its turn.
      this.registerInterval(window.setInterval(() => void this.calendars.refresh(false), 5 * 60_000));
      const page = this.app.workspace.containerEl.ownerDocument;
      this.registerDomEvent(page, "visibilitychange", () => {
        if (page.visibilityState === "visible") void this.calendars.refresh(false);
      });
      this.registerEvent(this.app.vault.on("create", inboxFile));
      this.registerEvent(this.app.vault.on("modify", inboxFile));
      this.registerEvent(this.app.vault.on("delete", inboxFile));
      // An icon's image arrived (synced), changed or went: draw it again. The index follows renames itself.
      const imageFile = (f: { path: string }) => {
        if (!this.index.ready || !isImagePath(f.path)) return;
        const name = f.path.slice(f.path.lastIndexOf("/") + 1).toLowerCase();
        const used = [...this.index.model.projects.values()].some((p) => {
          const icon = p.icon ? readIcon(p.icon) : null;
          return icon?.kind === "image" && icon.target.toLowerCase().endsWith(name);
        });
        if (used) this.index.scheduleRebuild();
      };
      this.registerEvent(this.app.vault.on("create", imageFile));
      this.registerEvent(this.app.vault.on("modify", imageFile));
      this.registerEvent(this.app.vault.on("delete", imageFile));
    });
    this.addCommand({
      id: "test-reminder",
      name: "Send a test reminder",
      icon: "bell",
      callback: () => this.reminders.test(),
    });
    // Re-read once Obsidian has finished its own first indexing pass.
    const once = this.app.metadataCache.on("resolved", () => {
      this.app.metadataCache.offref(once);
      void this.index.initialise();
    });
    this.registerEvent(once);
    // Lists depend on today's date: refresh when the day changes.
    this.registerInterval(
      window.setInterval(() => {
        const now = todayISO();
        if (now !== this.day) {
          this.day = now;
          this.index.trigger("changed");
        }
      }, 60_000),
    );

    // Editor: Tab hint for dates, + for projects, chips in Live Preview.
    this.registerEditorExtension([
      // 0.8: the fill-in strip for repeats and spans. Before the hint, so its Tab comes first.
      guideExtension({ today: () => todayISO(), linkDates: () => this.settings.linkDates, enabled: () => this.settings.typingHint, remindTime: () => this.settings.remindTime }),
      hintExtension({ today: () => todayISO(), linkDates: () => this.settings.linkDates, enabled: () => this.settings.typingHint }),
      chipsExtension({
        model: () => this.index.model,
        today: () => todayISO(),
        colourOf: (path) => projectColour(this.index.model.projects.get(path)),
        views: this.chipViews,
      }),
      editedLineWatcher((text) => this.checkUnknownShorts(text)),
      convertOnLeaveExtension({
        enabled: () => this.settings.convertOnLeave,
        today: () => todayISO(),
        linkDates: () => this.settings.linkDates,
        converted: (s, undo) => this.toast.show({ text: `Date written as ${s.label}` }, { label: "Undo", run: undo }),
      }),
    ]);
    this.registerEditorSuggest(new ProjectSuggest(this.app, () => this.index.model));
    this.registerEditorSuggest(new QuerySuggest(this.app, () => this.index.model));
    // Your project order follows notes when they're renamed or moved.
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        this.shortTracker.renamed(oldPath, file.path);
        this.followRename(oldPath, file.path);
        if (!this.settings.projectOrder.includes(oldPath)) return;
        this.settings.projectOrder = renameInOrder(this.settings.projectOrder, oldPath, file.path);
        void this.saveSettings();
      }),
    );
    this.registerEvent(
      this.index.on("changed", () => {
        for (const view of this.chipViews) view.dispatch({ effects: refreshChips.of(null) });
        this.watchShorts();
      }),
    );
    this.register(() => {
      if (this.shortTimer !== null) window.clearTimeout(this.shortTimer);
    });

    this.registerView(VIEW_PROJECTS, (leaf) => new ProjectsView(leaf, this));
    // Ctrl/Cmd + hover over project names shows Obsidian's note preview.
    this.registerHoverLinkSource(VIEW_PROJECTS, { display: "Praxis projects", defaultMod: true });
    this.registerHoverLinkSource(VIEW_TIMELINE, { display: "Praxis timeline", defaultMod: true });
    this.registerView(VIEW_LISTS, (leaf) => new ListsView(leaf, this));
    this.registerView(VIEW_CALENDAR, (leaf) => new CalendarView(leaf, this));
    this.registerView(VIEW_TIMELINE, (leaf) => new TimelineView(leaf, this));
    this.registerMarkdownCodeBlockProcessor("praxis", (source, el, ctx) => {
      ctx.addChild(new QueryBlock(el, source, ctx.sourcePath, this));
    });

    // Two ribbon icons: Praxis opens the view you used last (the switcher in its toolbar reaches
    // the others), and Quick add.
    this.addRibbonIcon("calendar-check", "Praxis", () => void this.openLastView());
    this.addRibbonIcon("plus-circle", "Praxis: Quick Task", () => this.quickAdd());
    // 0.7.11: obsidian://praxis-add opens Quick add (text= fills it in), e.g. from a phone shortcut.
    this.registerObsidianProtocolHandler("praxis-add", (params) => this.quickAdd(undefined, typeof params.text === "string" ? params.text : undefined));

    // 0.7.11: "Open Praxis Calendar" on Obsidian's New tab screen.
    const newTabs = () => this.refreshNewTabs();
    this.app.workspace.onLayoutReady(newTabs);
    this.registerEvent(this.app.workspace.on("layout-change", newTabs));
    this.registerEvent(this.app.workspace.on("active-leaf-change", newTabs));

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        const view = mainViewOf(leaf?.view?.getViewType());
        if (view && view !== this.settings.lastView) {
          this.settings.lastView = view;
          void this.saveSettings();
        }
      }),
    );

    // Today, Previous and Next for the calendar or timeline in front (give them hotkeys).
    const nav = (id: string, name: string, icon: string, run: (v: CalendarView | TimelineView) => void) =>
      this.addCommand({
        id,
        name,
        icon,
        checkCallback: (checking) => {
          const view = this.app.workspace.getActiveViewOfType(CalendarView) ?? this.app.workspace.getActiveViewOfType(TimelineView);
          if (!view) return false;
          if (!checking) run(view);
          return true;
        },
      });
    nav("go-today", "Go to today", "calendar-check", (v) => v.goToday());
    nav("go-previous", "Previous (calendar or timeline)", "chevron-left", (v) => v.step(-1));
    nav("go-next", "Next (calendar or timeline)", "chevron-right", (v) => v.step(1));
    // 0.8.10: the open day or agenda, as Markdown.
    this.addCommand({
      id: "copy-shown-tasks",
      name: "Copy shown tasks (day or agenda)",
      icon: "copy",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(CalendarView);
        if (!view?.canCopy()) return false;
        if (!checking) view.copyShown();
        return true;
      },
    });
    this.addCommand({
      id: "refresh-calendars",
      name: "Refresh calendars",
      icon: "refresh-cw",
      checkCallback: (checking) => {
        const here = this.calendars.feeds.filter((f) => this.calendars.hasAddress(f.id));
        if (!here.length) return false;
        if (!checking) {
          void this.calendars.refresh(true).then((failed) =>
            new Notice(failed ? `Praxis: ${failed === 1 ? "one calendar" : `${failed} calendars`} couldn't be read. See Settings → Praxis → Calendar.` : "Praxis: calendars refreshed."),
          );
        }
        return true;
      },
    });
    this.addCommand({
      id: "open-timeline",
      name: "Open the project timeline",
      icon: firstIcon("chart-gantt", "gantt-chart"),
      callback: () => void this.openTimeline(),
    });
    this.addCommand({
      id: "new-project",
      name: "New project",
      icon: "folder-plus",
      callback: () => this.newProject(),
    });
    this.addCommand({
      id: "delete-old-done",
      name: "Delete old done tasks",
      icon: "trash-2",
      callback: () => this.cleanupTasks(),
    });
    this.addCommand({
      id: "change-short",
      name: "Change this project's short name",
      icon: "at-sign",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const p = file ? this.index.model.projects.get(file.path) : undefined;
        if (!p) return false;
        if (!checking) this.changeShort(p);
        return true;
      },
    });
    // 0.8: also in a project note's own menu (the tab's menu and the file explorer).
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        const p = this.index.model?.projects.get(file.path);
        if (!p) return;
        menu.addItem((i) => i.setTitle(p.short ? "Praxis: change short name…" : "Praxis: give it a short name…").setIcon("at-sign").onClick(() => this.changeShort(p)));
      }),
    );
    this.addCommand({
      id: "open-calendar",
      name: "Open the calendar",
      icon: "calendar-days",
      callback: () => void this.openCalendar(),
    });

    this.addCommand({
      id: "show-welcome",
      name: "Show the welcome window",
      icon: "info",
      callback: () => this.showWelcome(),
    });
    this.addCommand({
      id: "quick-add",
      name: "Quick Task",
      icon: firstIcon("square-check-big", "check-square"),
      callback: () => this.quickAdd(),
    });
    this.addCommand({
      id: "search-tasks",
      name: "Search tasks",
      icon: "search",
      callback: () => this.searchTasks(),
    });
    this.addCommand({
      id: "edit-task",
      name: "Edit the task on this line",
      icon: "pencil",
      editorCallback: (editor) => {
        const n = editor.getCursor().line;
        const text = editor.getLine(n);
        const parsed = parseTaskLine(text);
        if (!parsed) {
          new Notice("Praxis: there's no task on this line.");
          return;
        }
        const block = readNoteBlock(editor.getValue().split("\n"), n);
        const note = [parsed.note, block?.text].filter((x) => x?.trim()).join("\n");
        const task = { ...parsed, note: note || undefined };
        new TaskEditorModal(this.app, task, this.index.model, todayISO(), (edit) => {
          // Re-read the line in case it changed while the window was open.
          const current = editor.getLine(n);
          if (current !== text) {
            new Notice("Praxis: the line changed meanwhile, so nothing was saved.");
            return;
          }
          const before = editor.getValue().split("\n");
          let written: string[] = [];
          const after = rewriteTask(before, n, (line) => (written = this.applyEdit(line, edit)), edit.note);
          const r = changedRegion(before, after);
          const end = r.at + r.before.length;
          // Replace just the lines that changed (a whole-line range, so the rest of the note is untouched).
          if (end < before.length) editor.replaceRange(r.after.map((l) => l + "\n").join(""), { line: r.at, ch: 0 }, { line: end, ch: 0 });
          else {
            // The change runs to the end of the note.
            const last = { line: before.length - 1, ch: before[before.length - 1].length };
            if (!r.before.length) editor.replaceRange(r.after.map((l) => "\n" + l).join(""), last, last);
            else if (!r.after.length && r.at > 0) editor.replaceRange("", { line: r.at - 1, ch: before[r.at - 1].length }, last);
            else editor.replaceRange(r.after.join("\n"), { line: r.at, ch: 0 }, last);
          }
          if (written[0]) this.checkUnknownShorts(written[0]);
        }, undefined, { nextWeek: this.nextWeek() }).open();
      },
    });

    this.addCommand({
      id: "open-projects",
      name: "Open the project list",
      icon: "folder-kanban",
      callback: () => void this.openProjects(),
    });
    this.addCommand({
      id: "open-lists",
      name: "Open Today, Overdue and Upcoming",
      icon: "list-checks",
      callback: () => void this.activateView(VIEW_LISTS),
    });
    this.addCommand({
      id: "inspect-task",
      name: "Inspect the task on this line",
      icon: "scan-search",
      editorCallback: (editor) => {
        const line = editor.getLine(editor.getCursor().line);
        const task = parseTaskLine(line);
        if (!task) {
          new Notice("Praxis: there's no task on this line.");
          return;
        }
        new InspectModal(this.app, task, this.index.ready ? this.index.model : undefined).open();
      },
    });
    this.addCommand({
      id: "undo-tick",
      name: "Undo the last tick or delete",
      icon: "undo-2",
      callback: () => {
        const tick = this.ticks.pop(Date.now());
        if (tick) void this.undoTick(tick);
        else new Notice("Praxis: nothing to undo.");
      },
    });

    // Ctrl+Z (Cmd+Z) undoes the last tick made in a Praxis view or query, unless you're typing
    // somewhere: then it's left to that field or the note's editor.
    this.registerDomEvent(
      window,
      "keydown",
      (e: KeyboardEvent) => {
        if (e.key.toLowerCase() !== "z" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
        if (isTyping(document.activeElement) || document.body.querySelector(".modal-container")) return;
        const tick = this.ticks.pop(Date.now());
        if (!tick) return;
        e.preventDefault();
        e.stopPropagation();
        void this.undoTick(tick);
      },
      { capture: true },
    );
    this.register(() => this.toast.destroy());

    this.addCommand({
      id: "check-vault",
      name: "Check how tasks are read",
      icon: "clipboard-check",
      callback: () => void this.checkVault(),
    });

    // Someone who already uses Praxis sees the update list once. A newcomer waits for onUserEnable: on a second device,
    // the settings may still be on their way, and saving now would put new ones in their place.
    if (!this.newcomer) this.greetOnce();
  }

  /** What views need to render tasks. */
  host(): RenderHost {
    return {
      app: this.app,
      model: this.index.model,
      today: todayISO(),
      toggle: (task) => void this.toggle(task),
      edit: (task) => this.editTask(task),
      menu: (task, ev) => showTaskMenu(this, task, ev),
      showDate: (date) => void this.openCalendarAt(date, "day"),
      postpone: (task, opts) => void this.postponeDay(task, opts),
    };
  }

  /** Moves a task (or one occurrence of a repeating task) to another day; see postponePatch. */
  async postpone(task: IndexedTask, to: string, occurrence?: string): Promise<void> {
    await this.reschedule(task, postponePatch(task, to), occurrence);
  }

  /** Postpone a day (0.8.1): today or overdue to tomorrow, else one day on; see postponeDayPatch. */
  async postponeDay(task: IndexedTask, opts: { deadline?: boolean; occurrence?: string } = {}): Promise<void> {
    const occurrence = opts.deadline ? undefined : opts.occurrence;
    await this.reschedule(task, postponeDayPatch(task, todayISO(), { deadline: opts.deadline, occurrence }), occurrence);
  }

  /** "Next week" as Praxis reads it when typed. */
  nextWeek(): string {
    return parseWhen("next week", todayISO())?.date ?? addDays(todayISO(), 7);
  }

  /** Opens the task editor for a task shown in a Praxis view, or for one occurrence of a repeating task. */
  editTask(task: IndexedTask, occurrence?: string): void {
    const ghost = this.laterOccurrence(task, occurrence);
    const shown: IndexedTask = ghost ? { ...task, ...parseTaskLine(lineAtOccurrence(task.line, ghost))!, line: task.line } : task;
    const heading = ghost ? humanDate(ghost, Number(todayISO().slice(0, 4))) : undefined;
    new TaskEditorModal(this.app, shown, this.index.model, todayISO(), (edit) => void this.saveEdit(task, edit, ghost), heading, {
      // 0.8.13: Open in note always opens a new tab, at the task's line.
      open: () => void openAt(this.app, task.path, task.lineNo, true),
      delete: () => void this.deleteTask(task, ghost),
      nextWeek: this.nextWeek(),
    }).open();
  }

  /** Writes what the task editor changed, asking first how far it reaches when the task repeats. */
  private async saveEdit(task: IndexedTask, edit: TaskEdit, ghost?: string): Promise<void> {
    const occurrence = ghost ?? (task.repeat ? primaryDate(task) : undefined);
    let scope: RepeatScope = "all";
    // Only a status change on the line's own date: tick or reopen as usual.
    const statusOnly = !ghost && !Object.keys(edit.patch).length && edit.note === undefined;
    if (occurrence && !statusOnly) {
      // Ticking a later occurrence touches that one only, without asking.
      const ticking = ghost && edit.status === "done";
      const asked = ticking ? "this" : await askRepeatScope(this.app, "change", !ghost);
      if (!asked) return;
      scope = asked;
    }
    if (scope === "all" && !ghost) {
      let written: string[] = [task.line];
      const lineChanges = Object.keys(edit.patch).length || edit.status || edit.note !== undefined;
      if (lineChanges) await replaceTaskLine(this.app, task, (line) => (written = this.applyEdit(line, edit)), edit.note);
      if (lineChanges && written[0]) this.checkUnknownShorts(written[0]);
      if (edit.steps) await this.writeSteps(task, written[0], edit.steps);
      return;
    }
    const patch: TaskPatch = { ...edit.patch };
    if (edit.status) patch.status = edit.status;
    if (edit.status === "done") patch.completion = { date: todayISO(), style: "check", linked: this.settings.linkDates };
    if (edit.note !== undefined && scope !== "all") patch.note = edit.note || null;
    await this.changeOccurrence(task, (line) => editOccurrence(line, occurrence!, patch, scope), scope, edit.note !== undefined && scope === "all" ? edit.note : undefined);
  }

  /** The occurrence date when it's a later one of a repeating task (not the line's own date). */
  laterOccurrence(task: IndexedTask, occurrence?: string): string | undefined {
    if (!occurrence || !task.repeat) return undefined;
    return occurrence !== primaryDate(task) ? occurrence : undefined;
  }

  /** Rewrites a repeating task's line for a change to some of its occurrences, with Undo. */
  private async changeOccurrence(task: IndexedTask, compute: (line: string) => string[], scope: RepeatScope, note?: string, verb = "changed"): Promise<void> {
    const change = await replaceTaskLine(this.app, task, compute, note);
    if (!change) return;
    const title = plainTitle(task.title);
    const tick: Tick = { change, time: Date.now(), title, undone: "is back as it was" };
    this.ticks.push(tick);
    const reach = scope === "this" ? "this one only" : scope === "following" ? "this and following" : "all";
    this.toast.show({ title, text: `${verb} (${reach})` }, { label: "Undo", run: () => this.ticks.take(tick) && void this.undoTick(tick) });
  }

  /** Applies an edit to a line. Completing or reopening goes through the same path as ticking. */
  applyEdit(line: string, edit: TaskEdit): string[] {
    const patched = Object.keys(edit.patch).length ? updateTaskLine(line, edit.patch) : line;
    const target = edit.status;
    if (!target) return [patched];
    const current = parseTaskLine(patched)!.status;
    const opts = { today: todayISO(), linkDates: this.settings.linkDates };
    if (target === "done" && !isClosed(current)) return toggleTaskLine(patched, opts);
    if (!isClosed(target) && isClosed(current)) {
      const [reopened] = toggleTaskLine(patched, opts);
      return [target === "todo" ? reopened : updateTaskLine(reopened, { status: target })];
    }
    return [updateTaskLine(patched, { status: target })];
  }

  /**
   * Opens one of the main views (calendar, timeline, projects). An open tab of that view is
   * brought forward; otherwise the Praxis tab you're in (or any open one) switches to it;
   * otherwise a new tab opens. Copies left in a sidebar are closed.
   */
  async openInTab(type: string): Promise<WorkspaceLeaf> {
    const { workspace } = this.app;
    const main = [VIEW_CALENDAR, VIEW_TIMELINE, VIEW_PROJECTS];
    for (const l of workspace.getLeavesOfType(type)) if (l.getRoot() !== workspace.rootSplit) l.detach();
    let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(type).find((l) => l.getRoot() === workspace.rootSplit) ?? null;
    if (!leaf) {
      const active = workspace.getMostRecentLeaf?.() ?? null;
      const praxis = main.flatMap((t) => workspace.getLeavesOfType(t)).filter((l) => l.getRoot() === workspace.rootSplit);
      leaf = active && praxis.includes(active) ? active : (praxis[0] ?? null);
      if (!leaf) leaf = workspace.getLeaf("tab");
      await leaf.setViewState({ type, active: true });
    }
    await workspace.revealLeaf(leaf);
    return leaf;
  }

  /** Gives a project another status (written into its note), with Undo. */
  async setProjectStatus(project: Project, name: string): Promise<void> {
    await this.setProjectProperty(project, ["status"], name, `→ ${name}`, `is back to ${project.statusText || "its old status"}`);
  }

  /** Puts a project in a group (or takes it out of its group, with null). */
  async setProjectGroup(project: Project, name: string | null): Promise<void> {
    const clean = name?.trim() || null;
    await this.setProjectProperty(
      project,
      ["group", "project-group", "project group", "project_group"],
      clean,
      clean ? `→ ${clean}` : "no longer in a group",
      project.group ? `is back in ${project.group}` : "is back out of any group",
    );
  }

  async setProjectIcon(project: Project, icon: string | null): Promise<void> {
    await this.setProjectProperty(project, ["icon"], icon?.trim() || null, icon ? `icon ${describeIcon(icon)}` : "icon removed", "has its old icon back");
  }

  /** Changes one property of a project note (null removes it), with Undo in a message and Ctrl/Cmd+Z. */
  private async setProjectProperty(project: Project, names: string[], value: string | null, message: string, undone: string): Promise<void> {
    await this.setProjectProperties(project, [[names, value]], message, undone);
  }

  /** Several properties in one change (one Undo). Each is [accepted names, value]; null removes it. */
  private async setProjectProperties(project: Project, props: [string[], string | null][], message: string, undone: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(project.path);
    if (!(file instanceof TFile)) return;
    const before = await this.app.vault.read(file);
    await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
      for (const [names, value] of props) {
        const key = Object.keys(fm).find((k) => names.includes(k.toLowerCase())) ?? names[0];
        if (value === null) delete fm[key];
        else fm[key] = value;
      }
    });
    const change = diffLines(project.path, before, await this.app.vault.read(file));
    if (!change) return;
    const title = displayName(project);
    const tick: Tick = { change, time: Date.now(), title, undone };
    this.ticks.push(tick);
    this.toast.show({ title, text: message }, { label: "Undo", run: () => this.ticks.take(tick) && void this.undoTick(tick) });
  }

  /** Project groups in use, in your order. */
  projectGroups(): string[] {
    return groupsInOrder([...this.index.model.projects.values()].map((p) => p.group), this.settings.groupOrder);
  }

  /** Moves a group heading before or after another (target null: to the end). */
  async moveGroup(name: string, target: string | null, before: boolean): Promise<void> {
    if (target !== null && groupKey(name) === groupKey(target)) return;
    const all = this.projectGroups();
    const at = (n: string | null) => all.find((g) => groupKey(g) === groupKey(n ?? "")) ?? null;
    this.settings.groupOrder = reorder(all, at(name) ?? name, at(target), before);
    await this.saveSettings();
    this.index.trigger("changed");
  }

  /** Renames a group in every project note that uses it. */
  async renameGroup(from: string, to: string): Promise<void> {
    const name = to.trim();
    if (!name || name === from) return;
    const projects = [...this.index.model.projects.values()].filter((p) => groupKey(p.group) === groupKey(from));
    for (const p of projects) {
      const file = this.app.vault.getAbstractFileByPath(p.path);
      if (!(file instanceof TFile)) continue;
      await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
        const key = Object.keys(fm).find((k) => ["group", "project-group", "project group", "project_group"].includes(k.toLowerCase())) ?? "group";
        fm[key] = name;
      });
    }
    this.settings.groupOrder = renameGroupInOrder(this.settings.groupOrder.length ? this.settings.groupOrder : this.projectGroups(), from, name);
    await this.saveSettings();
    new Notice(`Praxis: renamed ${from} to ${name} in ${projects.length} project${projects.length === 1 ? "" : "s"}.`);
  }

  /** Right-click on a project (card or timeline label): put it in a group, or change its icon. */
  projectMenu(e: MouseEvent, p: Project, order?: { above?: string; below?: string }): void {
    e.preventDefault();
    const menu = new Menu();
    // Dragging is off on phones and tablets, so the order changes from here (0.7.10).
    if (Platform.isMobile && order && (order.above || order.below)) {
      if (order.above) menu.addItem((i) => i.setTitle("Move up").setIcon("arrow-up").onClick(() => void this.moveProject(p.path, order.above!, true)));
      if (order.below) menu.addItem((i) => i.setTitle("Move down").setIcon("arrow-down").onClick(() => void this.moveProject(p.path, order.below!, false)));
      menu.addSeparator();
    }
    const groups = this.projectGroups();
    for (const g of groups) {
      menu.addItem((i) => {
        i.setTitle(`Group: ${g}`).onClick(() => void this.setProjectGroup(p, g));
        if (groupKey(p.group) === groupKey(g)) i.setChecked?.(true);
      });
    }
    menu.addItem((i) =>
      i.setTitle(groups.length ? "New group…" : "Put in a group…").setIcon("folder-plus").onClick(() => {
        new NameModal(this.app, "New group", (name) => void this.setProjectGroup(p, name), "", "Add").open();
      }),
    );
    if (p.group) menu.addItem((i) => i.setTitle("Remove from group").setIcon("folder-minus").onClick(() => void this.setProjectGroup(p, null)));
    menu.addSeparator();
    menu.addItem((i) => i.setTitle("Stamp, icon and colour…").setIcon("stamp").onClick(() => this.pickStamp(p)));
    menu.addItem((i) => i.setTitle(p.icon ? "Change or upload an icon…" : "Choose or upload an icon…").setIcon("smile").onClick(() => this.pickIcon(p)));
    if (p.icon) menu.addItem((i) => i.setTitle("Remove icon").setIcon("x").onClick(() => void this.setProjectIcon(p, null)));
    menu.addSeparator();
    menu.addItem((i) => i.setTitle(p.short ? "Change short name…" : "Give it a short name…").setIcon("at-sign").onClick(() => this.changeShort(p)));
    menu.showAtMouseEvent(e);
  }

  /** Opens the icon picker for a project. */
  pickIcon(p: Project): void {
    new IconPickerModal(this.app, p.icon, (icon) => void this.setProjectIcon(p, icon)).open();
  }

  // ───────────────────────── changing a short ─────────────────────────

  /** Each project's short names when last looked at, to spot one renamed in the note's properties. */
  private shortTracker = new ShortTracker();
  private shortTimer: number | null = null;
  private shortQueue: Promise<void> = Promise.resolve();
  /** How long a project's shorts must stay the same before a rename is acted on (Obsidian saves as you type). */
  static SHORT_SETTLE = 2500;

  private projectShorts(): [string, string[]][] {
    return [...this.index.model.projects].map(([path, p]) => [path, p.shorts]);
  }

  /** After each index rebuild: note new projects, and wait for a changed short to settle. */
  private watchShorts(): void {
    if (!this.index.ready) return;
    if (!this.shortTracker.seen(this.projectShorts())) return;
    if (this.shortTimer !== null) window.clearTimeout(this.shortTimer);
    this.shortTimer = window.setTimeout(() => {
      this.shortTimer = null;
      this.settleShorts();
    }, PraxisPlugin.SHORT_SETTLE);
  }

  /** The shorts have stopped changing: ask about each plain rename that leaves tasks behind. */
  private settleShorts(): void {
    const model = this.index.model;
    for (const change of this.shortTracker.settle(this.projectShorts())) {
      const p = model.projects.get(change.path);
      // If another project answers to the old name now, its tasks still have a home.
      if (!p || model.byShort.has(change.old.toLowerCase())) continue;
      if (this.shortUses(change.old).tasks) this.askShortChange(p, change.old, change.now);
      else new Notice(`Praxis: ${displayName(p)} is now +${change.now}. No tasks used +${change.old}, so nothing else needs changing.`, 8000);
    }
  }

  /** From the project menu: type a new short, then choose what happens to tasks using the old one. */
  changeShort(p: Project): void {
    const model = this.index.model;
    const takenBy = (s: string) => {
      const other = model.byShort.get(s.toLowerCase())?.find((x) => x.path !== p.path);
      return other ? displayName(other) : undefined;
    };
    new ChangeShortModal(this.app, displayName(p), p.short, takenBy, async (now) => {
      const file = this.app.vault.getAbstractFileByPath(p.path);
      if (!(file instanceof TFile)) return;
      const old = p.short;
      // Our own change isn't one for the watcher to ask about again.
      const after = old ? p.shorts.map((s) => (s === old ? now : s)).filter((s, i, all) => all.findIndex((x) => x.toLowerCase() === s.toLowerCase()) === i) : [...p.shorts, now];
      this.shortTracker.set(p.path, after);
      await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => (old ? replaceShort(fm, old, now) : addShort(fm, now)));
      if (old && old.toLowerCase() !== now.toLowerCase() && this.shortUses(old).tasks) this.askShortChange(p, old, now);
      else new Notice(`Praxis: ${displayName(p)} is now +${now}`);
    }).open();
  }

  /** Adds "Open Praxis Calendar" to each New tab screen, or takes it away when the setting is off. */
  refreshNewTabs(): void {
    for (const leaf of this.app.workspace.getLeavesOfType("empty")) {
      const el = leaf.view?.containerEl;
      if (this.settings.newTabButton) addNewTabAction(el, () => void leaf.setViewState({ type: VIEW_CALENDAR, active: true }), setIcon);
      else el?.querySelectorAll?.(".praxis-empty-action").forEach((n: Element) => n.remove());
    }
  }

  // ───────────────────────── deleting old done tasks (0.8) ─────────────────────────

  /** "Delete tasks before <date>": a ticked list to review, then the notes are backed up and rewritten. */
  cleanupTasks(): void {
    new CleanupModal(this.app, () => this.index.model, todayISO(), async (items) => {
      const snap = await readVault(this.app);
      const changes = planCleanup(snap.texts, items);
      const count = changes.reduce((n, c) => n + (c.lines?.length ?? 0), 0);
      if (!count) {
        new Notice("Praxis: those tasks changed meanwhile, so nothing was deleted.");
        return;
      }
      const result = await applyMigration(this.app, "cleanup", changes, [], {
        archiveFolder: this.settings.archiveFolder,
        planned: snap.texts,
        title: `${count} finished task${count === 1 ? "" : "s"} deleted`,
        resolveLink: (target, from) => this.app.metadataCache.getFirstLinkpathDest(target, from)?.path,
      });
      if (result.changedSince?.length) {
        new Notice("Praxis: nothing was deleted, because a note was edited meanwhile. Try again.", 8000);
        return;
      }
      this.toast.show(
        { title: "Old done tasks", text: `${count} deleted from ${result.changed} note${result.changed === 1 ? "" : "s"}` },
        {
          label: "Undo",
          run: async () => {
            const found = (await findMigrations(this.app, this.settings.archiveFolder)).find((m) => m.folder === result.folder);
            if (!found) return;
            const undone = await undoMigration(this.app, found);
            new Notice(`Praxis: ${undone.restored} note${undone.restored === 1 ? "" : "s"} put back.`);
          },
        },
        10000,
      );
    }).open();
  }

  /** "Delete old done tasks…" for a view's ⋮ menu. */
  addCleanupItem(menu: Menu): void {
    menu.addItem((i) => {
      i.setTitle("Delete old done tasks…").setIcon("trash-2").onClick(() => this.cleanupTasks());
      (i as unknown as { setSection?: (s: string) => void }).setSection?.("praxis");
    });
  }

  /** Tasks written with +short, and how many notes they're in. */
  private shortUses(short: string): { tasks: number; notes: number } {
    const key = short.toLowerCase();
    const using = this.index.model.tasks.filter((t) => t.projects.some((m) => m.name.toLowerCase() === key));
    return { tasks: using.length, notes: new Set(using.map((t) => t.path)).size };
  }

  /** "Update all tasks" or "Keep both" (also when the window is closed). One window at a time. */
  private askShortChange(p: Project, old: string, now: string): void {
    this.shortQueue = this.shortQueue.then(
      () =>
        new Promise<void>((done) => {
          const uses = this.shortUses(old);
          if (!uses.tasks) return done();
          const skip = (path: string) => path.includes("/Praxis migration ");
          let planned = new Map<string, string>();
          const modal = new ShortChangedModal(
            this.app,
            { projectName: displayName(p), old, now, ...uses },
            {
              plan: async () => {
                const snap = await readVault(this.app);
                planned = snap.texts;
                return planShortRename(snap.texts, old, now, skip);
              },
              apply: async (changes) => {
                const result = await applyMigration(this.app, "short", changes, [], {
                  archiveFolder: this.settings.archiveFolder,
                  planned,
                  title: `Short name +${old} changed to +${now}`,
                  resolveLink: (target, from) => this.app.metadataCache.getFirstLinkpathDest(target, from)?.path,
                });
                if (result.changedSince?.length) {
                  new Notice(`Praxis: nothing was changed, because ${result.changedSince.length === 1 ? "a note was" : "some notes were"} edited during the review. +${old} is kept for now; change the short name again to retry.`, 10000);
                  await keep();
                  return;
                }
                const text = `+${old} → +${now} in ${result.changed} note${result.changed === 1 ? "" : "s"}`;
                this.toast.show(
                  { title: displayName(p), text },
                  {
                    label: "Undo",
                    run: async () => {
                      const found = (await findMigrations(this.app, this.settings.archiveFolder)).find((m) => m.folder === result.folder);
                      if (!found) return;
                      const undone = await undoMigration(this.app, found);
                      // The tasks say +Old again, so the project answers to it too.
                      await keep();
                      new Notice(`Praxis: ${undone.restored} note${undone.restored === 1 ? "" : "s"} put back; +${old} kept as a second short name.`);
                    },
                  },
                  10000,
                );
              },
              keepBoth: async () => {
                await keep();
                new Notice(`Praxis: +${old} and +${now} both point to ${displayName(p)}`);
              },
            },
          );
          const keep = async () => {
            const file = this.app.vault.getAbstractFileByPath(p.path);
            if (!(file instanceof TFile)) return;
            const current = this.index.model.projects.get(p.path)?.shorts ?? [now];
            this.shortTracker.set(p.path, [now, old, ...current.filter((s) => s.toLowerCase() !== now.toLowerCase() && s.toLowerCase() !== old.toLowerCase())]);
            await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => keepBothShorts(fm, old, now));
          };
          const close = modal.onClose.bind(modal);
          modal.onClose = () => {
            close();
            done();
          };
          modal.open();
        }),
    );
  }

  /** The stamp picker: the stamp's shape, with the icon and colour beside it. Saved as one change. */
  pickStamp(p: Project): void {
    new StampPickerModal(this.app, p, displayName(p), (look) => void this.setProjectLook(p, look)).open();
  }

  async setProjectLook(project: Project, look: ProjectLook): Promise<void> {
    await this.setProjectProperties(
      project,
      [
        [["stamp"], stampProperty(look.stamp)],
        [["icon"], look.icon?.trim() || null],
        [["colour", "color"], look.colour?.trim() || null],
      ],
      "new look saved",
      "has its old look back",
    );
  }

  /** Switches the project list and timeline between grouping by status and by project group. */
  async setGrouping(by: "status" | "group"): Promise<void> {
    this.settings.groupProjectsBy = by;
    await this.saveSettings();
    this.index.trigger("changed");
  }

  /** Projects in your order (set by dragging); ones you haven't placed follow alphabetically. */
  compareProjects = (a: Project, b: Project): number =>
    compareByOrder(this.settings.projectOrder, { path: a.path, name: displayName(a) }, { path: b.path, name: displayName(b) });

  /** Moves a project before or after another in your order (target null: to the end). */
  async moveProject(path: string, target: string | null, before: boolean): Promise<void> {
    if (path === target) return;
    const all = [...this.index.model.projects.values()].sort(this.compareProjects).map((p) => p.path);
    this.settings.projectOrder = reorder(all, path, target, before);
    await this.saveSettings();
    this.index.trigger("changed");
  }

  /** Back to alphabetical order. */
  async resetProjectOrder(): Promise<void> {
    this.settings.projectOrder = [];
    await this.saveSettings();
    this.index.trigger("changed");
  }

  /** The project status editor. */
  editStatuses(): void {
    new StatusModal(this).open();
  }

  /** Opens a day's daily note, asking first if it doesn't exist yet. */
  /**
   * Opens a day's daily note, offering to create it. From a Praxis view (`beside`), 0.8.3: a tab
   * already showing the note is brought forward; otherwise it opens in a new tab just right of the view.
   */
  async openDailyNote(date: string, newTab = false, beside?: WorkspaceLeaf): Promise<void> {
    const path = dailyNotePath(this.app, date);
    let file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) {
      const ok = await confirmModal(this.app, `No daily note for ${humanDate(date, Number(todayISO().slice(0, 4)))}`, `Create "${path.replace(/\.md$/, "")}"?`, "Create", false);
      if (!ok) return;
      file = await getOrCreateDailyNote(this.app, date);
    }
    if (!(file instanceof TFile)) return;
    if (beside) {
      const ws = this.app.workspace;
      let open: WorkspaceLeaf | undefined;
      ws.iterateAllLeaves((l) => {
        if (!open && (l.view as unknown as { file?: TFile }).file?.path === file.path) open = l;
      });
      if (open) {
        await ws.revealLeaf(open);
        ws.setActiveLeaf(open, { focus: true });
        return;
      }
      ws.setActiveLeaf(beside, { focus: false });
      await ws.getLeaf("tab").openFile(file);
      return;
    }
    await leafForNote(this.app, file.path, newTab).openFile(file);
  }

  /** The switcher in the toolbar: shows another main view in this tab, or in a new one. */
  async switchView(leaf: WorkspaceLeaf, view: MainView, newTab: boolean): Promise<void> {
    const type = view === "calendar" ? VIEW_CALENDAR : view === "timeline" ? VIEW_TIMELINE : VIEW_PROJECTS;
    const target = newTab ? this.app.workspace.getLeaf("tab") : leaf;
    await target.setViewState({ type, active: true });
    await this.app.workspace.revealLeaf(target);
  }

  /** Where each view was, so switching away and back returns to the same dates (this session). */
  memory: { calendarAnchor?: string; timelineEdge?: string } = {};

  /** Opens the calendar on a date, in a given view (e.g. a day from the timeline or a date chip). */
  async openCalendarAt(date: string, mode: CalendarMode): Promise<void> {
    const leaf = await this.openInTab(VIEW_CALENDAR);
    (leaf.view as CalendarView).focus(date, mode);
  }

  /** "View in calendar": the week with the task in it, scrolled to its time, with the task highlighted. */
  async showInCalendar(task: IndexedTask): Promise<void> {
    const date = task.scheduled?.date ?? task.deadline?.date;
    if (!date) return;
    const leaf = await this.openInTab(VIEW_CALENDAR);
    (leaf.view as CalendarView).focus(date, Platform.isPhone ? "day" : "week", task);
  }

  /** "View on timeline": the task's date in the middle, its bar highlighted. */
  async showOnTimeline(task: IndexedTask): Promise<void> {
    if (!(task.scheduled || task.deadline)) return;
    const leaf = await this.openInTab(VIEW_TIMELINE);
    (leaf.view as TimelineView).focusTask(task);
  }

  /** The ribbon's Praxis icon: the main view used last. */
  async openLastView(): Promise<void> {
    const v = this.settings.lastView;
    await this.openInTab(v === "timeline" ? VIEW_TIMELINE : v === "projects" ? VIEW_PROJECTS : VIEW_CALENDAR);
  }

  async openCalendar(): Promise<void> {
    await this.openInTab(VIEW_CALENDAR);
  }

  async openProjects(): Promise<void> {
    await this.openInTab(VIEW_PROJECTS);
  }

  async openTimeline(): Promise<void> {
    await this.openInTab(VIEW_TIMELINE);
  }

  /** A new task for a project, dated from the timeline; it goes under the plan heading of the project's note. */
  addToProject(project: Project, preset: Schedule): void {
    new QuickAddModal(
      this.app,
      this.index.model,
      todayISO(),
      this.settings.linkDates,
      () => project.path,
      async (line) => {
        const file = this.app.vault.getAbstractFileByPath(project.path);
        if (!(file instanceof TFile)) {
          new Notice("Praxis: couldn't find the project's note.");
          return;
        }
        await addLineToNote(this.app, file, line, this.settings.planHeading);
        new Notice(`Praxis: added to ${displayName(project)}`);
        this.checkUnknownShorts(line.split("\n")[0]);
      },
      preset,
    ).open();
  }

  /**
   * The note for a new task, made if needed, and the heading it goes under (0.9.5): the target given,
   * else the usual one for its project and day. A project whose note has gone gives the daily note.
   */
  async noteFor(line: string, date: string, target?: TaskTarget): Promise<{ file: TFile; heading: string; name: string }> {
    const to = target ?? this.targetsFor(date, projectOfLine(line, this.index.model.byShort))[0];
    if (to.kind === "project") {
      const file = this.app.vault.getAbstractFileByPath(to.path);
      if (file instanceof TFile) return { file, heading: this.settings.planHeading, name: to.name };
    }
    const file = to.kind === "note" ? await this.tasksNoteFile() : await getOrCreateDailyNote(this.app, date);
    return { file, heading: this.settings.dailyHeading, name: file.basename };
  }

  /** The notes a new task can go into, the usual one first (0.9.5). */
  private targetsFor(date: string, project?: Project): TaskTarget[] {
    return taskTargets(this.settings.tasksGoTo, dailyNotePath(this.app, date), this.tasksNotePath(), project);
  }

  /** Where a new project note with this title would go. */
  projectPath(title: string): string {
    const folder = this.settings.projectFolder || this.app.fileManager.getNewFileParent("").path;
    const name = `${projectFileName(this.settings.projectFileName, title || "Untitled")}.md`;
    return normalizePath(folder && folder !== "/" ? `${folder}/${name}` : name);
  }

  /** Obsidian calls this when someone turns Praxis on, and after an update. A newcomer is greeted here (0.9.4). */
  onUserEnable(): void {
    this.greetOnce();
  }

  /** Opens the welcome window, with its update list, once for each version that has one (0.9.5). */
  private greetOnce(): void {
    if (this.settings.newsSeen === NEWS.version) return;
    this.settings.newsSeen = NEWS.version;
    // Saved straight away, so turning Praxis off and on doesn't show it again.
    void this.saveSettings();
    this.app.workspace.onLayoutReady(() => this.showWelcome());
  }

  /** The welcome window: next steps for someone new to Praxis (0.9.4). */
  showWelcome(): void {
    new WelcomeModal(this.app, this.manifest.version, [
      { icon: "text-cursor-input", name: "Praxis syntax", desc: "How to write dates, deadlines, reminders and more.", stay: true, run: () => new SyntaxModal(this.app).open() },
      { icon: "folder-plus", name: "Start your first project", desc: "Give it a name and a colour. Praxis makes the note.", run: () => this.newProject() },
      { icon: "book-open", name: "Add sample pages", desc: "A small project with tasks and lists. Delete them any time.", run: () => void this.addSamplePages() },
      { icon: "arrow-right-left", name: "Move from the Tasks plugin", desc: "You review every change first.", run: () => new MigrateModal(this, "tasks").open() },
    ]).open();
  }

  /** Adds the sample pages for a new user, and opens the first (0.9). A note that's already there is left alone. */
  async addSamplePages(): Promise<void> {
    await ensureFolder(this.app, SAMPLE_FOLDER);
    const pages = samplePages(todayISO(), this.settings.projectTag || undefined);
    let added = 0;
    for (const page of pages) {
      if (this.app.vault.getAbstractFileByPath(page.path)) continue;
      await this.app.vault.create(page.path, page.text);
      added++;
    }
    new Notice(added ? `Praxis: ${added} sample page${added === 1 ? "" : "s"} added to ${SAMPLE_FOLDER}.` : `Praxis: the sample pages are already in ${SAMPLE_FOLDER}.`);
    const first = this.app.vault.getAbstractFileByPath(pages[0].path);
    if (first instanceof TFile) await this.app.workspace.getLeaf("tab").openFile(first);
  }

  /** The core Templates plugin's folder ("Templates" if it isn't set). */
  templatesFolder(): string {
    const internal = (this.app as unknown as {
      internalPlugins?: { getPluginById?: (id: string) => { instance?: { options?: { folder?: string } } } | undefined };
    }).internalPlugins;
    return internal?.getPluginById?.("templates")?.instance?.options?.folder?.trim() || "Templates";
  }

  /** The folders skipped when templates are excluded. */
  templateFolders(): string[] {
    const plugins = (this.app as unknown as { internalPlugins?: { getPluginById?: (id: string) => { instance?: { options?: { folder?: string } } } | undefined } }).internalPlugins;
    return skippedTemplateFolders(this.projectTemplatePath(), [plugins?.getPluginById?.("templates")?.instance?.options?.folder, templaterFolder(this.app)]);
  }

  /** Whether a note is in one of the folders you've left out of Praxis (0.9). */
  private isLeftOut(path: string): boolean {
    return isInFolder(path, this.settings.excludeFolders);
  }

  /** The one note Quick Task puts tasks in, or "" for daily notes (0.9). */
  private tasksNotePath(): string {
    return this.settings.tasksGoTo === "note" ? notePath(this.settings.tasksNote) : "";
  }

  /** The one note chosen in the settings for new tasks. Made if needed. */
  private async tasksNoteFile(): Promise<TFile> {
    const path = this.tasksNotePath();
    const file = this.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) return file;
    if (path.includes("/")) await ensureFolder(this.app, path.slice(0, path.lastIndexOf("/")));
    return this.app.vault.create(path, "");
  }

  /** Keeps the settings pointing at notes and folders that are renamed or moved in Obsidian (0.9). */
  private followRename(from: string, to: string): void {
    const st = this.settings;
    const before = JSON.stringify(st);
    const now = (path: string) => movedPath(path, from, to);
    const template = this.projectTemplatePath();
    const movedTemplate = now(template);
    // Also when the box is empty, which stands for the usual place; but not for a template that was never made.
    if (movedTemplate !== template && this.app.vault.getAbstractFileByPath(movedTemplate) instanceof TFile) st.projectTemplate = movedTemplate.replace(/\.md$/i, "");
    st.projectFolder = now(st.projectFolder);
    st.excludeFolders = st.excludeFolders.map(now);
    if (st.tasksNote) st.tasksNote = now(notePath(st.tasksNote)).replace(/\.md$/i, "");
    const folder = praxisFolder();
    if (now(folder) !== folder) this.usePraxisFolder(now(folder));
    if (JSON.stringify(st) === before) return;
    void this.saveSettings();
    this.index.scheduleRebuild();
  }

  /** Uses another Praxis folder from now on, remembering the last few for tasks still arriving there. */
  private usePraxisFolder(folder: string): void {
    const st = this.settings;
    st.praxisFoldersBefore = [praxisFolder(), ...st.praxisFoldersBefore].filter((f, i, all) => f !== folder && all.indexOf(f) === i).slice(0, 3);
    st.praxisFolder = folder;
    setPraxisFolder(folder, st.praxisFoldersBefore);
  }

  /** Takes on the Praxis folder another device has moved to, when this device's settings missed it (0.9). */
  async adoptFolder(): Promise<void> {
    const folder = await folderFromOtherDevice(this.app);
    if (!folder || folder === praxisFolder()) return;
    this.usePraxisFolder(folder);
    await this.saveSettings();
    new Notice(`Praxis: using the folder ${folder}, as on your other device.`);
  }

  /**
   * Changes the Praxis folder's name or place (0.9). What's in it moves only once you've said yes.
   * Returns whether the folder changed.
   */
  async changePraxisFolder(typed: string): Promise<boolean> {
    const to = cleanFolder(typed) || DEFAULT_FOLDER;
    const from = praxisFolder();
    if (to === from) return false;
    const there = this.app.vault.getAbstractFileByPath(to);
    const problem = folderProblem(to) ?? (there instanceof TFile ? "There's a note or file with that name." : undefined);
    if (problem) {
      new Notice(`Praxis: ${problem}`);
      return false;
    }
    const items = praxisItems(this.app, from);
    if (items.length) {
      const phone = this.settings.phoneReminders
        ? ` Then open Praxis Companion on your phone and set its Praxis folder to ${to} too. That needs Companion 0.2.1 or later: an older one only looks in ${DEFAULT_FOLDER}, so your reminders there would stop updating.`
        : "";
      const ok = await confirmModal(
        this.app,
        "Move the Praxis folder?",
        `Praxis moves its own things (${listed(items)}) from ${from} to ${to}. Any notes of yours in ${from} stay where they are.${phone}`,
        "Move",
        false,
      );
      if (!ok) return false;
    }
    this.usePraxisFolder(to);
    await this.saveSettings();
    try {
      await movePraxisItems(this.app, from, to);
      new Notice(`Praxis: its folder is now ${to}.`);
    } catch (e) {
      console.error("Praxis: couldn't move everything to the new folder", e);
      new Notice(`Praxis: not everything could be moved from ${from} to ${to}. You can move the rest yourself in Obsidian.`, 10000);
    }
    void this.reminders.writePhoneFile(true);
    this.index.scheduleRebuild();
    return true;
  }

  private isTemplate(path: string): boolean {
    return this.settings.excludeTemplates && isInFolder(path, this.templateFolders());
  }

  projectTemplatePath(): string {
    return normalizePath(projectTemplatePath(this.settings.projectTemplate, this.templatesFolder()));
  }

  /** Opens the project template, making it first if it doesn't exist. */
  async openProjectTemplate(): Promise<void> {
    const path = this.projectTemplatePath();
    const made = this.app.vault.getAbstractFileByPath(path);
    let file: TFile;
    if (made instanceof TFile) file = made;
    else {
      const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
      if (dir && !this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
      file = await this.app.vault.create(path, defaultProjectTemplate(this.settings.planHeading));
      new Notice(`Praxis: made ${path}. New projects will start from it.`);
    }
    await this.app.workspace.getLeaf("tab").openFile(file);
  }

  /** Opens the New project window; the note is created and opened when you confirm. */
  newProject(preset: { short?: string; title?: string } = {}): void {
    new NewProjectModal(
      this.app,
      this.index.model,
      todayISO(),
      (title) => this.projectPath(title),
      async (p) => {
        let path = this.projectPath(p.title);
        for (let i = 2; this.app.vault.getAbstractFileByPath(path); i++) path = path.replace(/( \d+)?\.md$/, ` ${i}.md`);
        const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
        if (dir && !this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
        const template = this.app.vault.getAbstractFileByPath(this.projectTemplatePath());
        let file: TFile;
        if (template instanceof TFile) {
          const text = fillProjectTemplate(await this.app.vault.read(template), p, (f) => dayOf().format(f));
          file = await this.app.vault.create(path, text);
          // The properties come from the New project window, whatever the template says.
          await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
            addProjectTag(fm, this.settings.projectTag || undefined);
            const set = (name: string, value: string | undefined) => {
              const key = Object.keys(fm).find((k) => k.toLowerCase() === name) ?? name;
              if (value) fm[key] = value;
              else if (fm[key] === null || fm[key] === "") delete fm[key];
            };
            set("title", p.title);
            set("short", p.short);
            set("status", p.status);
            set("colour", p.colour);
            set("group", p.group);
            set("icon", p.icon);
            set("stamp", p.stamp);
            set("deadline", p.deadline);
            set("description", p.description);
          });
        } else file = await this.app.vault.create(path, projectNoteContent(p, this.settings.planHeading, this.settings.projectTag || undefined));
        await this.app.workspace.getLeaf("tab").openFile(file);
        new Notice(`Praxis: created ${p.title} (+${p.short})`);
      },
      preset,
    ).open();
  }

  /** Asks about +names in a line that no project answers to (one at a time, once per session). */
  checkUnknownShorts(lineText: string): void {
    if (!this.index.ready) return;
    const names = unknownShorts(lineText, this.index.model, this.settings.ignoredShorts).filter(
      (n) => !this.askedShorts.has(n.toLowerCase()),
    );
    if (!names.length) return;
    const short = names[0];
    this.askedShorts.add(short.toLowerCase());
    new UnknownShortModal(this.app, short, this.index.model, {
      addToProject: async (path, name) => {
        const file = this.app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile)) return;
        await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => addShort(fm, name));
        const p = this.index.model.projects.get(path);
        new Notice(`Praxis: +${name} now points to ${p ? displayName(p) : file.basename}`);
      },
      createProject: (name) => this.newProject({ short: name }),
      ignore: (name) => {
        if (!this.settings.ignoredShorts.includes(name.toLowerCase())) this.settings.ignoredShorts.push(name.toLowerCase());
        void this.saveSettings();
      },
    }).open();
  }

  /**
   * Writes a new date, time or deadline into a task's line. For a repeating task it asks
   * whether the change is for this occurrence only, this and following, or all.
   */
  async reschedule(task: IndexedTask, patch: TaskPatch, occurrence?: string): Promise<void> {
    const ghost = this.laterOccurrence(task, occurrence);
    const at = ghost ?? (task.repeat ? primaryDate(task) : undefined);
    if (!at) {
      await replaceTaskLine(this.app, task, (line) => [updateTaskLine(line, patch)]);
      return;
    }
    const scope = await askRepeatScope(this.app, "change", !ghost);
    if (!scope) return;
    if (scope === "all" && !ghost) {
      await replaceTaskLine(this.app, task, (line) => editOccurrence(line, at, patch, "all"));
      return;
    }
    await this.changeOccurrence(task, (line) => editOccurrence(line, at, patch, scope), scope, undefined, "moved");
  }

  /** The search window: every task in the vault, by its text. */
  /** Puts copied tasks on the clipboard and says how many (0.8.10). */
  async copyTasks(out: Copied): Promise<void> {
    if (!out.count) {
      this.toast.show({ text: "No tasks to copy" }, undefined, 2500);
      return;
    }
    try {
      await navigator.clipboard.writeText(out.text);
      this.toast.show({ text: `Copied ${out.count} ${out.count === 1 ? "task" : "tasks"}` }, undefined, 2500);
    } catch {
      this.toast.show({ text: "Couldn't copy to the clipboard" });
    }
  }

  searchTasks(text = ""): void {
    new SearchModal(this, text).open();
  }

  /** Quick add with a date (and time) already chosen on the calendar. */
  /**
   * 0.8.7: the phone app's files moved into the Praxis folder. The note is written there from now on;
   * the old generated note is removed only when you say so (to Obsidian's trash).
   */
  private async movePhoneFiles(): Promise<void> {
    const st = this.settings;
    if (st.phoneFile === DEFAULT_SETTINGS.phoneFile) return;
    st.phoneFile = DEFAULT_SETTINGS.phoneFile;
    if (st.phoneReminders && !st.phoneWriter) st.phoneWriter = this.reminders.deviceId();
    await this.saveSettings();
    void this.reminders.writePhoneFile();
    const old = this.app.vault.getAbstractFileByPath(OLD_PHONE_NOTE);
    if (!(old instanceof TFile) || !isGeneratedPhoneNote(await this.app.vault.read(old))) return;
    const ok = await confirmModal(
      this.app,
      "The phone app's files have moved",
      `Praxis now keeps them in the folder ${praxisFolder()}. Delete the old note "${OLD_PHONE_NOTE}"? It goes where Obsidian puts deleted files.`,
      "Delete",
      false,
    );
    if (ok) await this.app.fileManager.trashFile(old);
  }

  /**
   * Phones, once (0.9.5): Quick Task can be a button in Obsidian's bottom bar, from any note. A plugin
   * can't put it there, so say how. Nothing is said if it's there already, or Obsidian has no such bar.
   */
  private suggestBottomBar(): void {
    if (!Platform.isPhone || !activeDocument.body.hasClass("has-native-chrome") || this.app.loadLocalStorage(BAR_TIP) === "1") return;
    const bar = navbarCommands(this.app);
    if (!bar) return;
    this.app.saveLocalStorage(BAR_TIP, "1");
    if (bar.includes(`${this.manifest.id}:quick-add`)) return;
    new Notice(`Tip: Quick Task can be a button in Obsidian's bottom bar. ${BAR_STEPS}`, 20_000);
  }

  quickAddAt(preset: Schedule): void {
    this.quickAdd(preset);
  }

  /** Quick add; text fills the box (from the obsidian://praxis-add link). */
  quickAdd(preset?: Schedule, text?: string): void {
    new QuickAddModal(
      this.app,
      this.index.model,
      todayISO(),
      this.settings.linkDates,
      (date) => this.targetsFor(date)[0].path,
      async (line, date, target) => {
        const note = await this.noteFor(line.split("\n")[0], date, target);
        await addLineToNote(this.app, note.file, line, note.heading);
        new Notice(`Praxis: added to ${note.name}`);
        this.checkUnknownShorts(line.split("\n")[0]);
        this.suggestBottomBar();
      },
      preset,
      text,
      {
        list: (date, project) => this.targetsFor(date, project),
        choose: (button, targets, current, pick) => {
          const menu = new Menu();
          for (const t of targets) menu.addItem((i) => i.setTitle(t.menuName).setIcon(TARGET_ICONS[t.kind]).setChecked(t === current).onClick(() => pick(t.kind)));
          showBelow(menu, button);
        },
      },
    ).open();
  }

  /**
   * Ticks or unticks a task in its note; recurring tasks get their next occurrence below.
   * Ticking a later occurrence marks that one only: it's skipped on the repeating line and written below as done.
   */
  async toggle(task: IndexedTask, occurrence?: string): Promise<void> {
    const ghost = this.laterOccurrence(task, occurrence);
    if (ghost) {
      const opts = { today: todayISO(), linkDates: this.settings.linkDates };
      const change = await replaceTaskLine(this.app, task, (line) => completeOccurrence(line, ghost, opts));
      if (!change) return;
      const title = plainTitle(task.title);
      const tick: Tick = { change, time: Date.now(), title, undone: "is open again" };
      this.ticks.push(tick);
      this.toast.show({ title, text: `${humanDate(ghost, Number(todayISO().slice(0, 4)))} marked complete` }, { label: "Undo", run: () => this.ticks.take(tick) && void this.undoTick(tick) });
      return;
    }
    const change = await replaceTaskLine(this.app, task, (line) =>
      toggleTaskLine(line, { today: todayISO(), linkDates: this.settings.linkDates }),
    );
    if (!change) return;
    const completed = !isClosed(parseTaskLine(change.before[0])?.status ?? "todo");
    const tick: Tick = { change, time: Date.now(), title: plainTitle(task.title), undone: completed ? "is open again" : "is complete again" };
    this.ticks.push(tick);
    let text = completed ? "marked complete" : "marked not done";
    // A sequence (0.8.11): the last step ticks the parent; reopening a step reopens it.
    const linked = parentPatchFor(task, completed ? "done" : "todo", this.index.model.byId, todayISO());
    if (linked) {
      const also = await replaceTaskLine(this.app, linked.parent, (line) =>
        toggleTaskLine(line, { today: todayISO(), linkDates: this.settings.linkDates }),
      );
      if (also) {
        tick.also = also;
        text += completed ? ` · ${plainTitle(linked.parent.title)} done too` : ` · ${plainTitle(linked.parent.title)} reopened`;
      }
    }
    // A recurring task's next occurrence is the next task line written (below any note).
    const next = change.after.slice(1).map((l) => parseTaskLine(l)).find((t) => t);
    const nextDate = next?.scheduled?.date ?? next?.deadline?.date;
    if (nextDate) text += ` · next ${humanDate(nextDate, Number(todayISO().slice(0, 4)))}`;
    this.toast.show({ title: tick.title, text }, { label: "Undo", run: () => this.ticks.take(tick) && void this.undoTick(tick) });
  }

  /** Rewrites a task's steps from the edit window (0.8.11); see applyStepEdits. */
  private async writeSteps(task: IndexedTask, parentLine: string, steps: StepEdit[]): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(task.path);
    if (!(file instanceof TFile)) return;
    let done = false;
    await this.app.vault.process(file, (data) => {
      const eol = data.includes("\r\n") ? "\r\n" : "\n";
      const lines = data.split(/\r?\n/);
      let at = task.lineNo;
      if (lines[at] !== parentLine) {
        const found = lines.flatMap((l, i) => (l === parentLine ? [i] : []));
        if (found.length !== 1) return data;
        at = found[0];
      }
      done = true;
      return applyStepEdits(lines, at, steps).join(eol);
    });
    if (!done) new Notice("Praxis: the steps changed meanwhile, so they weren't saved. Try again.");
  }

  /** Puts a ticked line back as it was (and removes a recurring task's next occurrence). */
  async undoTick(tick: Tick): Promise<void> {
    let undone = false;
    for (const change of tick.also ? [tick.also, tick.change] : [tick.change]) {
      const file = this.app.vault.getAbstractFileByPath(change.path);
      if (!(file instanceof TFile)) continue;
      await this.app.vault.process(file, (data) => {
        const reverted = revertText(data, change);
        if (reverted === null) return data;
        if (change === tick.change) undone = true;
        return reverted;
      });
    }
    if (!undone) {
      new Notice(`Praxis: "${tick.title}" was edited since, so it was left as it is.`);
      return;
    }
    this.toast.show({ title: tick.title, text: tick.undone }, undefined, 3000);
  }

  /** A change to one task line from the task menu (0.8.12), with Undo in a message and Ctrl/Cmd+Z. */
  private async patchWithUndo(task: IndexedTask, patch: TaskPatch, message: string): Promise<void> {
    const change = await replaceTaskLine(this.app, task, (line) => [updateTaskLine(line, patch)]);
    if (!change || !change.before.length) return;
    const title = plainTitle(task.title);
    const tick: Tick = { change, time: Date.now(), title, undone: "is as it was" };
    this.ticks.push(tick);
    this.toast.show({ title, text: message }, { label: "Undo", run: () => this.ticks.take(tick) && void this.undoTick(tick) });
  }

  /** Task menu: High, Medium, Low or no priority (0.8.12). */
  async setTaskPriority(task: IndexedTask, priority: 1 | 2 | 3 | null): Promise<void> {
    if ((task.priority ?? null) === priority) return;
    await this.patchWithUndo(task, { priority }, priority ? `priority ${["", "High", "Medium", "Low"][priority]}` : "no priority");
  }

  /** Task menu: the project named at the end of the line, or none (0.8.12). Mentions mid-title stay. */
  async setTaskProject(task: IndexedTask, short: string | null): Promise<void> {
    await this.patchWithUndo(task, { projects: short ? [short] : [] }, short ? `moved to +${short}` : "no project");
  }

  /** Task menu: a copy of the task, open, after it and its subtasks (0.8.12). */
  async duplicateTask(task: IndexedTask): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(task.path);
    if (!(file instanceof TFile)) return;
    let change: LineChange | null = null;
    await this.app.vault.process(file, (data) => {
      const eol = data.includes("\r\n") ? "\r\n" : "\n";
      const lines = data.split(/\r?\n/);
      let at = task.lineNo;
      if (lines[at] !== task.line) {
        const found = lines.flatMap((l, i) => (l === task.line ? [i] : []));
        if (found.length !== 1) return data;
        at = found[0];
      }
      const done = insertDuplicate(lines, at);
      if (!done) return data;
      const next = done.lines.join(eol);
      change = diffLines(task.path, data, next);
      return next;
    });
    if (!change) {
      new Notice("Praxis: the task changed meanwhile, so it wasn't copied.");
      return;
    }
    const title = plainTitle(task.title);
    const tick: Tick = { change, time: Date.now(), title, undone: "copy removed" };
    this.ticks.push(tick);
    this.toast.show({ title, text: "duplicated" }, { label: "Undo", run: () => this.ticks.take(tick) && void this.undoTick(tick) });
  }

  /**
   * Deletes a task's line (and its subtasks, after asking), with a message offering Undo.
   * For a repeating task it asks whether to delete this occurrence, this and following, or all.
   */
  async deleteTask(task: IndexedTask, occurrence?: string): Promise<void> {
    const ghost = this.laterOccurrence(task, occurrence);
    const occ = ghost ?? (task.repeat ? primaryDate(task) : undefined);
    if (occ) {
      const scope = await askRepeatScope(this.app, "delete", !ghost);
      if (!scope) return;
      const kept = scope === "all" ? [] : deleteOccurrence(task.line, occ, scope);
      if (kept.length) {
        await this.changeOccurrence(task, (line) => deleteOccurrence(line, occ, scope), scope, undefined, "deleted");
        return;
      }
    }
    const file = this.app.vault.getAbstractFileByPath(task.path);
    if (!(file instanceof TFile)) return;
    const text = await this.app.vault.read(file);
    const lines = text.split(/\r?\n/);
    const at = lines[task.lineNo] === task.line ? task.lineNo : lines.indexOf(task.line);
    if (at < 0) {
      new Notice("Praxis: the task changed meanwhile, so nothing was deleted.");
      return;
    }
    const extra = subtreeLength(lines, at) - 1;
    const title = plainTitle(task.title);
    if (extra > 0 && !(await confirmModal(this.app, `Delete "${title}"?`, `Its ${extra} indented line${extra === 1 ? "" : "s"} (subtasks) go too.`, "Delete"))) return;
    let result: ReturnType<typeof deleteLines> = null;
    await this.app.vault.process(file, (data) => {
      result = deleteLines(data, task.path, task.lineNo, task.line);
      return result ? result.text : data;
    });
    const done = result as ReturnType<typeof deleteLines>;
    if (!done) {
      new Notice("Praxis: the task changed meanwhile, so nothing was deleted.");
      return;
    }
    const tick: Tick = { change: done.change, time: Date.now(), title, undone: "is back" };
    this.ticks.push(tick);
    this.toast.show({ title, text: done.removed > 1 ? `deleted, with ${done.removed - 1} more line${done.removed === 2 ? "" : "s"}` : "deleted" }, { label: "Undo", run: () => this.ticks.take(tick) && void this.undoTick(tick) });
  }

  filterStore(view: string): FilterStore {
    return {
      model: () => this.index.model,
      getQuery: () => this.settings.viewQueries[view] ?? "",
      setQuery: (q) => {
        this.settings.viewQueries[view] = q;
        void this.saveSettings();
      },
      getPresets: () => this.settings.presets[view] ?? [],
      setPresets: (p) => {
        this.settings.presets[view] = p;
        void this.saveSettings();
      },
    };
  }

  async activateView(type: string): Promise<void> {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(type)[0] ?? null;
    if (!leaf) {
      leaf = workspace.getRightLeaf(false);
      if (!leaf) return;
      await leaf.setViewState({ type, active: true });
    }
    await workspace.revealLeaf(leaf);
  }

  /** Reads every task line in the vault and shows a report. Changes nothing. */
  async checkVault(): Promise<void> {
    const notice = new Notice("Praxis: reading tasks…", 0);
    try {
      const lines: SourceLine[] = [];
      let excluded = 0;
      let templates = 0;
      let leftOut = 0;
      const excludeTag = `#${this.settings.excludeTag}`.toLowerCase();
      for (const file of this.app.vault.getMarkdownFiles()) {
        const cache = this.app.metadataCache.getFileCache(file);
        const items = cache?.listItems?.filter((i) => i.task !== undefined);
        if (!cache || !items?.length) continue;
        if (this.isTemplate(file.path)) {
          templates++;
          continue;
        }
        if (this.isLeftOut(file.path)) {
          leftOut++;
          continue;
        }
        if (this.settings.excludeTag && (getAllTags(cache) ?? []).some((t) => t.toLowerCase() === excludeTag)) {
          excluded++;
          continue;
        }
        const text = await this.app.vault.cachedRead(file);
        const fileLines = text.split(/\r?\n/);
        for (const item of items) {
          const n = item.position.start.line;
          lines.push({ path: file.path, line: n, text: fileLines[n] ?? "" });
        }
      }
      new ReportModal(this.app, analyse(lines), excluded, templates, leftOut).open();
    } finally {
      notice.hide();
    }
  }

  async loadSettings(): Promise<void> {
    const data = (await this.loadData()) as Partial<PraxisSettings> | null;
    this.newcomer = isNewcomer(data, this.app.loadLocalStorage(REMINDER_STORE));
    const saved = data ?? {};
    this.settings = {
      ...DEFAULT_SETTINGS,
      // Nothing saved yet: a new installation follows the system's region. Everyone else keeps what they have.
      ...(data ? {} : NEW_INSTALL_SETTINGS),
      ...saved,
      tasksGoTo: readTasksGoTo(saved),
      projectNotes: true,
      viewQueries: { ...(saved.viewQueries ?? {}) },
      ignoredShorts: [...(saved.ignoredShorts ?? [])],
      timelineStatuses: [...(saved.timelineStatuses ?? DEFAULT_SETTINGS.timelineStatuses)],
      timelineHidden: [...(saved.timelineHidden ?? [])],
      projectOrder: [...(saved.projectOrder ?? [])],
      groupOrder: [...(saved.groupOrder ?? [])],
      excludeFolders: [...(saved.excludeFolders ?? [])],
      praxisFoldersBefore: [...(saved.praxisFoldersBefore ?? [])],
      projectStatuses: (saved.projectStatuses ?? DEFAULT_SETTINGS.projectStatuses).map((st) => ({ ...st, matches: [...st.matches] })),
      presets: { ...(saved.presets ?? {}) },
      calendars: readFeeds(saved.calendars),
    };
    setPraxisFolder(this.settings.praxisFolder, this.settings.praxisFoldersBefore);
  }

  /** Passes the week start, clock and slash-date settings to the date code (0.8.3). */
  applyLocale(): void {
    const st = this.settings;
    // "Automatic" (0.8.11) follows the system's language.
    const sys = systemLocale(navigator.language || "en-GB");
    setLocale({
      weekStart: st.weekStart === "auto" ? sys.weekStart : st.weekStart === 0 ? 0 : st.weekStart === 6 ? 6 : 1,
      clock12: st.clock12 === "auto" ? sys.clock12 : !!st.clock12,
      monthFirst: st.monthFirst === "auto" ? sys.monthFirst : !!st.monthFirst,
    });
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}

/** Which main view a view type is, if any. */
function mainViewOf(type?: string): MainView | undefined {
  return type === VIEW_CALENDAR ? "calendar" : type === VIEW_TIMELINE ? "timeline" : type === VIEW_PROJECTS ? "projects" : undefined;
}
