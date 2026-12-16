export type QuestColor = "rose" | "violet" | "green" | "teal" | "glacier";
export const questColors: QuestColor[] = ["rose", "violet", "green", "teal", "glacier"];

/** A North Star: one of (at most) three long-term directions every task points to. */
export type Quest = {
  id: string;
  name: string;
  color: QuestColor;
  archived: boolean;
  /** Optional one-line "why" shown on the North Star card */
  why?: string;
  /** Optional preserved historical count if completed tasks are ever cleared/archived */
  historicalCompletedSteps?: number;
};

/** Optional micro-step inside a task. */
export type ChecklistItem = {
  id: string;
  title: string;
  done: boolean;
};

/** scheduledDate = local calendar ISO date ('YYYY-MM-DD'); null = backlog */
export type Task = {
  id: string;
  title: string;
  questId: string;
  elapsedSeconds: number;
  /** Committed focus seconds per local calendar ISO date ('YYYY-MM-DD') */
  timeByDate?: Record<string, number>;
  completedOn?: string;
  /** Local ISO date when explicitly ordered in Today's execution sequence */
  rankedOn?: string;
  /**
   * Days this task was planned for but carried over unfinished (closeout triage or the
   * overnight rollover). Those days still count it as planned, so deferring the leftovers
   * can't raise the day's score or turn it into a won day.
   */
  missedOn?: string[];
  done: boolean;
  scheduledDate: string | null;
  /** Optional mini checklist of sub-steps */
  checklist?: ChecklistItem[];
};

export type ActiveTimer = {
  taskId: string | null;
  startedAtTimestamp: number | null;
};

/** Day of week matching Date.prototype.getDay(): 0 = Sun, 1 = Mon ... 6 = Sat */
export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type RoutineIntervalUnit = "days" | "weeks" | "months";

export type RoutineSchedule =
  | { type: "daily" }
  | { type: "weekdays" }
  | { type: "days"; days: WeekdayIndex[] }
  | { type: "interval"; every: number; unit: RoutineIntervalUnit; startDate: string };

export type RoutineDayLog = {
  done: boolean;
  /** Committed seconds for this date (defaults to estimatedMinutes * 60 on checkoff) */
  seconds: number;
};

/** Fixed / recurring task excluded from the 5-task daily cap, sharing quest categories & time tracking. */
export type Routine = {
  id: string;
  title: string;
  questId: string;
  schedule: RoutineSchedule;
  /** Optional scheduled time of day in 24-hour 'HH:MM' format (e.g. '08:30', '18:00') */
  scheduledTime?: string;
  /** Rough default duration in minutes logged on 1-click completion */
  estimatedMinutes: number;
  archived: boolean;
  /** Local ISO date ('YYYY-MM-DD') -> completion & rough/logged seconds */
  logsByDate: Record<string, RoutineDayLog>;
};

export type WeeklyReviewRating = 1 | 2 | 3 | 4 | 5;

export type WeeklyReviewEntry = {
  rating?: WeeklyReviewRating;
  note?: string;
  updatedAt: string;
};

/** Objective numbers frozen at review time so history stays honest after later edits. */
export type DailyReviewSnapshot = {
  plannedCount: number;
  completedCount: number;
  focusSeconds: number;
  floorSeconds: number;
  score: number;
  /** North Star id -> focused seconds that day */
  byNorthStar: Record<string, number>;
};

export type DailyReviewEntry = {
  /** Subjective overall day rating, 1-10 */
  rating?: number;
  plus: string[];
  minus: string[];
  note?: string;
  snapshot?: DailyReviewSnapshot;
  /** Task chosen as tomorrow's #1 First Move */
  firstMoveTaskId?: string;
  firstMoveTitle?: string;
  /** ISO timestamp when "Lock in tomorrow" was pressed */
  lockedAt?: string;
  updatedAt: string;
};

export type FocusSettings = {
  sound: boolean;
  /**
   * Hour (0-6) at which a new Focus day begins. Work, completions and closeouts before this
   * hour count toward the previous day, so a late-night session or closeout lands on the day
   * it belongs to. 0 = midnight.
   */
  dayStartHour: number;
};

export type QuestData = {
  version: 5;
  quests: Quest[];
  tasks: Task[];
  routines?: Routine[];
  activeTimer: ActiveTimer;
  weeklyFloorGoal: number;
  weeklyReviews?: Record<string, WeeklyReviewEntry>;
  /** Daily focus floor in hours */
  dailyFloorGoal?: number;
  /** Local ISO date -> daily closeout */
  dailyReviews?: Record<string, DailyReviewEntry>;
  settings?: FocusSettings;
  /** Last focus day whose "Day won" celebration has played (it plays once per day). */
  dayWonOn?: string;
};

export const DEFAULT_WEEKLY_FLOOR_GOAL = 20;
export const DEFAULT_DAILY_FLOOR_GOAL = 3;
export const MAX_NORTH_STARS = 3;
export const MAX_DAY_START_HOUR = 6;
export const DEFAULT_DAY_START_HOUR = 4;
export const DEFAULT_SETTINGS: FocusSettings = {
  sound: true,
  dayStartHour: DEFAULT_DAY_START_HOUR,
};
export const MAX_OPEN_TASKS_PER_DAY = 5;
export const DEFAULT_ROUTINE_MINUTES = 20;

const TIME_HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Validate a 24-hour 'HH:MM' time-of-day string. */
export function isValidTimeHHMM(value: unknown): value is string {
  return typeof value === "string" && TIME_HHMM_RE.test(value.trim());
}

/** Sort routines chronologically by `scheduledTime` (timed routines first, then untimed in original order). */
export function sortRoutinesByTime(routines: Routine[]): Routine[] {
  return routines
    .map((r, idx) => ({ r, idx }))
    .sort((a, b) => {
      const ta = a.r.scheduledTime;
      const tb = b.r.scheduledTime;
      if (ta && tb) return ta < tb ? -1 : ta > tb ? 1 : a.idx - b.idx;
      if (ta) return -1;
      if (tb) return 1;
      return a.idx - b.idx;
    })
    .map((item) => item.r);
}

const ROUTINE_DAY_ORDER: WeekdayIndex[] = [1, 2, 3, 4, 5, 6, 0];
const ROUTINE_DAY_LABELS: Record<WeekdayIndex, string> = {
  0: "Sun",
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
  6: "Sat",
};

/** Exact integer calendar days between two YYYY-MM-DD dates (DST-safe via UTC midnight). */
export function calendarDaysBetween(startISO: string, targetISO: string): number {
  const [y1, m1, d1] = startISO.split("-").map(Number);
  const [y2, m2, d2] = targetISO.split("-").map(Number);
  const utc1 = Date.UTC(y1!, m1! - 1, d1!);
  const utc2 = Date.UTC(y2!, m2! - 1, d2!);
  return Math.round((utc2 - utc1) / 86_400_000);
}

function daysInCalendarMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

/** Return true if a schedule matches `dateISO` (ignoring archive state). */
export function matchesRoutineScheduleOnDate(schedule: RoutineSchedule, dateISO: string): boolean {
  if (!isValidDateISO(dateISO)) return false;
  if (schedule.type === "daily") return true;
  if (schedule.type === "weekdays") {
    const day = parseLocalDateISO(dateISO).getDay() as WeekdayIndex;
    return day >= 1 && day <= 5;
  }
  if (schedule.type === "days") {
    const day = parseLocalDateISO(dateISO).getDay() as WeekdayIndex;
    return schedule.days.includes(day);
  }
  // Interval mode anchored to `startDate`
  if (!isValidDateISO(schedule.startDate)) return false;
  const every = Math.max(1, Math.floor(schedule.every));
  const diffDays = calendarDaysBetween(schedule.startDate, dateISO);
  if (diffDays < 0) return false;

  if (schedule.unit === "days") {
    return diffDays % every === 0;
  }
  if (schedule.unit === "weeks") {
    return diffDays % (every * 7) === 0;
  }
  // Monthly interval: same day-of-month (clamped for shorter months like Feb 28)
  const [y1, m1, d1] = schedule.startDate.split("-").map(Number);
  const [y2, m2, d2] = dateISO.split("-").map(Number);
  const monthDiff = (y2! - y1!) * 12 + (m2! - m1!);
  if (monthDiff < 0 || monthDiff % every !== 0) return false;
  const clampedDay = Math.min(d1!, daysInCalendarMonth(y2!, m2!));
  return d2 === clampedDay;
}

