/**
 * Reminders while Obsidian is open (0.8.4). Every 30 seconds, looks for reminders that have
 * fallen due and shows them: as a system notification on desktop, and as a card inside Obsidian.
 * Fired and snoozed reminders are kept on this device only. Optionally keeps a note with the next
 * 60 days of reminders for the Praxis phone app.
 */
import { App, Menu, Notice, Platform, TFile, TFolder } from "obsidian";
import { phoneNote, phoneWidgets, praxisFolder } from "../task/phoneFiles";
import { ensureFolder } from "./praxisFolder";
import { HEARTBEAT_MS, QUERY_GRACE_MS, readNoteWriter, unansweredLists, writerMove } from "../task/phoneWriter";
import { readWidgetFile, runWidget, WidgetResult } from "../query/phoneWidgets";
import { displayName } from "../model/build";
import { phoneIcon } from "../model/projectIcon";
import { IndexedTask, Project } from "../model/types";
import { describeMoment } from "../nl/remindWords";
import { addDays, getLocale, humanDate, showTime, todayISO } from "../task/datetime";
import { momentOf } from "../task/remind";
import {
  checkQueue,
  collectReminders,
  emptyQueueState,
  phoneFileText,
  phoneWindow,
  QueueItem,
  QueueState,
  QueueTask,
  readQueueState,
  snooze,
  stillDue,
  unsnooze,
} from "../task/reminderQueue";
import { isClosed } from "../task/types";
import { ReminderCards } from "../ui/reminderCards";
import { SnoozeModal } from "../ui/snoozeModal";
import { snoozeChoices } from "../task/snoozeChoices";
import type { PraxisIndex } from "./index";
import type { PraxisSettings } from "../settings";

export interface ReminderHost {
  app: App;
  settings: PraxisSettings;
  index: PraxisIndex;
  editTask(task: IndexedTask, occurrence?: string): void;
  toggle(task: IndexedTask, occurrence?: string): Promise<void>;
  registerInterval(id: number): number;
  saveSettings(): Promise<void>;
  /** Takes on the Praxis folder another device has moved to, if this one's has gone (0.9). */
  adoptFolder?(): Promise<void>;
}

const STORE = "praxis-reminders";
const TICK_MS = 30_000;

/** Whether this device can show system notifications. */
export function canNotify(): boolean {
  return Platform.isDesktopApp !== false && !Platform.isMobile && typeof window !== "undefined" && "Notification" in window;
}

export class ReminderService {
  cards: ReminderCards;
  private phoneTimer = 0;
  private lastPhoneText?: string;
  /** 0.8.9: since when a changed home-screen list has gone unanswered, as seen here. */
  private unansweredSince?: number;
  private graceTimer = 0;
  private checking = false;
  private started = false;
  /** System notifications still up, by reminder key, so they can be withdrawn (0.8.5). */
  private shownNotes = new Map<string, Notification>();
  /** For tests: the clock. */
  now: () => Date = () => new Date();

  constructor(private host: ReminderHost) {
    this.cards = new ReminderCards({
      open: (item) => this.open(item),
      done: (item) => void this.done(item),
      snoozeMenu: (anchor, items, after) => this.snoozeMenu(anchor, items, after),
      describe: (item) => this.describe(item),
    });
  }

