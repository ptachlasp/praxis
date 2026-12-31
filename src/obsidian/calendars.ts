import { Events, requestUrl } from "obsidian";
import { CalendarFile, looksLikeCalendar } from "../calendar/ics";
import type { FeedEvent } from "../calendar/items";
import { CalendarFeed, checkCalendarUrl } from "../model/calendarFeed";
import { addDays, humanDate, showTime, todayISO } from "../task/datetime";
import type PraxisPlugin from "../main";

/** A problem worth telling the person about, in words for them. Never holds the calendar's address. */
export class CalendarError extends Error {
  constructor(
    message: string,
    /** Worth another try soon: there may just be no connection. */
    readonly offline = false,
  ) {
    super(message);
  }
}

/** When each calendar was last read on this device, and what went wrong since. */
interface Reading {
  at?: number;
  tried?: number;
  error?: string;
  offline?: boolean;
}

const STORE = "praxis-calendars";
const MINUTE = 60_000;
const EVERY = 30 * MINUTE;
const RETRY = 5 * MINUTE;
const TIMEOUT = 30_000;
const MB = 1024 * 1024;
const MAX_SIZE = 15 * MB;
/** Days worked out either side of what's asked for, so paging doesn't start again each time. */
const AROUND = 45;

const secretId = (id: string) => `praxis-calendar-${id}`;

/** The last copy of each calendar, kept on this device only, for when there's no connection. */
class Copies {
  private db: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((done, fail) => {
      if (typeof indexedDB === "undefined") {
        fail(new Error("no database"));
        return;
      }
      const ask = indexedDB.open("praxis-calendars", 1);
      ask.onupgradeneeded = () => ask.result.createObjectStore("files");
      ask.onsuccess = () => done(ask.result);
      ask.onerror = () => fail(new Error("no database"));
    });
    return this.db;
  }

  private async run<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
    try {
      const db = await this.open();
      return await new Promise<T>((done, fail) => {
        const ask = act(db.transaction("files", mode).objectStore("files"));
        ask.onsuccess = () => done(ask.result);
        ask.onerror = () => fail(new Error("not kept"));
      });
    } catch {
      // Without a copy the calendar still works; it only needs a connection.
      return undefined;
    }
  }

  async get(id: string): Promise<string | undefined> {
    const text: unknown = await this.run("readonly", (s) => s.get(id) as IDBRequest<unknown>);
    return typeof text === "string" ? text : undefined;
  }
  async put(id: string, text: string): Promise<void> {
    await this.run("readwrite", (s) => s.put(text, id));
  }
  async delete(id: string): Promise<void> {
    await this.run("readwrite", (s) => s.delete(id));
  }
  close(): void {
    void this.db?.then((db) => db.close()).catch(() => undefined);
    this.db = null;
  }
}

/** Fetches a calendar and checks that it is one. */
async function download(address: string): Promise<{ text: string; file: CalendarFile }> {
  const at = checkCalendarUrl(address);
  if ("error" in at) throw new CalendarError(at.error);
  let timer = 0;
  const late = new Promise<never>((_, fail) => {
    timer = window.setTimeout(() => fail(new CalendarError("The calendar took too long to answer.", true)), TIMEOUT);
  });
  let text: string;
  try {
    const res = await Promise.race([requestUrl({ url: at.url, throw: false }), late]);
    if (res.status === 404 || res.status === 410) throw new CalendarError("There's no calendar at that address. It may have been reset or stopped being shared.");
    if (res.status === 401 || res.status === 403) throw new CalendarError("That calendar isn't shared by its address.");
    if (res.status < 200 || res.status >= 300) throw new CalendarError(`The calendar couldn't be read (error ${res.status}).`, res.status >= 500 || res.status === 429);
    if (res.arrayBuffer.byteLength > MAX_SIZE) throw new CalendarError(`That calendar is over ${MAX_SIZE / MB} MB, too big for Praxis.`);
    text = res.text;
  } catch (e) {
    if (e instanceof CalendarError) throw e;
    // Obsidian's own error may name the address, so it isn't passed on.
    throw new CalendarError("The calendar couldn't be reached. Check the address and your connection.", true);
  } finally {
    window.clearTimeout(timer);
  }
  if (!looksLikeCalendar(text)) throw new CalendarError("That address gives a web page, not a calendar. Look for the one in iCal format.");
  return { text, file: parse(text) };
}

function parse(text: string): CalendarFile {
  try {
    return new CalendarFile(text);
  } catch {
    throw new CalendarError("That calendar couldn't be read.");
  }
}

/**
 * Outside calendars (0.9.5): read from their web addresses, never written to. The addresses work like
 * passwords, so they're in Obsidian's secret storage on each device; names and colours are in the settings.
 * Nothing goes online until someone adds a calendar.
 */
export class Calendars extends Events {
  private readonly copies = new Copies();
  private files = new Map<string, CalendarFile>();
  private worked = new Map<string, { from: string; to: string; events: FeedEvent[] }>();
  private readings: Record<string, Reading>;
  private busy = new Map<string, Promise<void>>();
  private stopped = false;

  constructor(private plugin: PraxisPlugin) {
    super();
    this.readings = { ...((plugin.app.loadLocalStorage(STORE) as Record<string, Reading> | null) ?? {}) };
  }

  get feeds(): CalendarFeed[] {
    return this.plugin.settings.calendars;
  }

  /** Once Obsidian is ready: the copies on this device first, then whatever is due. */
  async start(): Promise<void> {
    this.tidy();
    for (const f of this.feeds) {
      const text = this.hasAddress(f.id) ? await this.copies.get(f.id) : undefined;
      if (this.stopped) return;
      if (!text || this.files.has(f.id)) continue;
      try {
        this.files.set(f.id, parse(text));
      } catch {
        // Fetched again below.
      }
    }
    if (this.files.size) this.trigger("changed");
    await this.refresh(false);
  }

