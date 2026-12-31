import { colourValue } from "../ui/colours";
import { isLocalHost } from "./projectIcon";

/** An outside calendar (0.9.5). Its web address is a secret, so it isn't here: see obsidian/calendars.ts. */
export interface CalendarFeed {
  id: string;
  name: string;
  /** One of the names in ui/colours.ts. */
  colour: string;
  /** Switched off in the filter box. */
  hidden: boolean;
}

/** The colours offered for a calendar, in the order new calendars take them. */
export const FEED_COLOURS = ["azure", "orange", "teal", "pink", "purple", "green", "red", "gold", "slate"];

/** The calendars in saved settings, leaving out anything that isn't one. */
export function readFeeds(saved: unknown): CalendarFeed[] {
  if (!Array.isArray(saved)) return [];
  const seen = new Set<string>();
  const out: CalendarFeed[] = [];
  for (const f of saved as Partial<CalendarFeed>[]) {
    // The id is part of the secret's name, which takes only these characters.
    if (typeof f?.id !== "string" || !/^[a-z0-9]{1,40}$/.test(f.id) || seen.has(f.id)) continue;
    seen.add(f.id);
    out.push({ id: f.id, name: String(f.name || "Calendar"), colour: typeof f.colour === "string" && colourValue(f.colour) ? f.colour : FEED_COLOURS[0], hidden: !!f.hidden });
  }
  return out;
}

/** The first colour no calendar has yet. */
export const nextFeedColour = (feeds: CalendarFeed[]): string => FEED_COLOURS.find((c) => !feeds.some((f) => f.colour === c)) ?? FEED_COLOURS[feeds.length % FEED_COLOURS.length];

/** A calendar's address, checked before anything is fetched. Apple's start with webcal, which is https by another name. */
export function checkCalendarUrl(text: string): { url: string } | { error: string } {
  const given = text.trim().replace(/^webcals?:\/\//i, "https://");
  if (!given) return { error: "Paste the calendar's address first." };
  let url: URL;
  try {
    url = new URL(given);
  } catch {
    return { error: "That isn't a web address." };
  }
  if (url.protocol !== "https:") return { error: "The address has to start with https:// or webcal://." };
  if (url.username || url.password) return { error: "The address can't have a user name or password in it." };
  if (isLocalHost(url.hostname)) return { error: "That address is on your own computer or network, where Praxis doesn't look." };
  return { url: url.href };
}