/** Return true if an active (non-archived) routine is scheduled for `dateISO`. */
export function isRoutineScheduledOnDate(routine: Routine, dateISO: string): boolean {
  if (routine.archived) return false;
  return matchesRoutineScheduleOnDate(routine.schedule, dateISO);
}

/** Compute the next `count` calendar dates on or after `fromISO` matching `schedule`. */
export function getNextScheduledDates(
  schedule: RoutineSchedule,
  fromISO: string,
  count = 3,
): string[] {
  if (!isValidDateISO(fromISO) || count <= 0) return [];
  const results: string[] = [];
  const startCursor =
    schedule.type === "interval" &&
    isValidDateISO(schedule.startDate) &&
    schedule.startDate > fromISO
      ? schedule.startDate
      : fromISO;

  // Bounded search window (up to 400 days or 3 years for multi-month intervals)
  const maxDays = schedule.type === "interval" && schedule.unit === "months" ? 1100 : 400;
  for (let offset = 0; offset <= maxDays && results.length < count; offset += 1) {
    const candidate = addDaysISO(startCursor, offset);
    if (matchesRoutineScheduleOnDate(schedule, candidate)) {
      results.push(candidate);
    }
  }
  return results;
}

/** Human-readable compact schedule label for routine badges (e.g. "Daily", "Every 2 days", "Mon · Wed · Fri"). */
export function formatRoutineSchedule(schedule: RoutineSchedule): string {
  if (schedule.type === "daily") return "Daily";
  if (schedule.type === "weekdays") return "Weekdays";
  if (schedule.type === "interval") {
    const every = Math.max(1, Math.floor(schedule.every));
    if (schedule.unit === "days") {
      return every === 1 ? "Daily" : `Every ${every} days`;
    }
    if (schedule.unit === "weeks") {
      return every === 1 ? "Weekly" : `Every ${every} wks`;
    }
    return every === 1 ? "Monthly" : `Every ${every} mos`;
  }
  const sorted = ROUTINE_DAY_ORDER.filter((d) => schedule.days.includes(d));
  if (sorted.length === 7) return "Daily";
  if (sorted.length === 5 && sorted.every((d) => d >= 1 && d <= 5)) return "Weekdays";
  if (sorted.length === 0) return "Custom";
  return sorted.map((d) => ROUTINE_DAY_LABELS[d]).join(" · ");
}

/** Total committed rough/tracked seconds for a routine within `dateSet`. */
export function routineSecondsOnDates(routine: Routine, dateSet: ReadonlySet<string>): number {
  let total = 0;
  for (const [dateISO, log] of Object.entries(routine.logsByDate)) {
    if (dateSet.has(dateISO) && log && log.seconds > 0) {
      total += Math.floor(log.seconds);
    }
  }
  return total;
}

/** All-time committed seconds for a routine across all recorded days. */
export function routineTotalSeconds(routine: Routine): number {
  let total = 0;
  for (const log of Object.values(routine.logsByDate)) {
    if (log && log.seconds > 0) total += Math.floor(log.seconds);
  }
  return total;
}

/** Completed checkoffs for a routine within `dateSet`. */
export function routineCompletedCountOnDates(
  routine: Routine,
  dateSet: ReadonlySet<string>,
): number {
  let count = 0;
  for (const [dateISO, log] of Object.entries(routine.logsByDate)) {
    if (dateSet.has(dateISO) && log?.done) count += 1;
  }
  return count;
}

/** All-time completed checkoffs for a routine. */
export function routineTotalCompletedCount(routine: Routine): number {
  let count = 0;
  for (const log of Object.values(routine.logsByDate)) {
    if (log?.done) count += 1;
  }
  return count;
}

/** Weekly completion progress (done vs scheduled days) for a routine over a 7-day Mon–Sun week. */
export function routineWeeklyProgress(
  routine: Routine,
  weekDays: string[],
): { done: number; scheduled: number } {
  let done = 0;
  let scheduled = 0;
  for (const dateISO of weekDays) {
    if (isRoutineScheduledOnDate(routine, dateISO)) scheduled += 1;
    if (routine.logsByDate[dateISO]?.done) done += 1;
  }
  return { done, scheduled: Math.max(scheduled, done) };
}

/** Count open (incomplete) one-time tasks scheduled for a specific local ISO date. Backlog (`null`) is uncapped. */
export function openTasksCountForDate(
  tasks: Task[],
  dateISO: string | null,
  excludeTaskId?: string,
): number {
  if (dateISO === null) return 0;
  let count = 0;
  for (const task of tasks) {
    if (task.done) continue;
    if (excludeTaskId && task.id === excludeTaskId) continue;
    if (task.scheduledDate === dateISO) count += 1;
  }
  return count;
}

/** Return true if a new or moved open task can be scheduled on `dateISO` without exceeding `MAX_OPEN_TASKS_PER_DAY`. */
export function canScheduleOpenTaskOnDate(
  tasks: Task[],
  dateISO: string | null,
  excludeTaskId?: string,
): boolean {
  if (dateISO === null) return true;
  return openTasksCountForDate(tasks, dateISO, excludeTaskId) < MAX_OPEN_TASKS_PER_DAY;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LONG_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
});
const SHORT_WEEKDAY_FORMATTER = new Intl.DateTimeFormat("en-US", { weekday: "short" });
const MONTH_YEAR_FORMATTER = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" });
const SHORT_MONTH_FORMATTER = new Intl.DateTimeFormat("en-US", { month: "short" });
const SHORT_MONTH_DAY_FORMATTER = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
});

/** Format a local Date into a calendar-safe YYYY-MM-DD string. */
export function toLocalDateISO(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Clamp any value to a valid day-start hour (integer 0..MAX_DAY_START_HOUR). */
export function normalizeDayStartHour(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_DAY_START_HOUR;
  return Math.min(MAX_DAY_START_HOUR, Math.max(0, Math.floor(value)));
}

/** The day-start hour stored in `data` (or the default). */
export function dayStartHourOf(data: Pick<QuestData, "settings">): number {
  return normalizeDayStartHour(data.settings?.dayStartHour);
}

/**
 * The Focus day a moment belongs to: its local calendar date, or the previous date when the
 * moment falls before `dayStartHour` (e.g. 01:30 with a 4:00 day start counts as yesterday).
 */
export function focusDayISO(at: Date | number = new Date(), dayStartHour: number = 0): string {
  const d = typeof at === "number" ? new Date(at) : at;
  const hour = normalizeDayStartHour(dayStartHour);
  if (hour > 0 && d.getHours() < hour) {
    return toLocalDateISO(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 12));
  }
  return toLocalDateISO(d);
}

/** Validate a YYYY-MM-DD calendar date string without timezone drift. */
export function isValidDateISO(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return false;
  const [yStr, mStr, dStr] = value.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const parsed = new Date(y, m - 1, d);
  return parsed.getFullYear() === y && parsed.getMonth() === m - 1 && parsed.getDate() === d;
}

/** Parse a local calendar ISO string into a Date at local midnight. */
export function parseLocalDateISO(iso: string): Date {
  const [yStr, mStr, dStr] = iso.split("-");
  return new Date(Number(yStr), Number(mStr) - 1, Number(dStr));
}