  stop(): void {
    this.stopped = true;
    this.copies.close();
  }

  /** Forgets calendars that were removed on another device. */
  private tidy(): void {
    const gone = Object.keys(this.readings).filter((id) => !this.feeds.some((f) => f.id === id));
    for (const id of gone) this.forget(id);
  }

  private forget(id: string): void {
    this.files.delete(id);
    this.worked.delete(id);
    delete this.readings[id];
    this.keepReadings();
    // Obsidian has no way to delete a secret, so it's emptied.
    if (this.hasAddress(id)) this.plugin.app.secretStorage.setSecret(secretId(id), "");
    void this.copies.delete(id);
  }

  private keepReadings(): void {
    this.plugin.app.saveLocalStorage(STORE, Object.keys(this.readings).length ? this.readings : null);
  }

  private address(id: string): string {
    return this.plugin.app.secretStorage?.getSecret(secretId(id)) ?? "";
  }

  /** Whether this device has the calendar's address. */
  hasAddress(id: string): boolean {
    return !!this.address(id);
  }

  /** Events on from one day to another, both included, from the calendars that are switched on. */
  between(from: string, to: string): FeedEvent[] {
    return this.feeds.flatMap((f) => {
      const file = f.hidden ? undefined : this.files.get(f.id);
      if (!file) return [];
      let done = this.worked.get(f.id);
      if (!done || from < done.from || to > done.to) {
        const [a, b] = [addDays(from, -AROUND), addDays(to, AROUND)];
        done = { from: a, to: b, events: file.between(f.id, a, b) };
        this.worked.set(f.id, done);
      }
      return done.events.filter((e) => e.date <= to && e.endDate >= from);
    });
  }

  /** Adds or changes a calendar. An address is fetched first: if it can't be read, or isn't wanted any more, nothing is saved. */
  async save(feed: CalendarFeed, address?: string, wanted: () => boolean = () => true): Promise<void> {
    if (address !== undefined) {
      const { text, file } = await download(address);
      if (!wanted()) return;
      if (!feed.name) feed.name = file.name || "Calendar";
      this.plugin.app.secretStorage.setSecret(secretId(feed.id), address.trim());
      this.took(feed.id, text, file);
    }
    const { settings } = this.plugin;
    settings.calendars = settings.calendars.some((f) => f.id === feed.id) ? settings.calendars.map((f) => (f.id === feed.id ? feed : f)) : [...settings.calendars, feed];
    await this.plugin.saveSettings();
    this.trigger("changed");
  }

  async remove(id: string): Promise<void> {
    this.forget(id);
    this.plugin.settings.calendars = this.feeds.filter((f) => f.id !== id);
    await this.plugin.saveSettings();
    this.trigger("changed");
  }

  /** Shows or hides a calendar's events. */
  async setHidden(id: string, hidden: boolean): Promise<void> {
    this.plugin.settings.calendars = this.feeds.map((f) => (f.id === id ? { ...f, hidden } : f));
    this.trigger("changed");
    await this.plugin.saveSettings();
  }

  /** Reads again the calendars that are due, or all of them. Returns how many couldn't be read. */
  async refresh(all: boolean): Promise<number> {
    const now = Date.now();
    const due = this.feeds.filter((f) => {
      if (!this.hasAddress(f.id)) return false;
      const r = this.readings[f.id];
      const wait = r?.offline ? RETRY : EVERY;
      // A clock put back shouldn't stop a calendar being read.
      return all || !this.files.has(f.id) || !r?.tried || now - r.tried >= wait || r.tried > now;
    });
    await Promise.all(due.map((f) => this.read(f.id)));
    return due.filter((f) => this.readings[f.id]?.error).length;
  }

  private read(id: string): Promise<void> {
    const running = this.busy.get(id);
    if (running) return running;
    const address = this.address(id);
    const job = download(address)
      .then(({ text, file }) => {
        // Removed, or given another address, while this was on its way.
        if (!this.stopped && this.address(id) === address) this.took(id, text, file);
      })
      .catch((e: unknown) => {
        if (this.stopped || this.address(id) !== address) return;
        const known = e instanceof CalendarError ? e : new CalendarError("The calendar couldn't be read.");
        this.readings[id] = { at: this.readings[id]?.at, tried: Date.now(), error: known.message, offline: known.offline };
        this.keepReadings();
      })
      .finally(() => {
        this.busy.delete(id);
        if (!this.stopped) this.trigger("changed");
      });
    this.busy.set(id, job);
    return job;
  }

  private took(id: string, text: string, file: CalendarFile): void {
    this.files.set(id, file);
    this.worked.delete(id);
    this.readings[id] = { at: Date.now(), tried: Date.now() };
    this.keepReadings();
    void this.copies.put(id, text);
  }

  /** How a calendar is doing on this device, for the settings. */
  status(id: string): string {
    if (!this.hasAddress(id)) return "Not set up on this device. Press Edit and paste its address.";
    const r = this.readings[id];
    const at = r?.at ? new Date(r.at) : null;
    const day = at ? todayISO(at) : "";
    const when = at ? `${day === todayISO() ? "today" : humanDate(day)} at ${showTime(at.getHours() * 60 + at.getMinutes())}` : "";
    if (r?.error) return `${r.error}${when ? ` Showing the copy from ${when}.` : ""}`;
    return when ? `Updated ${when}.` : "Not read yet.";
  }
}
