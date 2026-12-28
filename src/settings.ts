import { setRemindDefaultTime } from "./nl/remindWords";
import { App, ButtonComponent, Modal, Notice, Platform, PluginSettingTab, Setting } from "obsidian";
import { editedSince, findMigrations, kindName, undoMigration } from "./migrate/run";
import { MigrateModal } from "./ui/migrateModal";
import type PraxisPlugin from "./main";
import type { Preset } from "./ui/filterBar";
import type { ListTab } from "./ui/listsView";
import type { CalendarMode } from "./calendar/layout";
import type { TimelineScale } from "./timeline/model";
import { DEFAULT_STATUSES, ProjectStatusDef } from "./model/statuses";
import { agoText } from "./task/phoneWriter";
import { cleanFolder, cleanTag, folderProblem } from "./model/folders";
import { SAMPLE_FOLDER } from "./model/samplePages";
import { DEFAULT_PROJECT_TAG, TEMPLATE_NAME } from "./model/projectTemplate";
import { showHour } from "./task/datetime";
import { DEFAULT_FOLDER, phoneInbox, phoneNote, praxisFolder } from "./task/phoneFiles";
import { PathSuggest } from "./ui/pathSuggest";

export interface PraxisSettings {
  /** Heading in a project's master note where planned tasks are written. */
  planHeading: string;
  /** Notes with this tag are ignored everywhere. */
  excludeTag: string;
  /** Write new dates as [[YYYY-MM-DD]] links, as ITM's "link dates" option does. */
  linkDates: boolean;
  /** Rewrite plain-word dates at the end of a task line when the cursor leaves it (0.7.8). */
  convertOnLeave: boolean;
  /** Show the date hint while typing in notes (0.8). */
  typingHint: boolean;
  /** "Open Praxis Calendar" on Obsidian's New tab screen (0.8). */
  newTabButton: boolean;
  /** The view the calendar starts in: the one used last, or always the same (0.8). */
  calendarOpensIn: "last" | CalendarMode;
  /** Days shown in the Upcoming list. */
  upcomingDays: number;
  /** Folder that retired ITM hub notes are moved to during migration. */
  archiveFolder: string;
  /** The current filter of each view. */
  viewQueries: Record<string, string>;
  /** Saved filters, per view. */
  presets: Record<string, Preset[]>;
  /** Last tab open in the task lists view. */
  listsTab: ListTab;
  /** Where Quick Task and the phone app put tasks: each day's daily note, or always the same note (0.9). */
  tasksGoTo: "daily" | "note";
  /** That note, without ".md". */
  tasksNote: string;
  /** Heading that new tasks go under in that note; empty = end of the note. */
  dailyHeading: string;
  /** Folders whose notes Praxis doesn't read at all (0.9). */
  excludeFolders: string[];
  /** The tag that makes a note a project (0.9). */
  projectTag: string;
  /** Where Praxis keeps its icons, backups and phone files (0.9), and the last few places it did. */
  praxisFolder: string;
  praxisFoldersBefore: string[];
  calendarMode: CalendarMode;
  calendarShowDone: boolean;
  /** The agenda lists overdue tasks above today. */
  agendaShowOverdue: boolean;
  /** The main view used last; the Praxis ribbon icon opens it (0.7.9). */
  lastView: "calendar" | "timeline" | "projects";
  /** Sections of the agenda's side panel folded away ("overdue", "deadlines") (0.7.9). */
  agendaRailFolded: string[];
  /** Desktop agenda (0.7.12): the date picker column (left) and the overdue and deadlines column
   * (right) shown or hidden by their pills; null until a pill is clicked (shown from 1000px wide). */
  agendaShowPicker: boolean | null;
  agendaShowSide: boolean | null;
  /** The same two choices for narrow windows (0.8.3): one centred column, sides off by default. */
  agendaNarrowPicker: boolean;
  agendaNarrowSide: boolean;
  /** Locale (0.8.3): the week starts on Monday (1) or Sunday (0); 12-hour times; "11/12" read month first. */
  /** 0.8.11: "auto" follows the system's language; 6 is Saturday. */
  weekStart: 0 | 1 | 6 | "auto";
  clock12: boolean | "auto";
  monthFirst: boolean | "auto";
  /** Reminders (0.8.4): shown at all; the time for date-only tasks; an automatic reminder (minutes
   * before every timed task, 0 = at its start, null = none); system notifications; cards in Obsidian. */
  remindersOn: boolean;
  remindTime: string;
  remindAuto: number | null;
  remindSystem: boolean;
  remindInApp: boolean;
  /** Keep a note of the next 60 days of reminders for the phone app, and where. */
  phoneReminders: boolean;
  /** Before 0.8.7 the note's path; now always this (kept to notice the move). See praxisFolder. */
  phoneFile: string;
  /** The device that writes the reminders note (0.8.7); "" for any. */
  phoneWriter: string;
  /** Bring in tasks added and ticked off in the phone app (0.8.6). */
  phoneInbox: boolean;
  /** Hours shown without scrolling in the day and week views. */
  dayStart: number;
  dayEnd: number;
  /** Days shown in the calendar's agenda. */
  agendaDays: number;
  /** Repeats, tags and the source note always shown in the agenda, not only on hover (0.8.16). */
  agendaDetails: boolean;
  /** Short names you've asked never to be asked about (lower case). */
  ignoredShorts: string[];
  /** Folder for new project notes; empty = Obsidian's default location for new notes. */
  projectFolder: string;
  /** File name for new project notes; {title} is replaced by the title. */
  projectFileName: string;
  /** Upcoming tasks shown on each closed project card. */
  cardTasks: number;
  timelineScale: TimelineScale;
  /** Timeline zoom, in pixels per day. */
  timelineDayWidth: number;
  timelineShowDone: boolean;
  /** Project statuses shown on the timeline. */
  /** Project status ids shown on the timeline. */
  timelineStatuses: string[];
  /** Your project statuses, in order. */
  projectStatuses: ProjectStatusDef[];
  /** Your order of projects (note paths), set by dragging; others follow alphabetically. */
  projectOrder: string[];
  /** Note used as the template for new projects; empty = "Praxis project" in the templates folder. */
  projectTemplate: string;
  /** How the project list and timeline group projects: by status, or by their `group` property. */
  groupProjectsBy: "status" | "group";
  /** The project list zoomed out: icons and names only, by project group (0.8.17). */
  projectsOverview: boolean;
  /** Leave notes in the templates folders out of Praxis (0.8.17); see skippedTemplateFolders. */
  excludeTemplates: boolean;
  /** Project groups in the order you dragged them into. */
  groupOrder: string[];
  /** Projects (by path) ticked off on the timeline. */
  timelineHidden: string[];
  /** A row at the top of the timeline for tasks with no project (0.8.18). */
  timelineLoose: boolean;
}