/** Shift a local calendar ISO date by a number of calendar days. */
export function addDaysISO(iso: string, deltaDays: number): string {
  const base = parseLocalDateISO(iso);
  return toLocalDateISO(new Date(base.getFullYear(), base.getMonth(), base.getDate() + deltaDays));
}

/** Return the Monday ISO date for the calendar week containing `iso`. */
export function getWeekStartISO(iso: string): string {
  const date = parseLocalDateISO(iso);
  const daysSinceMonday = (date.getDay() + 6) % 7;
  return addDaysISO(iso, -daysSinceMonday);
}

/** Return the 7 calendar days (Mon-Sun) for a week offset relative to `todayISO`. */
export function getWeekDaysISO(todayISO: string, weekOffset = 0): string[] {
  const startISO = addDaysISO(getWeekStartISO(todayISO), weekOffset * 7);
  return Array.from({ length: 7 }, (_, i) => addDaysISO(startISO, i));
}

/** Format an ISO date for the Home header (e.g. "Wednesday, November 18"). */
export function formatLongDate(iso: string): string {
  if (!isValidDateISO(iso)) return "";
  return LONG_DATE_FORMATTER.format(parseLocalDateISO(iso));
}

/** Extract short weekday and numeric day for Plan column headings. */
export function formatPlanDayParts(iso: string): { weekday: string; dayNumber: number } {
  const d = parseLocalDateISO(iso);
  return {
    weekday: SHORT_WEEKDAY_FORMATTER.format(d),
    dayNumber: d.getDate(),
  };
}

/** Format the Plan view week navigation heading (e.g. "November 2026"). */
export function formatWeekHeading(weekDays: string[]): string {
  const firstISO = weekDays[0];
  const lastISO = weekDays[weekDays.length - 1];
  if (!firstISO || !lastISO) return "";
  const first = parseLocalDateISO(firstISO);
  const last = parseLocalDateISO(lastISO);
  if (first.getFullYear() === last.getFullYear() && first.getMonth() === last.getMonth()) {
    return MONTH_YEAR_FORMATTER.format(first);
  }
  if (first.getFullYear() === last.getFullYear()) {
    return `${SHORT_MONTH_FORMATTER.format(first)} – ${SHORT_MONTH_FORMATTER.format(last)} ${first.getFullYear()}`;
  }
  return `${SHORT_MONTH_FORMATTER.format(first)} ${first.getFullYear()} – ${SHORT_MONTH_FORMATTER.format(last)} ${last.getFullYear()}`;
}

/** Format a compact label for date dropdowns (e.g. "Wed, Nov 18"). */
export function formatShortDateLabel(iso: string): string {
  if (!isValidDateISO(iso)) return iso;
  return SHORT_MONTH_DAY_FORMATTER.format(parseLocalDateISO(iso));
}

/** Build scheduling options starting from Today forward 14 days, keeping the task's current date if outside. */
export function getDaySelectOptions(todayISO: string, currentDate: string | null): string[] {
  const upcoming = Array.from({ length: 14 }, (_, i) => addDaysISO(todayISO, i));
  if (currentDate && isValidDateISO(currentDate) && !upcoming.includes(currentDate)) {
    return [currentDate, ...upcoming].sort();
  }
  return upcoming;
}

/** Neutral placeholder North Stars. Rename them in the app to your own three directions. */
export const initialQuests: Quest[] = [
  {
    id: "north-1",
    name: "North Star 1",
    color: "violet",
    archived: false,
    why: "Why this direction matters to you",
  },
  {
    id: "north-2",
    name: "North Star 2",
    color: "teal",
    archived: false,
    why: "Why this direction matters to you",
  },
  {
    id: "north-3",
    name: "North Star 3",
    color: "green",
    archived: false,
    why: "Why this direction matters to you",
  },
];

const makeSeedTask = (
  id: string,
  title: string,
  questId: string,
  done: boolean,
  scheduledDate: string | null,
  checklist?: ChecklistItem[],
): Task => ({
  id,
  title,
  questId,
  elapsedSeconds: 0,
  done,
  scheduledDate,
  ...(done && scheduledDate ? { completedOn: scheduledDate } : {}),
  ...(checklist ? { checklist } : {}),
});

/** Build initial seed tasks anchored to real calendar dates with zero predetermined time. */
export function createSeedTasks(todayISO: string = toLocalDateISO()): Task[] {
  const dMinus2 = addDaysISO(todayISO, -2);
  const dMinus1 = addDaysISO(todayISO, -1);
  const dPlus1 = addDaysISO(todayISO, 1);
  const dPlus2 = addDaysISO(todayISO, 2);

  return [
    makeSeedTask("design", "Outline the next milestone", "north-1", false, todayISO, [
      { id: "design-1", title: "Collect inputs", done: true },
      { id: "design-2", title: "Draft the outline", done: false },
      { id: "design-3", title: "Pick the first concrete step", done: false },
    ]),
    makeSeedTask("impression", "Clear one blocker", "north-1", false, todayISO),
    makeSeedTask("essay", "Review this week’s notes", "north-2", false, todayISO),
    makeSeedTask("run", "Practice a new skill for 30 minutes", "north-3", false, todayISO),
    makeSeedTask("chapter", "Read a chapter, take a few notes", "north-3", true, todayISO),
    makeSeedTask("ideas", "Write down three ideas worth pursuing", "north-1", true, todayISO),
    makeSeedTask("explore", "Explore three directions", "north-1", true, dMinus2),
    makeSeedTask("read", "Prepare for the next session", "north-2", true, dMinus2),
    makeSeedTask("prototype", "Build a first rough version", "north-1", true, dMinus1),
    makeSeedTask("hills", "Summarize one topic on a single page", "north-2", true, dMinus1),
    makeSeedTask("polish", "Polish the details that matter", "north-1", false, dPlus1),
    makeSeedTask("publish", "Hand in the weekly assignment", "north-2", false, dPlus1),
    makeSeedTask("longrun", "Deep-dive into something new", "north-3", false, dPlus2),
    makeSeedTask("book", "A slow morning with a good book", "north-3", false, dPlus2),
  ];
}

export function seedData(todayISO: string = toLocalDateISO()): QuestData {
  return {
    version: 5,
    quests: initialQuests.map((q) => ({ ...q })),
    tasks: createSeedTasks(todayISO),
    activeTimer: { taskId: "design", startedAtTimestamp: null },
    weeklyFloorGoal: DEFAULT_WEEKLY_FLOOR_GOAL,
    dailyFloorGoal: DEFAULT_DAILY_FLOOR_GOAL,
  };
}

/** Count of a task's checklist steps (done / total). */
export function checklistProgress(task: Pick<Task, "checklist">): { done: number; total: number } {
  const list = task.checklist ?? [];
  return { done: list.filter((i) => i.done).length, total: list.length };
}

export type DayScorecard = DailyReviewSnapshot & {
  executionPercent: number | null;
  floorPercent: number;
};

/**
 * Objective scorecard for one local calendar day.
 * Execution = completed vs planned (one-time tasks + routines due); Focus = logged seconds vs daily floor.
 * Score (0-100) = 50% execution + 50% focus floor (or 100% focus floor when nothing was planned).
 */
