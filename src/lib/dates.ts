/** Calendar dates are local "YYYY-MM-DD" strings, so they never shift with the time zone. */

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, "0");

export const MAX_DAY_START_HOUR = 6;
export const DEFAULT_DAY_START_HOUR = 4;

export function toISO(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseISO(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y!, m! - 1, d!);
}

export function isISO(value: unknown): value is string {
  return typeof value === "string" && ISO.test(value) && toISO(parseISO(value)) === value;
}

export function isTime(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function addDays(iso: string, days: number): string {
  const d = parseISO(iso);
  return toISO(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
}

/** Whole days from `a` to `b`, unaffected by daylight saving. */
export function daysBetween(a: string, b: string): number {
  const utc = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y!, m! - 1, d!);
  };
  return Math.round((utc(b) - utc(a)) / 86_400_000);
}

/** The Monday of the week `iso` belongs to. */
export function weekStart(iso: string): string {
  return addDays(iso, -((parseISO(iso).getDay() + 6) % 7));
}

/**
 * The Focus day a moment belongs to. Before `dayStartHour` it is still the previous day, so an
 * evening session at half past midnight closes the day it is about.
 */
export function focusDay(at: number, dayStartHour: number): string {
  const d = new Date(at);
  if (d.getHours() >= dayStartHour) return toISO(d);
  return toISO(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1));
}

/** Epoch ms of minute `minutes` (counted from midnight) on `iso`; may exceed 24 hours. */
export function momentOf(iso: string, minutes: number): number {
  const d = parseISO(iso);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, minutes).getTime();
}

/** Minutes since midnight of the Focus day `iso`; after midnight it keeps counting past 1440. */
export function minuteOfDay(at: number, iso: string): number {
  const d = new Date(at);
  return daysBetween(iso, toISO(d)) * 1440 + d.getHours() * 60 + d.getMinutes();
}

export const timeToMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h! * 60 + m!;
};

/** 640 -> "10:40" */
export const clockLabel = (minutes: number) =>
  `${pad(Math.floor(minutes / 60) % 24)}:${pad(Math.floor(minutes) % 60)}`;

/** 95 -> "1 h 35" */
export function durationLabel(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ""}`;
}

/** 3725 -> "1:02:05" */
export function stopwatch(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  const s = pad(Math.floor(seconds % 60));
  return h ? `${h}:${pad(m)}:${s}` : `${m}:${s}`;
}

const long = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" });
const short = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
export const longDate = (iso: string) => long.format(parseISO(iso));
export const shortDate = (iso: string) => short.format(parseISO(iso));

/**
 * Split a stretch of time at Focus day boundaries. The seconds add up exactly to the whole
 * stretch.
 */
export function splitByDay(
  start: number,
  end: number,
  dayStartHour: number,
): { date: string; start: number; end: number; seconds: number }[] {
  const total = Math.max(0, Math.floor((end - start) / 1000));
  const parts: { date: string; start: number; end: number; seconds: number }[] = [];
  let cursor = start;
  let left = total;
  while (left > 0) {
    const date = focusDay(cursor, dayStartHour);
    const boundary = momentOf(addDays(date, 1), dayStartHour * 60);
    const seconds = Math.min(left, Math.max(1, Math.round((boundary - cursor) / 1000)));
    parts.push({ date, start: cursor, end: cursor + seconds * 1000, seconds });
    cursor += seconds * 1000;
    left -= seconds;
  }
  return parts;
}