export const DEFAULT_SETTINGS: PraxisSettings = {
  planHeading: "Plan",
  excludeTag: "no-task",
  linkDates: false,
  convertOnLeave: true,
  typingHint: true,
  newTabButton: true,
  calendarOpensIn: "last",
  upcomingDays: 7,
  archiveFolder: "",
  viewQueries: {},
  presets: {},
  listsTab: "today",
  tasksGoTo: "daily",
  tasksNote: "",
  dailyHeading: "",
  excludeFolders: [],
  projectTag: DEFAULT_PROJECT_TAG,
  praxisFolder: DEFAULT_FOLDER,
  praxisFoldersBefore: [],
  calendarMode: "week",
  calendarShowDone: true,
  agendaShowOverdue: false,
  lastView: "calendar",
  agendaRailFolded: [],
  agendaShowPicker: null,
  agendaShowSide: null,
  agendaNarrowPicker: false,
  agendaNarrowSide: false,
  weekStart: 1,
  clock12: false,
  monthFirst: false,
  remindersOn: true,
  remindTime: "09:00",
  remindAuto: null,
  remindSystem: true,
  remindInApp: true,
  phoneReminders: false,
  phoneFile: "Praxis/reminders.md",
  phoneWriter: "",
  phoneInbox: true,
  dayStart: 8,
  dayEnd: 18,
  agendaDays: 14,
  agendaDetails: false,
  ignoredShorts: [],
  projectFolder: "",
  projectFileName: "(Project) {title}",
  cardTasks: 2,
  timelineScale: "week",
  timelineDayWidth: 16,
  timelineShowDone: true,
  timelineStatuses: ["doing", "todo", "waiting"],
  timelineHidden: [],
  timelineLoose: true,
  projectStatuses: DEFAULT_STATUSES.map((s) => ({ ...s, matches: [...s.matches] })),
  projectOrder: [],
  projectTemplate: "",
  groupProjectsBy: "status",
  projectsOverview: false,
  excludeTemplates: true,
  groupOrder: [],
};

/** What a new installation has instead: the week, clock and dates of the person's own region (0.9). */
export const NEW_INSTALL_SETTINGS: Partial<PraxisSettings> = { weekStart: "auto", clock12: "auto", monthFirst: "auto" };

export type SettingsTabId = "general" | "tasks" | "calendar" | "projects" | "maintenance";

const TABS: [SettingsTabId, string][] = [
  ["general", "General"],
  ["tasks", "Tasks and dates"],
  ["calendar", "Calendar"],
  ["projects", "Projects"],
  ["maintenance", "Maintenance"],
];

