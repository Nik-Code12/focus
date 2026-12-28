import { addDays, parseISO, weekStart } from "./dates";
import { ordersOf, type Data, type Routine, type Weekday } from "./model";

/**
 * The points rules. The minimum of everything brings a day to zero; more earns,
 * less costs. Everything is calculated from what was tracked, nothing is stored.
 */
export const POINTS = {
  minute: 1,
  long: 15,
  task: 10,
  first: 60,
  goal: 15,
  missed: -20,
  /** Seconds on the number 1 that count as its minimum. */
  firstMinimum: 600,
};

export type Part = { label: string; n: number };
export type DayScore = { total: number; parts: Part[] };

export const isDue = (r: Routine, date: string) =>
  date >= r.createdOn &&
  (!r.archivedOn || date < r.archivedOn) &&
  r.days.includes(parseISO(date).getDay() as Weekday);

export const routinesOn = (data: Data, date: string) => data.routines.filter((r) => isDue(r, date));

/**
 * Whether missed minimums cost points on `date`. Not before the rules began, not on a day off,
 * and not from the third day in a row on which Focus stayed closed.
 */
export function canLose(data: Data, date: string): boolean {
  if (date < data.startedOn || data.days[date]?.off) return false;
  const closed = (d: string) => d >= data.startedOn && !data.days[d]?.opened;
  return !(closed(date) && closed(addDays(date, -1)) && closed(addDays(date, -2)));
}

/** `today` decides the wording: a minimum of today is still open, an earlier one was missed. */
export function scoreDay(data: Data, date: string, today: string): DayScore {
  const parts: Part[] = [];
  const add = (label: string, n: number) => {
    if (n) parts.push({ label, n });
  };
  const routines = data.routines.filter((r) => r.logsByDate[date] || isDue(r, date));

  let seconds = 0;
  let long = 0;
  let finished = 0;
  for (const t of data.tasks) {
    seconds += t.timeByDate?.[date] ?? 0;
    long += t.longByDate?.[date] ?? 0;
    if (t.done && t.completedOn === date) finished += 1;
  }
  // While nothing has been started, the number 1 is simply the first order.
  const firstId =
    data.days[date]?.firstId ?? (date === today ? ordersOf(data, date)[0]?.id : undefined);
  const first = data.tasks.find((t) => t.id === firstId);
  const firstDone = Boolean(first?.done && first.completedOn === date);

  add("Tracked minutes", Math.floor(seconds / 60) * POINTS.minute);
  add("Unbroken 50 minutes", long * POINTS.long);
  add("Number 1 finished", firstDone ? POINTS.first : 0);
  add("Tasks finished", (finished - (firstDone ? 1 : 0)) * POINTS.task);
  const goals = routines.filter((r) => r.logsByDate[date]?.level === 2);
  add(
    "Routine minutes",
    goals.reduce((a, r) => a + (r.logsByDate[date]?.minutes ?? 0), 0) * POINTS.minute,
  );
  add("Full routine goals", goals.length * POINTS.goal);

  if (canLose(data, date)) {
    const word = date === today ? "Still open" : "Missed";
    for (const r of routines)
      if (!r.logsByDate[date] && isDue(r, date)) add(`${word}: ${r.title}`, POINTS.missed);
    if (first && !firstDone && (first.timeByDate?.[date] ?? 0) < POINTS.firstMinimum)
      add(`${word}: 10 minutes on number 1`, POINTS.missed);
    if (!data.days[date]?.eveningAt) add(`${word}: evening session`, POINTS.missed);
  }
  return { total: parts.reduce((a, p) => a + p.n, 0), parts };
}

/** The first day with anything in it. */
export function firstActiveDay(data: Data, today: string): string {
  let first = data.startedOn < today ? data.startedOn : today;
  const see = (d: string) => {
    if (d < first) first = d;
  };
  for (const t of data.tasks) {
    for (const d of Object.keys(t.timeByDate ?? {})) see(d);
    if (t.completedOn) see(t.completedOn);
  }
  for (const r of data.routines) for (const d of Object.keys(r.logsByDate)) see(d);
  return first;
}

export type Weeks = {
  thisWeek: number;
  /** Average of the up to four weeks before this one; null in the very first week. */
  usual: number | null;
  best: number;
  /** Points per day; days before the first activity are null. */
  byDay: Map<string, number | null>;
};

export function scoreWeeks(data: Data, today: string): Weeks {
  const start = firstActiveDay(data, today);
  const monday = weekStart(today);
  const byDay = new Map<string, number | null>();
  const totals = new Map<string, number>();
  for (let d = addDays(monday, -25 * 7); d <= today; d = addDays(d, 1))
    if (d < start) byDay.set(d, null);
  for (let d = start; d <= today; d = addDays(d, 1)) {
    const { total } = scoreDay(data, d, today);
    byDay.set(d, total);
    const w = weekStart(d);
    totals.set(w, (totals.get(w) ?? 0) + total);
  }
  const before = [1, 2, 3, 4]
    .map((n) => totals.get(addDays(monday, -7 * n)))
    .filter((n): n is number => n !== undefined);
  return {
    thisWeek: totals.get(monday) ?? 0,
    usual: before.length ? Math.round(before.reduce((a, b) => a + b, 0) / before.length) : null,
    best: Math.max(...totals.values()),
    byDay,
  };
}

/** 12 -> "+12", -3 -> "−3" (with a real minus sign). */
export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");