export function computeDayScorecard(
  tasks: Task[],
  routines: Routine[],
  dateISO: string,
  dailyFloorGoalHours: number,
): DayScorecard {
  const dateSet = new Set([dateISO]);
  let plannedCount = 0;
  let completedCount = 0;
  let focusSeconds = 0;
  const byNorthStar: Record<string, number> = {};

  for (const task of tasks) {
    const creditDate = task.done ? (task.completedOn ?? task.scheduledDate) : null;
    const plannedHere =
      task.scheduledDate === dateISO ||
      creditDate === dateISO ||
      Boolean(task.missedOn?.includes(dateISO));
    if (plannedHere) plannedCount += 1;
    if (task.done && creditDate === dateISO) completedCount += 1;
    const secs = taskSecondsOnDates(task, dateSet);
    if (secs > 0) {
      focusSeconds += secs;
      const key = task.questId || "__none__";
      byNorthStar[key] = (byNorthStar[key] ?? 0) + secs;
    }
  }

  for (const routine of routines) {
    const log = routine.logsByDate[dateISO];
    const due = isRoutineScheduledOnDate(routine, dateISO);
    if (due || log?.done) plannedCount += 1;
    if (log?.done) completedCount += 1;
    const secs = log && log.seconds > 0 ? Math.floor(log.seconds) : 0;
    if (secs > 0) {
      focusSeconds += secs;
      const key = routine.questId || "__none__";
      byNorthStar[key] = (byNorthStar[key] ?? 0) + secs;
    }
  }

  const floorHours =
    Number.isFinite(dailyFloorGoalHours) && dailyFloorGoalHours > 0
      ? dailyFloorGoalHours
      : DEFAULT_DAILY_FLOOR_GOAL;
  const floorSeconds = Math.round(floorHours * 3600);
  const floorRatio = floorSeconds > 0 ? Math.min(1, focusSeconds / floorSeconds) : 0;
  const executionRatio = plannedCount > 0 ? Math.min(1, completedCount / plannedCount) : null;
  const score =
    executionRatio === null
      ? Math.round(floorRatio * 100)
      : Math.round(executionRatio * 50 + floorRatio * 50);

  return {
    plannedCount,
    completedCount,
    focusSeconds,
    floorSeconds,
    score,
    byNorthStar,
    executionPercent: executionRatio === null ? null : Math.round(executionRatio * 100),
    floorPercent: floorSeconds > 0 ? Math.round((focusSeconds / floorSeconds) * 100) : 0,
  };
}

/**
 * True when every one-time task planned for `dateISO` is done (and at least one existed).
 * A task carried over unfinished from that day (`missedOn`) means the day wasn't won.
 */
export function isDayWon(tasks: Task[], dateISO: string): boolean {
  const planned = tasks.filter((t) => t.scheduledDate === dateISO);
  const missed = tasks.some(
    (t) => t.missedOn?.includes(dateISO) && !(t.done && t.completedOn === dateISO),
  );
  return !missed && planned.length > 0 && planned.every((t) => t.done);
}

/** Short label for a score: used on rings and history rows. */
export function scoreLabel(score: number): string {
  if (score >= 90) return "Outstanding";
  if (score >= 75) return "Strong";
  if (score >= 50) return "Solid";
  if (score >= 25) return "Slow";
  return "Off day";
}