  /** Starts looking once the index is ready. */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.host.registerInterval(window.setInterval(() => this.tick(), TICK_MS));
    this.host.index.on("changed", () => this.phoneSoon());
    // 0.8.9: every five minutes, on every device: the writer keeps the note fresh (and "today" in
    // list queries rolls over after midnight); the others check whether it has gone quiet.
    this.host.registerInterval(window.setInterval(() => void this.checkWriter(), 5 * 60 * 1000));
    this.tick();
  }

  stop(): void {
    window.clearTimeout(this.phoneTimer);
    window.clearTimeout(this.graceTimer);
    this.shownNotes.clear();
    this.cards.destroy();
  }

  private defaultTime(): string {
    return /^\d{2}:\d{2}$/.test(this.host.settings.remindTime) ? this.host.settings.remindTime : "09:00";
  }

  private opts() {
    return { defaultTime: this.defaultTime(), autoMinutes: this.host.settings.remindAuto };
  }

  private tasks(): QueueTask[] {
    const model = this.host.index.model;
    return model.tasks
      // A step waiting on an earlier one doesn't remind until it's live (0.8.11).
      .filter((t) => !isClosed(t.status) && t.step?.state !== "waiting")
      .map((t) => {
        const p = t.projectPaths[0] ? model.projects.get(t.projectPaths[0]) : undefined;
        return { ...t, project: p ? displayName(p) : undefined };
      });
  }

  /** One look at the clock. Safe to call any time. */
  tick(): void {
    if (!this.host.index.ready) return;
    const tasks = this.tasks();
    const live = (item: QueueItem) => stillDue(item, tasks, this.opts());
    // Done, deleted or changed tasks: take their reminders off the screen (0.8.5).
    this.prune(live);
    if (!this.host.settings.remindersOn) return;
    const now = momentOf(this.now());
    const res = checkQueue(this.load(), (from, to) => collectReminders(tasks, from, to, this.opts()), now, live);
    this.save(res.state);
    for (const item of res.fire) this.notify(item);
    if (res.missed.length) this.cards.showMissed(res.missed);
  }

  /** Takes down cards and withdraws notifications for reminders that no longer stand. */
  prune(live: (item: QueueItem) => boolean): void {
    this.cards.prune(live);
    for (const [key, n] of [...this.shownNotes]) {
      const item = (n as Notification & { praxisItem?: QueueItem }).praxisItem;
      if (item && live(item)) continue;
      try {
        n.close();
      } catch {
        // already gone
      }
      this.shownNotes.delete(key);
    }
  }

  /** A reminder that has fallen due: a system notification and/or a card. */
  notify(item: QueueItem): void {
    const st = this.host.settings;
    const system = st.remindSystem && canNotify();
    if (system) {
      try {
        const n = new Notification(item.title, { body: `${this.describe(item)} · Praxis`, tag: item.key }) as Notification & { praxisItem?: QueueItem };
        n.praxisItem = item;
        this.shownNotes.set(item.key, n);
        n.onclick = () => {
          window.focus();
          this.cards.show(item);
        };
        n.onclose = () => this.shownNotes.delete(item.key);
      } catch {
        this.cards.show(item);
        return;
      }
    }
    if (!system || st.remindInApp) this.cards.show(item);
  }

  /** "Starts 14:00 · Work", "Due Fri 20 Nov", "Today · 15 mins before". */
  describe(item: QueueItem): string {
    const today = todayISO(this.now());
    const parts: string[] = [];
    if (item.start) {
      const day = item.start.date === today ? "" : item.start.date === addDays(today, 1) ? "Tomorrow" : humanDate(item.start.date, Number(today.slice(0, 4)));
      const when = [day, item.start.time ? showTime(item.start.time) : ""].filter(Boolean).join(" ");
      if (when) parts.push(item.reminder.kind === "before" && item.reminder.from === "deadline" ? `Due ${when}` : `Starts ${when}`);
      else parts.push("Today");
    } else {
      parts.push(describeMoment(item.when, today));
    }
    if (item.project) parts.push(item.project);
    return parts.join(" · ");
  }

  /** The task a reminder is for, as it stands now. */
  find(item: QueueItem): IndexedTask | undefined {
    const open = this.host.index.model.tasks.filter((t) => t.path === item.path && t.title.trim() === item.title && !isClosed(t.status));
    return open.find((t) => t.lineNo === item.line) ?? open[0];
  }

  private missing(): void {
    new Notice("Praxis: that task has changed or gone, so the reminder can't find it.");
  }

  open(item: QueueItem): void {
    this.save(unsnooze(this.load(), item.key));
    const task = this.find(item);
    if (!task) return this.missing();
    this.host.editTask(task, item.occurrence);
  }

  async done(item: QueueItem): Promise<void> {
    this.save(unsnooze(this.load(), item.key));
    const task = this.find(item);
    if (!task) return this.missing();
    await this.host.toggle(task, item.occurrence);
  }

  /** Snoozes these reminders until a moment ("YYYY-MM-DD HH:MM"), with one message. */
  snoozeUntil(items: QueueItem[], until: string): void {
    if (!items.length) return;
    let state = this.load();
    for (const item of items) state = snooze(state, item, until);
    this.save(state);
    const when = describeMoment(until, todayISO(this.now())).replace(/^Today /, "");
    const what = items.length === 1 ? "reminder" : `${items.length} reminders`;
    new Notice(`Praxis: ${what} snoozed until ${when}.`);
  }

  /** Snooze for some minutes, or until tomorrow at the time for date-only tasks. */
  snooze(item: QueueItem, by: number | "tomorrow"): void {
    const now = this.now();
    const until = by === "tomorrow" ? `${addDays(todayISO(now), 1)} ${this.defaultTime()}` : momentOf(new Date(now.getTime() + by * 60_000));
    this.snoozeUntil([item], until);
  }

  /**
   * The Snooze menu (0.8.13): the usual choices, each with a clock, then "Pick a day and time…"
   * (called Custom… until 0.8.15, now worded as in the reminder list).
   */
  snoozeMenu(anchor: HTMLElement, items: QueueItem[], after: () => void): void {
    const menu = new Menu();
    const pick = (until: string) => {
      this.snoozeUntil(items, until);
      after();
    };
    for (const c of snoozeChoices(this.now(), this.defaultTime())) menu.addItem((i) => i.setTitle(c.label).setIcon("clock").onClick(() => pick(c.until)));
    menu.addSeparator();
    menu.addItem((i) =>
      i
        .setTitle("Pick a day and time…")
        .setIcon("calendar-clock")
        .onClick(() => new SnoozeModal(this.host.app, { count: items.length, defaultTime: this.defaultTime(), now: () => this.now(), onPick: pick }).open()),
    );
    const r = anchor.getBoundingClientRect();
    menu.showAtPosition({ x: r.left, y: r.bottom + 4 });
  }

  /** A made-up reminder, to see how they look (command "Send a test reminder"). */
  test(): void {
    const now = momentOf(this.now());
    this.notify({
      key: `test|${now}|${Math.random()}`,
      when: now,
      path: "",
      line: -1,
      title: "Test reminder",
      reminder: { kind: "start" },
      start: { date: now.slice(0, 10), time: now.slice(11) },
    });
  }

  /* ---------- Device-only state ---------- */

  load(): QueueState {
    const app = this.host.app as App & { loadLocalStorage?: (k: string) => unknown };
    try {
      const raw: unknown = app.loadLocalStorage ? app.loadLocalStorage(STORE) : JSON.parse(window.localStorage.getItem(`${STORE}:${app.vault.getName?.() ?? ""}`) ?? "null");
      return raw ? readQueueState(typeof raw === "string" ? JSON.parse(raw) : raw) : emptyQueueState();
    } catch {
      return emptyQueueState();
    }
  }

  save(state: QueueState): void {
    const app = this.host.app as App & { saveLocalStorage?: (k: string, v: unknown) => void };
    try {
      if (app.saveLocalStorage) app.saveLocalStorage(STORE, state);
      else window.localStorage.setItem(`${STORE}:${app.vault.getName?.() ?? ""}`, JSON.stringify(state));
    } catch {
      // Storage full or unavailable: reminders still fire, they may just fire again after a restart.
    }
  }

  /* ---------- The note for the phone app ---------- */

  phoneSoon(): void {
    window.clearTimeout(this.phoneTimer);
    this.phoneTimer = window.setTimeout(() => void this.checkWriter(), 3000);
  }

  /** When this device last wrote the note (or took it over), kept on the device. */
  private lastWrote(): number | undefined {
    const v = this.local("praxis-device-wrote");
    return typeof v === "number" ? v : typeof v === "string" && v ? Number(v) : undefined;
  }

  private setLastWrote(at: number): void {
    this.local("praxis-device-wrote", at);
  }

  private local(key: string, value?: string | number): unknown {
    const app = this.host.app as App & { loadLocalStorage?: (k: string) => unknown; saveLocalStorage?: (k: string, v: unknown) => void };
    try {
      if (value === undefined) return app.loadLocalStorage ? app.loadLocalStorage(key) : window.localStorage.getItem(key);
      if (app.saveLocalStorage) app.saveLocalStorage(key, value);
      else window.localStorage.setItem(key, String(value));
    } catch {
      // No storage: this device just won't remember; worst case it writes once more.
    }
    return undefined;
  }

  /** Who last wrote the note, and how long ago (for settings). */
  async noteWriter(): Promise<{ device?: string; at: number } | undefined> {
    const file = this.host.app.vault.getAbstractFileByPath(this.phonePath());
    if (!(file instanceof TFile)) return undefined;
    return readNoteWriter(await this.host.app.vault.read(file)) ?? { at: file.stat?.mtime ?? 0 };
  }

  /**
   * 0.8.9: who writes the note. The writer writes (when something changed, and at least every half
   * hour); another device takes over if the note goes quiet for an hour or leaves a changed list
   * unanswered; a writer that finds another device has written since steps back. See task/phoneWriter.
   */
  async checkWriter(): Promise<void> {
    const st = this.host.settings;
    if (!st.phoneReminders || !this.host.index.ready || this.checking) return;
    this.checking = true;
    try {
      const vault = this.host.app.vault;
      const file = vault.getAbstractFileByPath(this.phonePath());
      const text = file instanceof TFile ? await vault.read(file) : undefined;
      const note = file instanceof TFile ? (readNoteWriter(text) ?? { at: file.stat?.mtime ?? 0 }) : undefined;
      const now = this.now().getTime();
      const unanswered = unansweredLists(await this.listFiles(), text);
      if (unanswered.length) this.unansweredSince ??= now;
      else this.unansweredSince = undefined;
      const me = this.deviceId();
      const move = writerMove({ me, setting: st.phoneWriter, note, lastWrote: this.lastWrote(), unansweredSince: this.unansweredSince, now });
      if (move === "yield" && note && "device" in note && note.device) {
        st.phoneWriter = note.device;
        await this.host.saveSettings();
      } else if (move === "take-over") {
        st.phoneWriter = me;
        this.setLastWrote(now);
        await this.host.saveSettings();
        await this.writePhoneFile(true);
      } else if (move === "write") {
        await this.writePhoneFile();
      } else if (this.unansweredSince !== undefined) {
        // Look again once the writer has had its chance to answer.
        window.clearTimeout(this.graceTimer);
        this.graceTimer = window.setTimeout(() => void this.checkWriter(), QUERY_GRACE_MS - (now - this.unansweredSince) + 5000);
      }
    } finally {
      this.checking = false;
    }
  }

  /** The home-screen lists' files: id and query. */
  private async listFiles(): Promise<{ id: string; query: string }[]> {
    const folder = this.host.app.vault.getAbstractFileByPath(phoneWidgets());
    if (!(folder instanceof TFolder)) return [];
    const out: { id: string; query: string }[] = [];
    for (const f of folder.children) {
      if (!(f instanceof TFile) || !f.path.endsWith(".md")) continue;
      const w = readWidgetFile(await this.host.app.vault.read(f));
      if (w) out.push({ id: w.id, query: w.query });
    }
    return out;
  }

  phonePath(): string {
    return phoneNote();
  }

  /** This device's id, kept in its own storage (0.8.7), so one device writes the note. */
  deviceId(): string {
    const app = this.host.app as App & { loadLocalStorage?: (k: string) => unknown; saveLocalStorage?: (k: string, v: unknown) => void };
    const key = "praxis-device";
    try {
      const have: unknown = app.loadLocalStorage ? app.loadLocalStorage(key) : window.localStorage.getItem(key);
      if (typeof have === "string" && have) return have;
      const id = `d-${Math.random().toString(36).slice(2, 12)}`;
      if (app.saveLocalStorage) app.saveLocalStorage(key, id);
      else window.localStorage.setItem(key, id);
      return id;
    } catch {
      return "d-unknown";
    }
  }

  /** Whether this device writes the reminders note: the one where it was switched on. */
  writesHere(): boolean {
    const w = this.host.settings.phoneWriter;
    return !w || w === this.deviceId();
  }

  /** The home-screen widgets' queries (0.8.7), run here. */
  private async widgets(): Promise<Record<string, WidgetResult>> {
    const out: Record<string, WidgetResult> = {};
    const folder = this.host.app.vault.getAbstractFileByPath(phoneWidgets());
    if (!(folder instanceof TFolder)) return out;
    const today = todayISO(this.now());
    for (const f of folder.children) {
      if (!(f instanceof TFile) || !f.path.endsWith(".md")) continue;
      const w = readWidgetFile(await this.host.app.vault.read(f));
      if (w) out[w.id] = runWidget(w, this.host.index.model, today, f.path);
    }
    return out;
  }

  /** A project's icon for the app (0.8.19): an emoji, a Lucide name, or an image as its path in the vault. */
  private phoneIcon(p: Project): { icon?: string } {
    return phoneIcon(p.icon, (target) => this.host.app.metadataCache.getFirstLinkpathDest(target, p.path)?.path);
  }

  /**
   * Rewrites the phone app's note when its contents have changed, and at least every half hour
   * (0.8.9) so other devices can tell this one is still writing. `force` writes regardless.
   */
  async writePhoneFile(force = false): Promise<void> {
    const st = this.host.settings;
    if (!st.phoneReminders || !this.host.index.ready || !this.writesHere()) return;
    const { from, to } = phoneWindow(todayISO(this.now()));
    const model = this.host.index.model;
    const projects = [...model.projects.values()]
      .filter((p) => p.shorts.length)
      .map((p) => ({ short: p.shorts[0], shorts: p.shorts, title: displayName(p), ...(p.colour ? { colour: p.colour } : {}), ...this.phoneIcon(p) }))
      .sort((a, b) => a.short.localeCompare(b.short));
    const loc = getLocale();
    const settings = { weekStart: loc.weekStart, clock12: loc.clock12, monthFirst: loc.monthFirst, remindTime: this.defaultTime(), linkDates: st.linkDates };
    const widgets = await this.widgets();
    const items = collectReminders(this.tasks(), from, to, this.opts());
    const body = phoneFileText(items, { projects, settings, widgets });
    const now = this.now().getTime();
    const last = this.lastWrote();
    if (!force && body === this.lastPhoneText && last !== undefined && now - last < HEARTBEAT_MS) return;
    const text = phoneFileText(items, { projects, settings, widgets, writer: { device: this.deviceId(), at: now } });
    const vault = this.host.app.vault;
    // The note has gone from here: another device may have moved the Praxis folder.
    await this.host.adoptFolder?.();
    const path = this.phonePath();
    const file = vault.getAbstractFileByPath(path);
    try {
      if (file instanceof TFile) {
        await vault.modify(file, text);
      } else if (!file) {
        await ensureFolder(this.host.app, praxisFolder());
        await vault.create(path, text);
      }
      this.lastPhoneText = body;
      this.setLastWrote(now);
    } catch (e) {
      console.error("Praxis: couldn't write the reminders note", e);
    }
  }
}

