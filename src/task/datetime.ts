/** Small, dependency-free helpers for the date and time forms stored in task lines. */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;

export function isValidDate(s: string): boolean {
  const m = ISO_DATE.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= daysInMonth(y, mo);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isValidTime(s: string): boolean {
  return TIME.test(s);
}

/** Pads "9:05" to "09:05". Assumes a valid time. */
export function normaliseTime(s: string): string {
  const m = TIME.exec(s);
  if (!m) return s;
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

export function timeToMinutes(s: string): number {
  const m = TIME.exec(s);
  if (!m) return NaN;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function minutesToTime(total: number): string {
  const wrapped = ((total % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Parses an ITM duration such as "1h30m", "2h" or "45m" into minutes. */
export function parseDuration(s: string): number | undefined {
  const m = /^(?:(\d+)h)?(?:(\d+)m)?$/i.exec(s);
  if (!m || (!m[1] && !m[2])) return undefined;
  const total = Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0);
  return total > 0 ? total : undefined;
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h ? `${h}h` : ""}${m ? `${m}m` : ""}`;
}

/** Days between two ISO dates (b - a). */
export function daysBetween(a: string, b: string): number {
  const toUtc = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

/** Today's date in local time, YYYY-MM-DD. */
export function todayISO(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split("-").map(Number);
  return [y, m, d];
}

function fromUtc(ms: number): string {
  const dt = new Date(ms);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export function addDays(iso: string, n: number): string {
  const [y, m, d] = parts(iso);
  return fromUtc(Date.UTC(y, m - 1, d + n));
}

/** Adds months, clamping to the end of shorter months (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = parts(iso);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const nd = Math.min(d, daysInMonth(ny, nm));
  return `${ny}-${String(nm).padStart(2, "0")}-${String(nd).padStart(2, "0")}`;
}

/** Day of week, 0 = Sunday … 6 = Saturday. */
export function weekday(iso: string): number {
  const [y, m, d] = parts(iso);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/* ---------- Locale (0.8.3): week start, clock, slash dates ---------- */

/** How dates and times are shown and read. Notes always keep YYYY-MM-DD and 24-hour times. */
export interface Locale {
  /** 1 = Monday, 0 = Sunday, 6 = Saturday. */
  weekStart: 0 | 1 | 6;
  /** Show times as "2:30 pm" instead of "14:30". */
  clock12: boolean;
  /** Read "11/12" month first, as 12 November, instead of 11 December. */
  monthFirst: boolean;
}

const locale: Locale = { weekStart: 1, clock12: false, monthFirst: false };

export function setLocale(next: Partial<Locale>): void {
  Object.assign(locale, next);
}

/** Regions whose week starts on Sunday or Saturday; everywhere else Monday (used when Intl can't say). */
const SUNDAY_REGIONS = new Set("AG AS AU BD BR BS BT BW BZ CA CN CO DM DO ET GT GU HK HN ID IL IN JM JP KE KH KR LA MH MM MO MT MX MZ NI NP PA PE PH PK PR PT PY SA SG SV TH TT TW UM US VE VI WS YE ZA ZW".split(" "));
const SATURDAY_REGIONS = new Set("AE AF BH DJ DZ EG IQ IR JO KW LY OM QA SD SY".split(" "));

/**
 * The week start, clock and date order a language tag implies (0.8.11), for the "Automatic"
 * settings: "en-US" → Sunday, 12-hour, month first; "en-GB" → Monday, 24-hour, day first.
 */
export function systemLocale(tag: string): Locale {
  let weekStart: 0 | 1 | 6 = 1;
  let clock12 = false;
  let monthFirst = false;
  try {
    const loc = new Intl.Locale(tag) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    const region = (loc.maximize().region ?? "").toUpperCase();
    const first = info?.firstDay ?? (SATURDAY_REGIONS.has(region) ? 6 : SUNDAY_REGIONS.has(region) ? 7 : 1);
    weekStart = first === 7 ? 0 : first === 6 ? 6 : 1;
  } catch {
    // An unknown tag: keep Monday.
  }
  try {
    const cycle = new Intl.DateTimeFormat(tag, { hour: "numeric" }).resolvedOptions().hourCycle;
    clock12 = cycle === "h11" || cycle === "h12";
    const parts = new Intl.DateTimeFormat(tag, { day: "numeric", month: "numeric" }).formatToParts(new Date(Date.UTC(2026, 10, 27)));
    monthFirst = parts.findIndex((p) => p.type === "month") < parts.findIndex((p) => p.type === "day");
  } catch {
    // Keep 24-hour, day first.
  }
  return { weekStart, clock12, monthFirst };
}

export function getLocale(): Readonly<Locale> {
  return locale;
}

/** The first day of the week holding the date: Monday, or Sunday when the week starts on Sunday. */
export function startOfWeek(iso: string): string {
  return addDays(iso, -((weekday(iso) - locale.weekStart + 7) % 7));
}

/** Weekday names in the week's order, from the given list in Sunday-first order. */
export function weekOrder<T>(sundayFirst: T[]): T[] {
  return [...sundayFirst.slice(locale.weekStart), ...sundayFirst.slice(0, locale.weekStart)];
}

/** A time for display: "14:30" as is, or "2:30 pm" with the 12-hour clock. Takes "HH:MM" or minutes. */
export function showTime(t: string | number): string {
  const mins = typeof t === "number" ? t : timeToMinutes(t);
  const hhmm = typeof t === "number" ? minutesToTime(t) : t;
  if (!locale.clock12) return hhmm;
  const h = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  const h12 = h % 12 || 12;
  return `${h12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}

/** An hour label for time grids: "09:00", or "9 am". */
export function showHour(h: number): string {
  if (!locale.clock12) return `${String(h).padStart(2, "0")}:00`;
  return `${h % 12 || 12} ${h % 24 < 12 ? "am" : "pm"}`;
}

export function startOfMonth(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

export function endOfMonth(iso: string): string {
  const [y, m] = parts(iso);
  return `${iso.slice(0, 7)}-${String(daysInMonth(y, m)).padStart(2, "0")}`;
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Tue 3 Nov", with the year added when it differs from the reference year. */
export function humanDate(iso: string, referenceYear?: number): string {
  const [y, m, d] = parts(iso);
  const base = `${WEEKDAY_SHORT[weekday(iso)]} ${d} ${MONTH_SHORT[m - 1]}`;
  return referenceYear !== undefined && y !== referenceYear ? `${base} ${y}` : base;
}

/** "3–7 Nov", "28 Oct – 3 Nov", with years when they differ from the reference. */
export function humanRange(start: string, end: string, referenceYear?: number): string {
  const [y1, m1, d1] = parts(start);
  const [y2, m2, d2] = parts(end);
  const yr = (y: number) => (referenceYear !== undefined && y !== referenceYear ? ` ${y}` : "");
  if (y1 === y2 && m1 === m2) return `${d1}–${d2} ${MONTH_SHORT[m1 - 1]}${yr(y1)}`;
  if (y1 === y2) return `${d1} ${MONTH_SHORT[m1 - 1]} – ${d2} ${MONTH_SHORT[m2 - 1]}${yr(y1)}`;
  return `${d1} ${MONTH_SHORT[m1 - 1]} ${y1} – ${d2} ${MONTH_SHORT[m2 - 1]} ${y2}`;
}