/** "A", "A and B", "A, B and C". */
export function listed(names: string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export class PraxisSettingTab extends PluginSettingTab {
  /** The tab showing (0.8: the settings are split by topic). */
  private tab: SettingsTabId = "general";

  constructor(app: App, private plugin: PraxisPlugin) {
    super(app, plugin);
  }

  display(): void {
    const root = this.containerEl;
    root.empty();
    root.addClass("praxis-settings");
    const strip = root.createDiv({ cls: "praxis-settings-tabs", attr: { role: "tablist" } });
    for (const [id, label] of TABS) {
      const b = strip.createEl("button", { cls: "praxis-settings-tab", text: label, attr: { type: "button", role: "tab", "data-tab": id, "aria-selected": String(id === this.tab) } });
      if (id === this.tab) b.addClass("is-active");
      b.addEventListener("click", () => {
        this.tab = id;
        this.display();
      });
    }
    const containerEl = root.createDiv({ cls: "praxis-settings-body", attr: { role: "tabpanel", "data-tab": this.tab } });
    switch (this.tab) {
      case "general":
        return this.general(containerEl);
      case "tasks":
        return this.tasks(containerEl);
      case "calendar":
        return this.calendar(containerEl);
      case "projects":
        return this.projects(containerEl);
      case "maintenance":
        return this.maintenance(containerEl);
    }
  }

  private general(containerEl: HTMLElement): void {
    new Setting(containerEl)
      .setName("New to Praxis?")
      .setDesc(`Adds a sample project, a note with tasks and a page of queries to a folder called ${SAMPLE_FOLDER}. Nothing you have is changed.`)
      .addButton((b) => b.setButtonText("Add sample pages").onClick(() => this.plugin.addSamplePages()));
    new Setting(containerEl)
      .setName("Excluded tag")
      .setDesc("Notes with this tag are ignored. Without the #.")
      .addText((t) =>
        t.setValue(this.plugin.settings.excludeTag).onChange(async (v) => {
          this.plugin.settings.excludeTag = v.trim().replace(/^#/, "");
          await this.plugin.saveSettings();
          this.plugin.index.scheduleRebuild();
        }),
      );
    this.leftOutSetting(containerEl);
    this.tasksNoteSetting(containerEl);
    new Setting(containerEl)
      .setName("Heading for new tasks")
      .setDesc("Quick Task puts tasks under this heading in the note. Empty: at the end.")
      .addText((t) =>
        t.setPlaceholder("e.g. Tasks").setValue(this.plugin.settings.dailyHeading).onChange(async (v) => {
          this.plugin.settings.dailyHeading = v.trim().replace(/^#+\s*/, "");
          await this.plugin.saveSettings();
        }),
      );
    new Setting(containerEl)
      .setName("Upcoming days")
      .setDesc("Days ahead in the Upcoming list.")
      .addText((t) =>
        t.setValue(String(this.plugin.settings.upcomingDays)).onChange(async (v) => {
          const n = Number(v);
          if (Number.isInteger(n) && n > 0 && n <= 365) {
            this.plugin.settings.upcomingDays = n;
            await this.plugin.saveSettings();
            this.plugin.index.trigger("changed");
          }
        }),
      );
    new Setting(containerEl)
      .setName("Calendar button on new tabs")
      .setDesc("Show \"Open Praxis Calendar\" on Obsidian's New tab screen.")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.newTabButton).onChange(async (v) => {
          this.plugin.settings.newTabButton = v;
          await this.plugin.saveSettings();
          this.plugin.refreshNewTabs();
        }),
      );
    this.folderSetting(containerEl);
  }

  /** Folders Praxis doesn't read (0.9): one line each, with a box to add another. */
  private leftOutSetting(containerEl: HTMLElement): void {
    const st = this.plugin.settings;
    const save = async () => {
      await this.plugin.saveSettings();
      this.plugin.index.scheduleRebuild();
      this.display();
    };
    const add = async (typed: string) => {
      const folder = cleanFolder(typed);
      if (!folder || st.excludeFolders.includes(folder)) return;
      const problem = folderProblem(folder);
      if (problem) {
        new Notice(`Praxis: ${problem}`);
        return;
      }
      st.excludeFolders = [...st.excludeFolders, folder].sort((a, b) => a.localeCompare(b));
      await save();
    };
    let typed = "";
    new Setting(containerEl)
      .setName("Folders to leave out")
      .setDesc("Tasks and projects in these folders don't show anywhere in Praxis, and don't remind you.")
      .addText((t) => {
        t.setPlaceholder("e.g. Archive").onChange((v) => (typed = v));
        new PathSuggest(this.app, t.inputEl, "folder", (path) => void add(path));
      })
      .addButton((b) => b.setButtonText("Add").onClick(() => add(typed)));
    if (!st.excludeFolders.length) return;
    const list = containerEl.createDiv({ cls: "praxis-setting-list" });
    for (const folder of st.excludeFolders) {
      const row = list.createDiv({ cls: "praxis-setting-list-row" });
      row.createSpan({ text: folder });
      row.createEl("button", { text: "Remove", attr: { type: "button", "aria-label": `Stop leaving out ${folder}` } }).addEventListener("click", () => {
        st.excludeFolders = st.excludeFolders.filter((f) => f !== folder);
        void save();
      });
    }
  }

  /** Daily notes, or one note for everything (0.9). */
  private tasksNoteSetting(containerEl: HTMLElement): void {
    const st = this.plugin.settings;
    const setNote = async (v: string) => {
      st.tasksNote = cleanFolder(v).replace(/\.md$/i, "");
      await this.plugin.saveSettings();
    };
    const setting = new Setting(containerEl)
      .setName("Where Quick Task puts tasks")
      .setDesc(
        st.tasksGoTo === "note"
          ? "Every new task goes in this note, whatever its date. It's made when it's first needed. Tasks from the phone app go there too."
          : "Each task goes in the daily note for its date, or today's if it has none. Tasks from the phone app go in the note of the day you added them.",
      )
      .addDropdown((d) =>
        d
          .addOption("daily", "Daily notes")
          .addOption("note", "One note")
          .setValue(st.tasksGoTo)
          .onChange(async (v) => {
            st.tasksGoTo = v === "note" ? "note" : "daily";
            if (st.tasksGoTo === "note" && !st.tasksNote) st.tasksNote = "Tasks";
            await this.plugin.saveSettings();
            this.display();
          }),
      );
    if (st.tasksGoTo === "note") {
      setting.addText((t) => {
        t.setPlaceholder("e.g. Tasks").setValue(st.tasksNote).onChange(setNote);
        new PathSuggest(this.app, t.inputEl, "note", (path) => void setNote(path));
      });
    }
  }

  /** The Praxis folder (0.9). Nothing moves until Move is pressed and confirmed. */
  private folderSetting(containerEl: HTMLElement): void {
    let typed = praxisFolder();
    new Setting(containerEl)
      .setName("Praxis folder")
      .setDesc("Where Praxis keeps project icons, backups and the phone app's files. Type another name or place, such as Tools/Praxis, then press Move.")
      .addText((t) => {
        t.setPlaceholder(DEFAULT_FOLDER).setValue(typed).onChange((v) => (typed = v));
        new PathSuggest(this.app, t.inputEl, "folder", (path) => (typed = path));
      })
      .addButton((b) =>
        b.setButtonText("Move…").onClick(async () => {
          if (await this.plugin.changePraxisFolder(typed)) this.display();
        }),
      );
  }

  private tasks(containerEl: HTMLElement): void {
    new Setting(containerEl)
      .setName("Plan heading")
      .setDesc("New tasks for a project go under this heading in its note.")
      .addText((t) =>
        t.setValue(this.plugin.settings.planHeading).onChange(async (v) => {
          this.plugin.settings.planHeading = v.trim().replace(/^#+\s*/, "") || DEFAULT_SETTINGS.planHeading;
          await this.plugin.saveSettings();
          this.plugin.index.scheduleRebuild();
        }),
      );
    new Setting(containerEl)
      .setName("Link dates")
      .setDesc("Write new dates as links to daily notes, e.g. [[2026-11-03]].")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.linkDates).onChange(async (v) => {
          this.plugin.settings.linkDates = v;
          await this.plugin.saveSettings();
        }),
      );
    new Setting(containerEl)
      .setName("Date hints while typing")
      .setDesc("In notes, show how a date typed in plain words will be written (Tab accepts it), and the fill-in strip for repeats, spans and reminders.")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.typingHint).onChange(async (v) => {
          this.plugin.settings.typingHint = v;
          await this.plugin.saveSettings();
        }),
      );
    new Setting(containerEl)
      .setName("Convert dates when leaving a line")
      .setDesc("When you move off a task line, dates typed in plain words at its end are written the Praxis way, as if you'd pressed Tab on the hint. Escape on the hint keeps that line as typed.")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.convertOnLeave).onChange(async (v) => {
          this.plugin.settings.convertOnLeave = v;
          await this.plugin.saveSettings();
        }),
      );
    this.reminderSettings(containerEl);
    this.localeSettings(containerEl);
  }

  private reminderSettings(containerEl: HTMLElement): void {
    const st = this.plugin.settings;
    new Setting(containerEl).setName("Reminders").setHeading();
    new Setting(containerEl)
      .setName("Show reminders")
      .setDesc("Add one to a task with \"remind me 15 minutes before\", \"remind 8:30\" or \"remind tomorrow 9am\". Reminders only go off while Obsidian is open.")
      .addToggle((t) =>
        t.setValue(st.remindersOn).onChange(async (v) => {
          st.remindersOn = v;
          await this.plugin.saveSettings();
        }),
      );
    new Setting(containerEl)
      .setName("Time for date-only tasks")
      .setDesc("When \"1 day before\" or \"at start\" goes off for a task with no time, and \"remind me Monday\" with no time. 24-hour, e.g. 09:00.")
      .addText((t) =>
        t.setPlaceholder("09:00").setValue(st.remindTime).onChange(async (v) => {
          const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
          if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return;
          st.remindTime = `${m[1].padStart(2, "0")}:${m[2]}`;
          setRemindDefaultTime(st.remindTime);
          await this.plugin.saveSettings();
        }),
      );
    new Setting(containerEl)
      .setName("Remind about every timed task")
      .setDesc("A reminder for tasks with a time and no reminder of their own.")
      .addDropdown((d) => {
        d.addOption("", "No");
        d.addOption("0", "When it starts");
        for (const [m, label] of [[5, "5 minutes before"], [10, "10 minutes before"], [15, "15 minutes before"], [30, "30 minutes before"], [60, "1 hour before"]] as [number, string][]) d.addOption(String(m), label);
        d.setValue(st.remindAuto == null ? "" : String(st.remindAuto)).onChange(async (v) => {
          st.remindAuto = v === "" ? null : Number(v);
          await this.plugin.saveSettings();
        });
      });
    if (!Platform.isMobile) {
      new Setting(containerEl)
        .setName("Use system notifications")
        .setDesc("Show reminders as your computer's own notifications. Check that notifications for Obsidian are allowed in your system settings.")
        .addToggle((t) =>
          t.setValue(st.remindSystem).onChange(async (v) => {
            st.remindSystem = v;
            await this.plugin.saveSettings();
          }),
        )
        .addButton((b) => b.setButtonText("Test").onClick(() => this.plugin.reminders.test()));
      new Setting(containerEl)
        .setName("Also show them inside Obsidian")
        .setDesc("A card at the bottom right with Open, Snooze and Done.")
        .addToggle((t) =>
          t.setValue(st.remindInApp).onChange(async (v) => {
            st.remindInApp = v;
            await this.plugin.saveSettings();
          }),
        );
    }
    new Setting(containerEl).setName("Phone app").setHeading();
    const here = this.plugin.reminders.writesHere();
    const note = new Setting(containerEl)
      .setName("Reminders note for the phone app")
      .setDesc(`Keep ${phoneNote()} with your reminders for the next 60 days, your projects, these settings and the results of your home-screen lists, for the Praxis Companion app on Android. Only one device writes it. To keep the Praxis folder out of search and the graph, add it to Settings → Files and links → Excluded files; it still syncs.`)
      .addToggle((t) =>
        t.setValue(st.phoneReminders && here).onChange(async (v) => {
          st.phoneReminders = v;
          st.phoneWriter = v ? this.plugin.reminders.deviceId() : "";
          await this.plugin.saveSettings();
          if (v) void this.plugin.reminders.writePhoneFile();
          this.display();
        }),
      );
    // 0.8.9: who writes it, and when it last did. Another device with Obsidian open takes over if
    // the writer stops for an hour, so moving between computers needs nothing from you.
    if (st.phoneReminders) {
      const status = note.descEl.createDiv({ cls: "praxis-setting-status" });
      void this.plugin.reminders.noteWriter().then((w) => {
        const ago = w ? agoText(this.plugin.reminders.now().getTime() - w.at) : "";
        status.setText(
          here
            ? `Written on this device${ago ? `, last ${ago}` : ""}. If it's off for an hour, another device with Obsidian open takes over.`
            : `Written by another device${ago ? `, last ${ago}` : ""}. This device takes over if that one stops for an hour.`,
        );
      });
    }
    if (st.phoneReminders && !here) {
      note.addButton((b) =>
        b.setButtonText("Write it here").onClick(async () => {
          st.phoneWriter = this.plugin.reminders.deviceId();
          await this.plugin.saveSettings();
          void this.plugin.reminders.writePhoneFile();
          this.display();
        }),
      );
    }
    new Setting(containerEl)
      .setName("Bring in tasks from the phone app")
      .setDesc(`Tasks added in the app go where Quick Task puts them, and tasks ticked off there are ticked here. The app leaves them in ${phoneInbox()} until then.`)
      .addToggle((t) =>
        t.setValue(st.phoneInbox).onChange(async (v) => {
          st.phoneInbox = v;
          await this.plugin.saveSettings();
          if (v) void this.plugin.phoneInbox.run();
        }),
      );
  }

  private localeSettings(containerEl: HTMLElement): void {
    new Setting(containerEl).setName("Your region").setHeading();
    containerEl.createDiv({ cls: "setting-item-description praxis-setting-status", text: "Automatic follows your system's language." });
    const apply = async () => {
      this.plugin.applyLocale();
      await this.plugin.saveSettings();
      this.plugin.index.trigger("changed");
    };
    new Setting(containerEl)
      .setName("Week starts on")
      .setDesc("For the calendar, the timeline and words like \"next week\".")
      .addDropdown((d) =>
        d
          .addOption("auto", "Automatic")
          .addOption("1", "Monday")
          .addOption("0", "Sunday")
          .addOption("6", "Saturday")
          .setValue(String(this.plugin.settings.weekStart))
          .onChange(async (v) => {
            this.plugin.settings.weekStart = v === "auto" ? "auto" : v === "0" ? 0 : v === "6" ? 6 : 1;
            await apply();
          }),
      );
    new Setting(containerEl)
      .setName("Time format")
      .setDesc("How times are shown. Notes always keep 24-hour times, such as 14:30.")
      .addDropdown((d) =>
        d
          .addOption("auto", "Automatic")
          .addOption("24", "24-hour (14:30)")
          .addOption("12", "12-hour (2:30 pm)")
          .setValue(this.plugin.settings.clock12 === "auto" ? "auto" : this.plugin.settings.clock12 ? "12" : "24")
          .onChange(async (v) => {
            this.plugin.settings.clock12 = v === "auto" ? "auto" : v === "12";
            await apply();
          }),
      );
    new Setting(containerEl)
      .setName("Typed dates like 11/12")
      .setDesc("Which number is the day when you type a date with a slash.")
      .addDropdown((d) =>
        d
          .addOption("auto", "Automatic")
          .addOption("dm", "Day first: 11 December")
          .addOption("md", "Month first: 12 November")
          .setValue(this.plugin.settings.monthFirst === "auto" ? "auto" : this.plugin.settings.monthFirst ? "md" : "dm")
          .onChange(async (v) => {
            this.plugin.settings.monthFirst = v === "auto" ? "auto" : v === "md";
            await apply();
          }),
      );
  }

  private calendar(containerEl: HTMLElement): void {
    new Setting(containerEl)
      .setName("Calendar opens in")
      .setDesc("The view the calendar starts in.")
      .addDropdown((d) => {
        d.addOption("last", "The view used last");
        for (const [k, label] of [["day", "Day"], ["week", "Week"], ["month", "Month"], ["agenda", "Agenda"]]) d.addOption(k, label);
        d.setValue(this.plugin.settings.calendarOpensIn).onChange(async (v) => {
          this.plugin.settings.calendarOpensIn = v as PraxisSettings["calendarOpensIn"];
          await this.plugin.saveSettings();
        });
      });
    const hourSetting = (name: string, desc: string, key: "dayStart" | "dayEnd") =>
      new Setting(containerEl)
        .setName(name)
        .setDesc(desc)
        .addDropdown((d) => {
          for (let h = 0; h <= 24; h++) d.addOption(String(h), showHour(h));
          d.setValue(String(this.plugin.settings[key])).onChange(async (v) => {
            const n = Number(v);
            const other = key === "dayStart" ? this.plugin.settings.dayEnd : this.plugin.settings.dayStart;
            if (key === "dayStart" ? n >= other : n <= other) return;
            this.plugin.settings[key] = n;
            await this.plugin.saveSettings();
            this.plugin.index.trigger("changed");
          });
        });
    hourSetting("Calendar day starts", "Day and week views open at this hour…", "dayStart");
    hourSetting("Calendar day ends", "…and show up to this one.", "dayEnd");
    new Setting(containerEl)
      .setName("Agenda days")
      .setDesc("Days shown in the calendar's agenda.")
      .addText((t) =>
        t.setValue(String(this.plugin.settings.agendaDays)).onChange(async (v) => {
          const n = Number(v);
          if (Number.isInteger(n) && n > 0 && n <= 120) {
            this.plugin.settings.agendaDays = n;
            await this.plugin.saveSettings();
            this.plugin.index.trigger("changed");
          }
        }),
      );
    new Setting(containerEl)
      .setName("Always show details in the agenda")
      .setDesc("Repeats, tags and the source note. Off: they show when you point at a task. Phones always show them.")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.agendaDetails).onChange(async (v) => {
          this.plugin.settings.agendaDetails = v;
          await this.plugin.saveSettings();
          this.plugin.index.trigger("changed");
        }),
      );
    new Setting(containerEl)
      .setName("Agenda side columns")
      .setDesc("Forget the Show/Hide choices for the date picker and the overdue column, so they follow the window's width again.")
      .addButton((b) =>
        b.setButtonText("Reset").onClick(async () => {
          this.plugin.settings.agendaShowPicker = null;
          this.plugin.settings.agendaShowSide = null;
          this.plugin.settings.agendaNarrowPicker = false;
          this.plugin.settings.agendaNarrowSide = false;
          await this.plugin.saveSettings();
          this.plugin.index.trigger("changed");
          new Notice("Praxis: the agenda's columns follow the window's width again.");
        }),
      );
  }

  private projects(containerEl: HTMLElement): void {
    new Setting(containerEl)
      .setName("Project tag")
      .setDesc("A note with this tag in its properties is a project. Without the #. Changing it doesn't retag the notes you have: until you do, they stop showing as projects.")
      .addText((t) =>
        t.setPlaceholder(DEFAULT_PROJECT_TAG).setValue(this.plugin.settings.projectTag).onChange(async (v) => {
          this.plugin.settings.projectTag = cleanTag(v) || DEFAULT_PROJECT_TAG;
          await this.plugin.saveSettings();
          this.plugin.index.scheduleRebuild();
        }),
      );
    new Setting(containerEl)
      .setName("Project statuses")
      .setDesc(`${this.plugin.settings.projectStatuses.map((s) => s.name).join(", ")}.`)
      .addButton((b) => b.setButtonText("Edit…").onClick(() => this.plugin.editStatuses()));
    new Setting(containerEl)
      .setName("Tasks shown on each project card")
      .setDesc("Upcoming tasks shown on a closed card.")
      .addDropdown((d) => {
        for (let n = 1; n <= 10; n++) d.addOption(String(n), String(n));
        d.setValue(String(this.plugin.settings.cardTasks)).onChange(async (v) => {
          this.plugin.settings.cardTasks = Number(v);
          await this.plugin.saveSettings();
          this.plugin.index.trigger("changed");
        });
      });
    new Setting(containerEl)
      .setName("Folder for new projects")
      .setDesc("Empty: Obsidian's default location for new notes.")
      .addText((t) => {
        const set = async (v: string) => {
          this.plugin.settings.projectFolder = cleanFolder(v);
          await this.plugin.saveSettings();
        };
        t.setPlaceholder("e.g. Projects").setValue(this.plugin.settings.projectFolder).onChange(set);
        new PathSuggest(this.app, t.inputEl, "folder", (path) => void set(path));
      });
    new Setting(containerEl)
      .setName("Project note name")
      .setDesc("{title} becomes the project's title.")
      .addText((t) =>
        t.setValue(this.plugin.settings.projectFileName).onChange(async (v) => {
          this.plugin.settings.projectFileName = v.trim() || DEFAULT_SETTINGS.projectFileName;
          await this.plugin.saveSettings();
        }),
      );
    const templateSetting = new Setting(containerEl).setName("Project template");
    templateSetting.settingEl.addClass("praxis-setting-stacked");
    const describeTemplate = () => {
      const path = this.plugin.projectTemplatePath();
      const exists = !!this.app.vault.getAbstractFileByPath(path);
      templateSetting.setDesc(
        `New projects start from ${path}${exists ? "" : " (not made yet, so a plain note is used)"}. ` +
          "It can use {{title}}, {{short}}, {{status}}, {{group}}, {{deadline}}, {{description}}, {{date}} and {{time}}. Praxis sets the properties itself.",
      );
      templateButton?.setButtonText(exists ? "Open" : "Create template");
      const folders = this.plugin.templateFolders();
      skipSetting.setDesc(
        folders.length
          ? `Tasks and projects in ${listed(folders)} don't show anywhere in Praxis.`
          : "No templates folder found. Set one in Obsidian's Templates or in Templater.",
      );
    };
    let templateButton: ButtonComponent | undefined;
    // The name and the folder have a box each (0.9); both empty is the usual place.
    const at = this.plugin.projectTemplatePath();
    const custom = !!this.plugin.settings.projectTemplate;
    let name = custom ? at.slice(at.lastIndexOf("/") + 1).replace(/\.md$/i, "") : "";
    // "/" stands for the top of the vault.
    let folder = !custom ? "" : at.includes("/") ? at.slice(0, at.lastIndexOf("/")) : "/";
    const usualName = TEMPLATE_NAME.replace(/\.md$/, "");
    const setTemplate = async () => {
      const place = folder === "/" ? "" : `${folder || this.plugin.templatesFolder()}/`;
      this.plugin.settings.projectTemplate = name || folder ? place + (name || usualName) : "";
      await this.plugin.saveSettings();
      this.plugin.index.scheduleRebuild();
      describeTemplate();
    };
    templateSetting
      .addText((t) => {
        t.setPlaceholder(usualName).setValue(name).onChange((v) => {
          name = cleanFolder(v).replace(/\//g, " ").replace(/\.md$/i, "");
          return setTemplate();
        });
        t.inputEl.setAttribute("aria-label", "Template's name");
      })
      .addText((t) => {
        const set = (v: string) => {
          folder = v.trim() === "/" ? "/" : cleanFolder(v);
          return setTemplate();
        };
        t.setPlaceholder(this.plugin.templatesFolder()).setValue(folder).onChange(set);
        t.inputEl.setAttribute("aria-label", "Template's folder");
        new PathSuggest(this.app, t.inputEl, "folder", (path) => void set(path));
      })
      .addButton((b) => {
        templateButton = b;
        b.onClick(async () => {
          await this.plugin.openProjectTemplate();
          this.plugin.index.scheduleRebuild();
          describeTemplate();
        });
      });
    const skipSetting = new Setting(containerEl).setName("Exclude templates");
    skipSetting.controlEl.createEl("input", { type: "checkbox", attr: { "aria-label": "Exclude templates" } }, (box) => {
      box.checked = this.plugin.settings.excludeTemplates;
      box.addEventListener("change", () => {
        this.plugin.settings.excludeTemplates = box.checked;
        void this.plugin.saveSettings();
        this.plugin.index.scheduleRebuild();
      });
    });
    describeTemplate();
    if (this.plugin.settings.ignoredShorts.length) {
      new Setting(containerEl)
        .setName("Ignored short names")
        .setDesc(`Not asked about: ${this.plugin.settings.ignoredShorts.map((s) => `+${s}`).join(", ")}`)
        .addButton((b) =>
          b.setButtonText("Ask again").onClick(async () => {
            this.plugin.settings.ignoredShorts = [];
            await this.plugin.saveSettings();
            this.display();
          }),
        );
    }
  }

  private maintenance(containerEl: HTMLElement): void {
    new Setting(containerEl).setName("Tidy up").setHeading();
    new Setting(containerEl)
      .setName("Delete old done tasks")
      .setDesc("Pick a date; finished tasks from before it are listed for you to review, then deleted. Backed up first.")
      .addButton((b) => b.setButtonText("Choose…").onClick(() => this.plugin.cleanupTasks()));

    new Setting(containerEl).setName("Migrate to Praxis").setHeading();
    new Setting(containerEl)
      .setName("From Integrated Task Manager")
      .setDesc("Merge its project notes into Praxis projects. You review every change first.")
      .addButton((b) => b.setButtonText("Start…").onClick(() => new MigrateModal(this.plugin, "itm").open()));
    new Setting(containerEl)
      .setName("From Tasks")
      .setDesc("Convert task lines and query blocks to Praxis. You review every change first.")
      .addButton((b) => b.setButtonText("Start…").onClick(() => new MigrateModal(this.plugin, "tasks").open()));
    new Setting(containerEl)
      .setName("Archive folder")
      .setDesc("Merged project notes go here when you migrate from Integrated Task Manager (never deleted). Backups go in its top folder; with no folder set, in the Praxis folder.")
      .addText((t) =>
        t.setPlaceholder("e.g. Archive/Old project notes").setValue(this.plugin.settings.archiveFolder).onChange(async (v) => {
          this.plugin.settings.archiveFolder = v.trim().replace(/^\/+|\/+$/g, "");
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl).setName("Leave Praxis").setHeading();
    new Setting(containerEl)
      .setName("Back to Tasks")
      .setDesc("Write task lines in the Tasks plugin's format (📅 ⏳ 🛫 🔁 ⏫). You review every change first.")
      .addButton((b) => b.setButtonText("Start…").onClick(() => new MigrateModal(this.plugin, "to-tasks").open()));

    new Setting(containerEl).setName("Undo").setHeading();
    const undo = new Setting(containerEl).setName("Undo the last change").setDesc("Looking…");
    void findMigrations(this.app, this.plugin.settings.archiveFolder).then((found) => {
      const last = found.find((m) => !m.record.undone);
      if (!last) {
        undo.setDesc(found.length ? "Nothing left to undo." : "Nothing to undo yet.");
        return;
      }
      const when = new Date(last.record.date).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
      undo.setDesc(`Last: ${kindName(last.record.kind)}, ${when}, ${last.record.writes.length} note${last.record.writes.length === 1 ? "" : "s"}.`);
      undo.addButton((b) =>
        b
          .setButtonText("Undo")
          .setWarning()
          .onClick(async () => {
            const edited = await editedSince(this.app, last);
            const m = new Modal(this.app);
            m.setTitle("Undo the last change?");
            m.contentEl.createEl("p", { text: `This restores ${last.record.writes.length} note${last.record.writes.length === 1 ? "" : "s"} from the backup in "${last.folder}"${last.record.moves.length ? ` and moves ${last.record.moves.length} archived note${last.record.moves.length === 1 ? "" : "s"} back` : ""}.` });
            if (edited.length) {
              m.contentEl.createEl("p", {
                cls: "praxis-migrate-warning",
                text: `Edited since: ${edited.map((p) => p.replace(/\.md$/, "")).join(", ")}. These stay as they are, so tasks moved into them may then appear twice.`,
              });
            }
            new Setting(m.contentEl)
              .addButton((c) => c.setButtonText("Cancel").onClick(() => m.close()))
              .addButton((c) =>
                c
                  .setButtonText(edited.length ? "Undo anyway" : "Undo")
                  .setWarning()
                  .onClick(async () => {
                    m.close();
                    const r = await undoMigration(this.app, last);
                    new Notice(`Praxis: ${r.restored} note${r.restored === 1 ? "" : "s"} restored.${r.skipped.length ? ` Left alone (changed since): ${r.skipped.join(", ")}` : ""}`);
                    this.display();
                  }),
              );
            m.open();
          }),
      );
    });
  }
}