/** Format seconds upward as MM:SS (or HH:MM:SS once >= 60 minutes). */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = m.toString().padStart(2, "0");
  const ss = r.toString().padStart(2, "0");
  if (h > 0) {
    const hh = h.toString().padStart(2, "0");
    return `${hh}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

/** Total invested deep work seconds including any live running stopwatch delta. */
export function liveElapsedSeconds(task: Task, timer: ActiveTimer, now: number): number {
  if (timer.taskId === task.id && timer.startedAtTimestamp !== null && !task.done) {
    return task.elapsedSeconds + Math.max(0, Math.floor((now - timer.startedAtTimestamp) / 1000));
  }
  return task.elapsedSeconds;
}

/**
 * When a running sprint reaches its target (epoch ms), or null when the timer isn't running
 * on `task`. The sprint counts `minutes` from the task's elapsed `baseSeconds`; `task` must
 * hold the saved (not live) elapsed time.
 */
export function sprintEndsAt(
  task: Task,
  timer: ActiveTimer,
  sprint: { minutes: number; baseSeconds: number },
): number | null {
  if (timer.taskId !== task.id || timer.startedAtTimestamp === null || task.done) return null;
  return (
    timer.startedAtTimestamp +
    (sprint.minutes * 60 + sprint.baseSeconds - task.elapsedSeconds) * 1000
  );
}

/**
 * Split a wall-clock interval `[startMs, endMs]` across Focus day boundaries (local midnight,
 * or `dayStartHour` o'clock when the day starts later). Returns a map of `'YYYY-MM-DD' -> seconds`
 * whose values sum exactly to `Math.max(0, Math.floor((endMs - startMs) / 1000))`.
 */
export function splitIntervalByLocalDate(
  startMs: number,
  endMs: number,
  dayStartHour: number = 0,
): Record<string, number> {
  const totalSeconds = Math.max(0, Math.floor((endMs - startMs) / 1000));
  if (totalSeconds <= 0) return {};

  const hour = normalizeDayStartHour(dayStartHour);
  const result: Record<string, number> = {};
  const effectiveEnd = startMs + totalSeconds * 1000;
  let cursor = startMs;
  let remaining = totalSeconds;
  let guard = 0;

  while (remaining > 0 && guard < 400) {
    const dateISO = focusDayISO(cursor, hour);
    const day = parseLocalDateISO(dateISO);
    const nextBoundary = new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate() + 1,
      hour,
    ).getTime();

    if (effectiveEnd <= nextBoundary) {
      result[dateISO] = (result[dateISO] ?? 0) + remaining;
      remaining = 0;
      break;
    }

    const secondsUntilBoundary = Math.min(
      remaining,
      Math.max(1, Math.round((nextBoundary - cursor) / 1000)),
    );
    result[dateISO] = (result[dateISO] ?? 0) + secondsUntilBoundary;
    remaining -= secondsUntilBoundary;
    cursor = nextBoundary;
    guard += 1;
  }

  return result;
}

/** Most recent missed days kept per task (older ones are dropped). */
export const MAX_MISSED_DAYS = 60;

/** Record that `task` was planned for `dateISO` but carried over unfinished. */
export function markMissedOn(task: Task, dateISO: string): Task {
  if (task.done || task.missedOn?.includes(dateISO)) return task;
  const missedOn = [...(task.missedOn ?? []), dateISO].sort().slice(-MAX_MISSED_DAYS);
  return { ...task, missedOn };
}

/** Sum all positive integer seconds in a per-day time map. */
export function sumTimeByDate(map: Record<string, number> | undefined): number {
  if (!map) return 0;
  let total = 0;
  for (const val of Object.values(map)) {
    if (typeof val === "number" && Number.isFinite(val) && val > 0) {
      total += Math.floor(val);
    }
  }
  return total;
}

/** Merge two per-day time maps, preserving only valid ISO date keys with positive integer seconds. */
export function mergeTimeByDate(
  base: Record<string, number> | undefined,
  delta: Record<string, number>,
): Record<string, number> {
  const merged: Record<string, number> = {};
  for (const source of [base, delta]) {
    if (!source) continue;
    for (const [dateISO, val] of Object.entries(source)) {
      if (
        !isValidDateISO(dateISO) ||
        typeof val !== "number" ||
        !Number.isFinite(val) ||
        val <= 0
      ) {
        continue;
      }
      merged[dateISO] = (merged[dateISO] ?? 0) + Math.floor(val);
    }
  }
  return merged;
}

/**
 * Reconcile a task's `timeByDate` map when the user manually edits `elapsedSeconds`.
 * Positive deltas are added to `anchorDateISO`; negative deltas are deducted from the most recent dates first.
 */
export function reconcileTimeByDate(
  existing: Record<string, number> | undefined,
  nextTotalSeconds: number,
  anchorDateISO: string,
): Record<string, number> | undefined {
  const target = Math.max(0, Math.floor(nextTotalSeconds));
  if (target === 0) return undefined;

  const next: Record<string, number> = {};
  if (existing) {
    for (const [k, v] of Object.entries(existing)) {
      if (isValidDateISO(k) && typeof v === "number" && Number.isFinite(v) && v > 0) {
        next[k] = Math.floor(v);
      }
    }
  }

  const currentTotal = sumTimeByDate(next);
  if (target > currentTotal) {
    const safeAnchor = isValidDateISO(anchorDateISO) ? anchorDateISO : toLocalDateISO();
    next[safeAnchor] = (next[safeAnchor] ?? 0) + (target - currentTotal);
  } else if (target < currentTotal) {
    let toRemove = currentTotal - target;
    const datesDesc = Object.keys(next).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
    for (const dateISO of datesDesc) {
      if (toRemove <= 0) break;
      const available = next[dateISO] ?? 0;
      if (available <= toRemove) {
        delete next[dateISO];
        toRemove -= available;
      } else {
        next[dateISO] = available - toRemove;
        toRemove = 0;
      }
    }
  }

  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * Return the per-day committed seconds map for a task.
 * Falls back cleanly for legacy tasks that only stored `elapsedSeconds` without `timeByDate`.
 */
export function getTaskTimeByDate(task: Task): Record<string, number> {
  if (task.timeByDate) {
    const clean: Record<string, number> = {};
    let hasEntries = false;
    for (const [k, v] of Object.entries(task.timeByDate)) {
      if (isValidDateISO(k) && typeof v === "number" && Number.isFinite(v) && v > 0) {
        clean[k] = Math.floor(v);
        hasEntries = true;
      }
    }
    if (hasEntries) return clean;
  }

  if (task.elapsedSeconds > 0) {
    const fallbackDate = task.completedOn ?? task.scheduledDate;
    if (fallbackDate && isValidDateISO(fallbackDate)) {
      return { [fallbackDate]: Math.floor(task.elapsedSeconds) };
    }
  }

  return {};
}

/** Total committed focus seconds for a task within the given ISO date set. */
export function taskSecondsOnDates(task: Task, dateSet: ReadonlySet<string>): number {
  const byDate = getTaskTimeByDate(task);
  let total = 0;
  for (const [dateISO, secs] of Object.entries(byDate)) {
    if (dateSet.has(dateISO)) {
      total += secs;
    }
  }
  return total;
}

/**
 * Total committed focus hours for the given ISO date list.
 * Counts all committed focus time across tasks (saved on pause, task switch, defer, or completion)
 * and fixed/recurring routines attributed to the exact local calendar dates on which they were logged.
 */
/**
 * `tasks` with the running timer's not-yet-committed session added to the active task's
 * per-day time, split at day boundaries exactly as committing the timer would. Use it for
 * live readouts (Day Ring, today/week hours); returns `tasks` itself when nothing runs.
 */
export function tasksWithLiveTimer(
  tasks: Task[],
  timer: ActiveTimer,
  now: number,
  dayStartHour: number = 0,
): Task[] {
  const { taskId, startedAtTimestamp } = timer;
  if (!taskId || startedAtTimestamp === null) return tasks;
  const delta = splitIntervalByLocalDate(startedAtTimestamp, now, dayStartHour);
  const deltaSeconds = sumTimeByDate(delta);
  if (deltaSeconds <= 0) return tasks;
  return tasks.map((task) => {
    if (task.id !== taskId || task.done) return task;
    const timeByDate = mergeTimeByDate(getTaskTimeByDate(task), delta);
    return { ...task, timeByDate, elapsedSeconds: task.elapsedSeconds + deltaSeconds };
  });
}

/**
 * Committed focus hours on `dates`. The timer arguments are not used: pass
 * `tasksWithLiveTimer(...)` as `tasks` to include a running session.
 */
export function hoursFor(
  tasks: Task[],
  dates: string[],
  _timer?: ActiveTimer,
  _now?: number,
  routines: Routine[] = [],
): number {
  const dateSet = new Set(dates);
  let totalSeconds = 0;

  for (const task of tasks) {
    totalSeconds += taskSecondsOnDates(task, dateSet);
  }
  for (const routine of routines) {
    totalSeconds += routineSecondsOnDates(routine, dateSet);
  }

  return totalSeconds / 3600;
}

/** Up to 3 incomplete tasks scheduled for today (excluding the active task). */
export function upNext(tasks: Task[], activeId: string | null, todayISO: string): Task[] {
  return tasks
    .filter(
      (x) =>
        !x.done && x.scheduledDate !== null && x.scheduledDate <= todayISO && x.id !== activeId,
    )
    .slice(0, 3);
}

export function parseDuration(input: string): number | null {
  const v = input.trim();
  if (!v) return null;
  const rawParts = v.split(":");
  const parts = rawParts.map(Number);
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  const [a = 0, b = 0, c = 0] = parts;
  if (parts.length === 1) return Math.round(a * 60);
  if (parts.length === 2) return a * 60 + b;
  if (parts.length === 3) return a * 3600 + b * 60 + c;
  return null;
}

export type QuestEffortMetrics = {
  completedSteps: number;
  completedSeconds: number;
  sharePercent: number;
};

/** Dynamic cumulative completed steps for a quest (completed tasks + routine checkoffs + preserved historical count). */
export function completedStepsForQuest(
  quest: Quest,
  tasks: Task[],
  routines: Routine[] = [],
): number {
  const historical =
    typeof quest.historicalCompletedSteps === "number" &&
    Number.isFinite(quest.historicalCompletedSteps) &&
    quest.historicalCompletedSteps > 0
      ? Math.floor(quest.historicalCompletedSteps)
      : 0;
  const doneCount = tasks.filter((t) => t.questId === quest.id && t.done).length;
  const routineDoneCount = routines
    .filter((r) => r.questId === quest.id)
    .reduce((sum, r) => sum + routineTotalCompletedCount(r), 0);
  return historical + doneCount + routineDoneCount;
}

/** Total committed focus seconds across all tasks and routines belonging to a quest. */
export function completedSecondsForQuest(
  questId: string,
  tasks: Task[],
  routines: Routine[] = [],
): number {
  let total = 0;
  for (const task of tasks) {
    if (task.questId !== questId) continue;
    const byDateSum = sumTimeByDate(task.timeByDate);
    if (byDateSum > 0) {
      total += byDateSum;
    } else if (task.elapsedSeconds > 0) {
      total += Math.floor(task.elapsedSeconds);
    }
  }
  for (const routine of routines) {
    if (routine.questId !== questId) continue;
    total += routineTotalSeconds(routine);
  }
  return total;
}

/** Format cumulative completed step label with proper singular/plural grammar. */
export function formatCompletedSteps(count: number): string {
  const safe = Math.max(0, Math.floor(count));
  return `${safe} ${safe === 1 ? "step" : "steps"} completed`;
}

/** Format completed quest duration as muted compact hours (or minutes if < 0.05h). */
export function formatCompletedHours(seconds: number): string | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const hours = seconds / 3600;
  if (hours < 0.05) {
    const mins = Math.max(1, Math.round(seconds / 60));
    return `${mins}m`;
  }
  return `${hours.toFixed(1)}h`;
}

/** Format relative effort bar hover tooltip text. */
export function formatEffortTooltip(completedSteps: number, sharePercent: number): string {
  const pct = Number.isFinite(sharePercent) ? Math.round(sharePercent) : 0;
  return `${formatCompletedSteps(completedSteps)} (${pct}% of total completed steps)`;
}

/**
 * Compute open-ended cumulative done metrics and relative effort distribution
 * across all active quests. Returns 0% cleanly when no steps are completed yet.
 */
export function computeQuestEffortMetrics(
  activeQuests: Quest[],
  tasks: Task[],
  routines: Routine[] = [],
): Map<string, QuestEffortMetrics> {
  const rows = activeQuests.map((quest) => ({
    id: quest.id,
    completedSteps: completedStepsForQuest(quest, tasks, routines),
    completedSeconds: completedSecondsForQuest(quest.id, tasks, routines),
  }));
  const totalCompleted = rows.reduce((sum, row) => sum + row.completedSteps, 0);

  const result = new Map<string, QuestEffortMetrics>();
  for (const row of rows) {
    const sharePercent = totalCompleted > 0 ? (row.completedSteps / totalCompleted) * 100 : 0;
    result.set(row.id, {
      completedSteps: row.completedSteps,
      completedSeconds: row.completedSeconds,
      sharePercent,
    });
  }
  return result;
}

/** Return the 7 calendar days (Mon-Sun) starting from a Monday ISO date. */
export function getWeekDaysFromStartISO(weekStartISO: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysISO(weekStartISO, i));
}

/** Format seconds into human-readable hours & minutes for Review displays (e.g. "2h 55m", "45m", "0m"). */
export function formatDurationHM(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0m";
  if (seconds < 60) return "<1m";
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

/** Format signed duration difference vs previous week (e.g. "+1h 20m", "-35m", "0m"). */
export function formatSignedDurationDelta(deltaSeconds: number): string {
  if (!Number.isFinite(deltaSeconds) || Math.abs(deltaSeconds) < 30) return "0m";
  const sign = deltaSeconds > 0 ? "+" : "-";
  return `${sign}${formatDurationHM(Math.abs(deltaSeconds))}`;
}

/** Compact week date range label without noisy year unless the week falls in another year. */
export function formatWeekRangeLabel(weekStartISO: string, todayISO: string): string {
  const start = parseLocalDateISO(weekStartISO);
  const end = parseLocalDateISO(addDaysISO(weekStartISO, 6));
  const todayYear = parseLocalDateISO(todayISO).getFullYear();

  const startMonth = SHORT_MONTH_FORMATTER.format(start);
  const endMonth = SHORT_MONTH_FORMATTER.format(end);
  const sameMonth =
    start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth();
  const sameYearAsToday = start.getFullYear() === todayYear && end.getFullYear() === todayYear;

  if (sameMonth) {
    return sameYearAsToday
      ? `${startMonth} ${start.getDate()} – ${end.getDate()}`
      : `${startMonth} ${start.getDate()} – ${end.getDate()}, ${end.getFullYear()}`;
  }

  if (start.getFullYear() === end.getFullYear()) {
    return sameYearAsToday
      ? `${startMonth} ${start.getDate()} – ${endMonth} ${end.getDate()}`
      : `${startMonth} ${start.getDate()} – ${endMonth} ${end.getDate()}, ${end.getFullYear()}`;
  }

  return `${startMonth} ${start.getDate()}, ${start.getFullYear()} – ${endMonth} ${end.getDate()}, ${end.getFullYear()}`;
}

/** Short single-date label for Recent Weeks chart axes (e.g. "Nov 23"). */
export function formatShortWeekStart(weekStartISO: string): string {
  const d = parseLocalDateISO(weekStartISO);
  return `${SHORT_MONTH_FORMATTER.format(d)} ${d.getDate()}`;
}

/** Relative label for a Monday ISO week start compared to todayISO's week. */
export function formatWeekRelativeTag(weekStartISO: string, todayISO: string): string | null {
  const currentStart = parseLocalDateISO(getWeekStartISO(todayISO));
  const targetStart = parseLocalDateISO(weekStartISO);
  const diffDays = Math.round((currentStart.getTime() - targetStart.getTime()) / 86_400_000);
  const diffWeeks = Math.round(diffDays / 7);
  if (diffWeeks === 0) return "This week";
  if (diffWeeks === 1) return "Last week";
  if (diffWeeks >= 2 && diffWeeks <= 8) return `${diffWeeks}w ago`;
  return null;
}

function taskCreditDate(task: Task): string | null {
  return task.completedOn ?? task.scheduledDate;
}

export type ReviewWeekOption = {
  weekStartISO: string;
  weekEndISO: string;
  rangeLabel: string;
  relativeTag: string | null;
  totalSeconds: number;
  completedSteps: number;
  hasActivity: boolean;
  isCurrentWeek: boolean;
};

/**
 * Build a dynamically bounded descending list of weeks for the Week History Scroller.
 * Never generates meaningless decades — spans from the current week back to the earliest
 * recorded task/review week (with a sensible minimum window of `minWeeks`, default 4).
 */
export function getAvailableReviewWeeks(
  tasks: Task[],
  weeklyReviews: Record<string, WeeklyReviewEntry> | undefined,
  todayISO: string,
  minWeeks = 4,
  routines: Routine[] = [],
): ReviewWeekOption[] {
  const currentWeekStart = getWeekStartISO(todayISO);
  const floorWeekStart = addDaysISO(currentWeekStart, -(Math.max(1, minWeeks) - 1) * 7);
  const hardLimitStart = addDaysISO(currentWeekStart, -104 * 7);

  let earliestWeekStart = floorWeekStart;

  for (const task of tasks) {
    const d = taskCreditDate(task);
    if (d && isValidDateISO(d)) {
      const ws = getWeekStartISO(d);
      if (ws <= currentWeekStart && ws >= hardLimitStart && ws < earliestWeekStart) {
        earliestWeekStart = ws;
      }
    }
    for (const dateISO of Object.keys(getTaskTimeByDate(task))) {
      const ws = getWeekStartISO(dateISO);
      if (ws <= currentWeekStart && ws >= hardLimitStart && ws < earliestWeekStart) {
        earliestWeekStart = ws;
      }
    }
  }

  for (const routine of routines) {
    for (const dateISO of Object.keys(routine.logsByDate)) {
      if (!isValidDateISO(dateISO)) continue;
      const ws = getWeekStartISO(dateISO);
      if (ws <= currentWeekStart && ws >= hardLimitStart && ws < earliestWeekStart) {
        earliestWeekStart = ws;
      }
    }
  }

  if (weeklyReviews) {
    for (const key of Object.keys(weeklyReviews)) {
      if (!isValidDateISO(key)) continue;
      const ws = getWeekStartISO(key);
      if (ws <= currentWeekStart && ws >= hardLimitStart && ws < earliestWeekStart) {
        earliestWeekStart = ws;
      }
    }
  }

  // Pre-aggregate committed time (by work date) and completed steps (by completion date) per week
  const weekTotals = new Map<string, { seconds: number; steps: number }>();
  for (const task of tasks) {
    for (const [dateISO, secs] of Object.entries(getTaskTimeByDate(task))) {
      const ws = getWeekStartISO(dateISO);
      const prev = weekTotals.get(ws) ?? { seconds: 0, steps: 0 };
      weekTotals.set(ws, { seconds: prev.seconds + secs, steps: prev.steps });
    }
    if (task.done) {
      const d = taskCreditDate(task);
      if (d && isValidDateISO(d)) {
        const ws = getWeekStartISO(d);
        const prev = weekTotals.get(ws) ?? { seconds: 0, steps: 0 };
        weekTotals.set(ws, { seconds: prev.seconds, steps: prev.steps + 1 });
      }
    }
  }
  for (const routine of routines) {
    for (const [dateISO, log] of Object.entries(routine.logsByDate)) {
      if (!isValidDateISO(dateISO) || !log) continue;
      const secs = log.seconds > 0 ? Math.floor(log.seconds) : 0;
      const step = log.done ? 1 : 0;
      if (secs === 0 && step === 0) continue;
      const ws = getWeekStartISO(dateISO);
      const prev = weekTotals.get(ws) ?? { seconds: 0, steps: 0 };
      weekTotals.set(ws, { seconds: prev.seconds + secs, steps: prev.steps + step });
    }
  }

  const options: ReviewWeekOption[] = [];
  let cursor = currentWeekStart;
  let guard = 0;
  while (cursor >= earliestWeekStart && guard < 110) {
    const totals = weekTotals.get(cursor) ?? { seconds: 0, steps: 0 };
    const hasNote = Boolean(
      weeklyReviews?.[cursor]?.note?.trim() || weeklyReviews?.[cursor]?.rating,
    );
    options.push({
      weekStartISO: cursor,
      weekEndISO: addDaysISO(cursor, 6),
      rangeLabel: formatWeekRangeLabel(cursor, todayISO),
      relativeTag: formatWeekRelativeTag(cursor, todayISO),
      totalSeconds: totals.seconds,
      completedSteps: totals.steps,
      hasActivity: totals.seconds > 0 || totals.steps > 0 || hasNote,
      isCurrentWeek: cursor === currentWeekStart,
    });
    cursor = addDaysISO(cursor, -7);
    guard += 1;
  }

  return options;
}

export type ReviewDayTaskEntry = {
  id: string;
  title: string;
  questId: string;
  task?: Task;
  isRoutine?: boolean;
  secondsOnDay: number;
  completedOnDay: boolean;
};

export type ReviewDaySummary = {
  dateISO: string;
  weekday: string;
  dayNumber: number;
  totalSeconds: number;
  completedSteps: number;
  tasks: Task[];
  taskEntries: ReviewDayTaskEntry[];
  isToday: boolean;
  isFuture: boolean;
};

export type ReviewQuestSummary = {
  questId: string;
  name: string;
  color: QuestColor;
  totalSeconds: number;
  completedSteps: number;
  sharePercent: number;
};

export type RecentWeekPoint = {
  weekStartISO: string;
  shortLabel: string;
  rangeLabel: string;
  totalSeconds: number;
  completedSteps: number;
  isSelected: boolean;
  isCurrentWeek: boolean;
};

export type WeeklyReviewMetrics = {
  weekStartISO: string;
  weekEndISO: string;
  rangeLabel: string;
  relativeTag: string | null;
  isCurrentWeek: boolean;
  totalSeconds: number;
  floorGoalHours: number;
  floorGoalSeconds: number;
  floorPercent: number;
  previousWeekSeconds: number;
  deltaSeconds: number;
  dailyAverageSeconds: number;
  elapsedDaysInWeek: number;
  activeDaysCount: number;
  completedSteps: number;
  previousWeekSteps: number;
  deltaSteps: number;
  peakDay: ReviewDaySummary | null;
  days: ReviewDaySummary[];
  questBreakdown: ReviewQuestSummary[];
  recentWeeks: RecentWeekPoint[];
  fourWeekAverageSeconds: number;
};

/**
 * Compute all at-a-glance Weekly Review metrics for a selected Monday ISO week start.
 * All percentages and averages are NaN-safe even on completely empty weeks.
 */
export function computeWeeklyReview(
  tasks: Task[],
  quests: Quest[],
  weekStartISO: string,
  weeklyFloorGoal: number,
  todayISO: string,
  recentWindowWeeks = 6,
  routines: Routine[] = [],
): WeeklyReviewMetrics {
  const normalizedStart = getWeekStartISO(weekStartISO);
  const currentWeekStart = getWeekStartISO(todayISO);
  const isCurrentWeek = normalizedStart === currentWeekStart;
  const weekDays = getWeekDaysFromStartISO(normalizedStart);
  const weekEndISO = weekDays[6]!;
  const weekDaySet = new Set(weekDays);

  const prevWeekStart = addDaysISO(normalizedStart, -7);
  const prevWeekDaySet = new Set(getWeekDaysFromStartISO(prevWeekStart));

  const dayTaskEntriesMap = new Map<string, Map<string, ReviewDayTaskEntry>>();
  for (const d of weekDays) dayTaskEntriesMap.set(d, new Map());

  let totalSeconds = 0;
  let completedSteps = 0;
  let previousWeekSeconds = 0;
  let previousWeekSteps = 0;

  const questBuckets = new Map<string, { seconds: number; steps: number }>();
  const weekTotals = new Map<string, { seconds: number; steps: number }>();

  for (const task of tasks) {
    const qKey = task.questId || "__none__";

    // 1. Attribute committed time strictly to the local calendar dates it was worked
    for (const [dateISO, secs] of Object.entries(getTaskTimeByDate(task))) {
      const ws = getWeekStartISO(dateISO);
      const prevW = weekTotals.get(ws) ?? { seconds: 0, steps: 0 };
      weekTotals.set(ws, { seconds: prevW.seconds + secs, steps: prevW.steps });

      if (weekDaySet.has(dateISO)) {
        totalSeconds += secs;
        const bucket = questBuckets.get(qKey) ?? { seconds: 0, steps: 0 };
        questBuckets.set(qKey, { seconds: bucket.seconds + secs, steps: bucket.steps });

        const dayMap = dayTaskEntriesMap.get(dateISO)!;
        const existing = dayMap.get(task.id);
        dayMap.set(task.id, {
          id: task.id,
          title: task.title,
          questId: task.questId,
          task,
          isRoutine: false,
          secondsOnDay: (existing?.secondsOnDay ?? 0) + secs,
          completedOnDay: existing?.completedOnDay ?? false,
        });
      } else if (prevWeekDaySet.has(dateISO)) {
        previousWeekSeconds += secs;
      }
    }

    // 2. Attribute completed step count to the date the task was finished
    if (task.done) {
      const creditDate = taskCreditDate(task);
      if (creditDate && isValidDateISO(creditDate)) {
        const ws = getWeekStartISO(creditDate);
        const prevW = weekTotals.get(ws) ?? { seconds: 0, steps: 0 };
        weekTotals.set(ws, { seconds: prevW.seconds, steps: prevW.steps + 1 });

        if (weekDaySet.has(creditDate)) {
          completedSteps += 1;
          const bucket = questBuckets.get(qKey) ?? { seconds: 0, steps: 0 };
          questBuckets.set(qKey, { seconds: bucket.seconds, steps: bucket.steps + 1 });

          const dayMap = dayTaskEntriesMap.get(creditDate)!;
          const existing = dayMap.get(task.id);
          dayMap.set(task.id, {
            id: task.id,
            title: task.title,
            questId: task.questId,
            task,
            isRoutine: false,
            secondsOnDay: existing?.secondsOnDay ?? 0,
            completedOnDay: true,
          });
        } else if (prevWeekDaySet.has(creditDate)) {
          previousWeekSteps += 1;
        }
      }
    }
  }

  // 3. Attribute fixed/recurring routine logs identically to their recorded calendar dates
  for (const routine of routines) {
    const qKey = routine.questId || "__none__";
    for (const [dateISO, log] of Object.entries(routine.logsByDate)) {
      if (!isValidDateISO(dateISO) || !log) continue;
      const secs = log.seconds > 0 ? Math.floor(log.seconds) : 0;
      const step = log.done ? 1 : 0;
      if (secs === 0 && step === 0) continue;

      const ws = getWeekStartISO(dateISO);
      const prevW = weekTotals.get(ws) ?? { seconds: 0, steps: 0 };
      weekTotals.set(ws, { seconds: prevW.seconds + secs, steps: prevW.steps + step });

      if (weekDaySet.has(dateISO)) {
        totalSeconds += secs;
        completedSteps += step;
        const bucket = questBuckets.get(qKey) ?? { seconds: 0, steps: 0 };
        questBuckets.set(qKey, { seconds: bucket.seconds + secs, steps: bucket.steps + step });

        const dayMap = dayTaskEntriesMap.get(dateISO)!;
        const entryKey = `routine:${routine.id}`;
        dayMap.set(entryKey, {
          id: entryKey,
          title: routine.title,
          questId: routine.questId,
          isRoutine: true,
          secondsOnDay: secs,
          completedOnDay: Boolean(log.done),
        });
      } else if (prevWeekDaySet.has(dateISO)) {
        previousWeekSeconds += secs;
        previousWeekSteps += step;
      }
    }
  }

  const days: ReviewDaySummary[] = weekDays.map((dateISO) => {
    const { weekday, dayNumber } = formatPlanDayParts(dateISO);
    const entries = Array.from(dayTaskEntriesMap.get(dateISO)?.values() ?? []).sort(
      (a, b) =>
        b.secondsOnDay - a.secondsOnDay || Number(b.completedOnDay) - Number(a.completedOnDay),
    );
    const daySeconds = entries.reduce((sum, e) => sum + e.secondsOnDay, 0);
    const dayCompletedSteps = entries.filter((e) => e.completedOnDay).length;
    return {
      dateISO,
      weekday,
      dayNumber,
      totalSeconds: daySeconds,
      completedSteps: dayCompletedSteps,
      tasks: entries.map((e) => e.task).filter((t): t is Task => Boolean(t)),
      taskEntries: entries,
      isToday: dateISO === todayISO,
      isFuture: dateISO > todayISO,
    };
  });

  const elapsedDaysInWeek = isCurrentWeek ? Math.max(1, days.filter((d) => !d.isFuture).length) : 7;
  const activeDaysCount = days.filter((d) => d.totalSeconds > 0 || d.completedSteps > 0).length;
  const dailyAverageSeconds = Math.round(totalSeconds / elapsedDaysInWeek);

  let peakDay: ReviewDaySummary | null = null;
  for (const day of days) {
    if (day.totalSeconds <= 0 && day.completedSteps <= 0) continue;
    if (
      !peakDay ||
      day.totalSeconds > peakDay.totalSeconds ||
      (day.totalSeconds === peakDay.totalSeconds && day.completedSteps > peakDay.completedSteps)
    ) {
      peakDay = day;
    }
  }

  const questLookup = new Map(quests.map((q) => [q.id, q]));
  const questBreakdown: ReviewQuestSummary[] = [];
  for (const [qKey, bucket] of questBuckets.entries()) {
    const quest = qKey === "__none__" ? undefined : questLookup.get(qKey);
    const sharePercent =
      totalSeconds > 0
        ? (bucket.seconds / totalSeconds) * 100
        : completedSteps > 0
          ? (bucket.steps / completedSteps) * 100
          : 0;
    questBreakdown.push({
      questId: qKey,
      name: quest?.name ?? "General",
      color: quest?.color ?? "glacier",
      totalSeconds: bucket.seconds,
      completedSteps: bucket.steps,
      sharePercent,
    });
  }
  questBreakdown.sort(
    (a, b) => b.totalSeconds - a.totalSeconds || b.completedSteps - a.completedSteps,
  );

  // Recent weeks trend window (chronological oldest -> newest)
  const windowSize = Math.max(4, recentWindowWeeks);
  const windowEndStart =
    normalizedStart < addDaysISO(currentWeekStart, -(windowSize - 1) * 7)
      ? normalizedStart
      : currentWeekStart;

  const recentWeeks: RecentWeekPoint[] = [];
  for (let i = windowSize - 1; i >= 0; i -= 1) {
    const ws = addDaysISO(windowEndStart, -i * 7);
    const totals = weekTotals.get(ws) ?? { seconds: 0, steps: 0 };
    recentWeeks.push({
      weekStartISO: ws,
      shortLabel: formatShortWeekStart(ws),
      rangeLabel: formatWeekRangeLabel(ws, todayISO),
      totalSeconds: totals.seconds,
      completedSteps: totals.steps,
      isSelected: ws === normalizedStart,
      isCurrentWeek: ws === currentWeekStart,
    });
  }

  // Trailing 4-week average ending at the selected week
  let fourWeekSum = 0;
  for (let i = 0; i < 4; i += 1) {
    const ws = addDaysISO(normalizedStart, -i * 7);
    fourWeekSum += weekTotals.get(ws)?.seconds ?? 0;
  }
  const fourWeekAverageSeconds = Math.round(fourWeekSum / 4);

  const floorGoalHours =
    Number.isFinite(weeklyFloorGoal) && weeklyFloorGoal > 0
      ? weeklyFloorGoal
      : DEFAULT_WEEKLY_FLOOR_GOAL;
  const floorGoalSeconds = Math.round(floorGoalHours * 3600);
  const floorPercent =
    floorGoalSeconds > 0 ? Math.round((totalSeconds / floorGoalSeconds) * 100) : 0;

  return {
    weekStartISO: normalizedStart,
    weekEndISO,
    rangeLabel: formatWeekRangeLabel(normalizedStart, todayISO),
    relativeTag: formatWeekRelativeTag(normalizedStart, todayISO),
    isCurrentWeek,
    totalSeconds,
    floorGoalHours,
    floorGoalSeconds,
    floorPercent,
    previousWeekSeconds,
    deltaSeconds: totalSeconds - previousWeekSeconds,
    dailyAverageSeconds,
    elapsedDaysInWeek,
    activeDaysCount,
    completedSteps,
    previousWeekSteps,
    deltaSteps: completedSteps - previousWeekSteps,
    peakDay,
    days,
    questBreakdown,
    recentWeeks,
    fourWeekAverageSeconds,
  };
}

export type InlineQuestTagResult = {
  quest: Quest | null;
  cleanTitle: string;
};

/**
 * Parse an inline `#tag` (e.g. `#1`, `#2`, `#3`, or a North Star name prefix) against active North Stars.
 * Matches North Star slot index or name prefixes case-insensitively, returning the matched item
 * and the title with matched `#tag` tokens stripped.
 */
export function parseInlineQuestTag(input: string, activeQuests: Quest[]): InlineQuestTagResult {
  const candidates = activeQuests.filter((q) => !q.archived);
  if (!input || candidates.length === 0) {
    return { quest: null, cleanTitle: input.trim() };
  }

  const tagRe = /(^|\s)#([\p{L}\p{N}_-]+)(?=\s|$)/gu;
  let matchedQuest: Quest | null = null;
  const removals: Array<{ start: number; end: number }> = [];

  for (const match of input.matchAll(tagRe)) {
    const rawToken = match[2];
    if (!rawToken) continue;
    const query = rawToken.toLowerCase();

    let bestQuest: Quest | null = null;
    let bestScore = 0;

    // `#1`, `#2`, `#3` pick North Stars by position
    if (/^[1-9]$/.test(query)) {
      const byIndex = candidates[Number(query) - 1];
      if (byIndex) {
        bestQuest = byIndex;
        bestScore = 4;
      }
    }

    for (const q of candidates) {
      const nameLower = q.name.trim().toLowerCase();
      if (!nameLower) continue;
      const words = nameLower.split(/[\s&/·_-]+/).filter(Boolean);

      let score = 0;
      if (nameLower === query || words.some((w) => w === query)) {
        score = 3;
      } else if (nameLower.startsWith(query)) {
        score = 2;
      } else if (words.some((w) => w.startsWith(query))) {
        score = 1;
      }

      if (score > bestScore) {
        bestScore = score;
        bestQuest = q;
      }
    }

    if (bestQuest && match.index !== undefined) {
      matchedQuest = bestQuest;
      const leadingSpaceLen = match[1]?.length ?? 0;
      const start = match.index + leadingSpaceLen;
      const end = match.index + match[0].length;
      removals.push({ start, end });
    }
  }

  if (!matchedQuest || removals.length === 0) {
    return { quest: null, cleanTitle: input.trim() };
  }

  let result = "";
  let cursor = 0;
  for (const { start, end } of removals) {
    result += input.slice(cursor, start);
    cursor = end;
  }
  result += input.slice(cursor);

  return {
    quest: matchedQuest,
    cleanTitle: result.replace(/\s{2,}/g, " ").trim(),
  };
}
