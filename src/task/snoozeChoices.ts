/**
 * The choices in a reminder's Snooze menu (0.8.13). Pure: works from a clock and the time for
 * date-only tasks. Each choice gives the moment the reminder comes back ("YYYY-MM-DD HH:MM").
 */
import { addDays, showTime, todayISO } from "./datetime";
import { dateOfMoment, momentOf } from "./remind";

export interface SnoozeChoice {
  label: string;
  until: string;
}

/** The hour "This evening" comes back at; offered only before this hour less one. */
export const EVENING = "18:00";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * 10 minutes, 30 minutes, 1 hour, 3 hours, This evening (before 17:00), Tomorrow and Next Monday,
 * the last two at `defaultTime`. A choice that lands on the same moment as one before it is left out.
 */
export function snoozeChoices(now: Date, defaultTime: string): SnoozeChoice[] {
  const after = (min: number) => momentOf(new Date(now.getTime() + min * 60_000));
  const today = todayISO(now);
  const out: SnoozeChoice[] = [
    { label: "10 minutes", until: after(10) },
    { label: "30 minutes", until: after(30) },
    { label: "1 hour", until: after(60) },
    { label: "3 hours", until: after(180) },
  ];
  const hm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  if (hm < "17:00") out.push({ label: `This evening, ${showTime(EVENING)}`, until: `${today} ${EVENING}` });
  out.push({ label: `Tomorrow, ${showTime(defaultTime)}`, until: `${addDays(today, 1)} ${defaultTime}` });
  // The coming Monday; on a Monday, the one after.
  const toMonday = ((8 - now.getDay()) % 7) || 7;
  out.push({ label: `${DAY_NAMES[1]}, ${showTime(defaultTime)}`, until: `${addDays(today, toMonday)} ${defaultTime}` });
  const seen = new Set<string>();
  return out.filter((c) => (seen.has(c.until) ? false : (seen.add(c.until), true)));
}

/**
 * Checks a custom date and time from the Custom… window. Returns the moment, or a short reason
 * it can't be used.
 */
export function customSnooze(date: string, time: string, now: Date): { until: string } | { error: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Pick a day." };
  if (!/^\d{2}:\d{2}$/.test(time)) return { error: "Pick a time." };
  const until = `${date} ${time}`;
  if (Number.isNaN(dateOfMoment(until).getTime())) return { error: "Pick a day." };
  if (until <= momentOf(now)) return { error: "That time has passed." };
  return { until };
}
