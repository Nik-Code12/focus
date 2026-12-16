import {
  addDaysISO,
  canScheduleOpenTaskOnDate,
  computeDayScorecard,
  DEFAULT_DAILY_FLOOR_GOAL,
  DEFAULT_ROUTINE_MINUTES,
  DEFAULT_SETTINGS,
  DEFAULT_WEEKLY_FLOOR_GOAL,
  dayStartHourOf,
  focusDayISO,
  getTaskTimeByDate,
  getWeekStartISO,
  isDayWon,
  isValidDateISO,
  isValidTimeHHMM,
  MAX_NORTH_STARS,
  markMissedOn,
  MAX_MISSED_DAYS,
  mergeTimeByDate,
  normalizeDayStartHour,
  questColors,
  reconcileTimeByDate,
  seedData,
  splitIntervalByLocalDate,
  sumTimeByDate,
  tasksWithLiveTimer,
  toLocalDateISO,
  type ActiveTimer,
  type ChecklistItem,
  type DailyReviewEntry,
  type DailyReviewSnapshot,
  type FocusSettings,
  type Quest,
  type QuestColor,
  type QuestData,
  type Routine,
  type RoutineDayLog,
  type RoutineIntervalUnit,
  type RoutineSchedule,
  type Task,
  type WeekdayIndex,
  type WeeklyReviewEntry,
  type WeeklyReviewRating,
} from "@/lib/quest-model";

export const STORAGE_KEY = "focus-data-v5";
const LEGACY_KEYS = ["quest-data-v2", "quest-data-v3", "quest-data-v4"];

function normalizeQuest(raw: unknown): Quest | null {
  if (!raw || typeof raw !== "object") return null;
  const q = raw as Partial<Quest>;
  if (typeof q.id !== "string" || !q.id) return null;
  const color: QuestColor = questColors.includes(q.color as QuestColor)
    ? (q.color as QuestColor)
    : "glacier";
  const historicalCompletedSteps =
    typeof q.historicalCompletedSteps === "number" &&
    Number.isFinite(q.historicalCompletedSteps) &&
    q.historicalCompletedSteps > 0
      ? Math.floor(q.historicalCompletedSteps)
      : undefined;

  const why = typeof q.why === "string" && q.why.trim() ? q.why.trim().slice(0, 140) : undefined;

  return {
    id: q.id,
    name: String(q.name ?? ""),
    color,
    archived: Boolean(q.archived),
    ...(why ? { why } : {}),
    ...(historicalCompletedSteps ? { historicalCompletedSteps } : {}),
  };
}

function normalizeChecklist(raw: unknown): ChecklistItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const items: ChecklistItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Partial<ChecklistItem>;
    const title = String(item.title ?? "")
      .trim()
      .slice(0, 200);
    if (!title) continue;
    items.push({
      id: typeof item.id === "string" && item.id ? item.id : `step-${items.length}-${title.length}`,
      title,
      done: Boolean(item.done),
    });
  }
  return items.length > 0 ? items : undefined;
}

function cleanChips(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim().slice(0, 120))
    .filter(Boolean)
    .slice(0, 12);
}

function normalizeSnapshot(raw: unknown): DailyReviewSnapshot | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const s = raw as Partial<DailyReviewSnapshot>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
  const byNorthStar: Record<string, number> = {};
  if (s.byNorthStar && typeof s.byNorthStar === "object") {
    for (const [k, v] of Object.entries(s.byNorthStar)) {
      if (num(v) > 0) byNorthStar[k] = Math.floor(num(v));
    }
  }
  return {
    plannedCount: Math.floor(num(s.plannedCount)),
    completedCount: Math.floor(num(s.completedCount)),
    focusSeconds: Math.floor(num(s.focusSeconds)),
    floorSeconds: Math.floor(num(s.floorSeconds)),
    score: Math.min(100, Math.round(num(s.score))),
    byNorthStar,
  };
}

function normalizeDailyReviews(raw: unknown): Record<string, DailyReviewEntry> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const entries: Record<string, DailyReviewEntry> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!isValidDateISO(key) || !val || typeof val !== "object") continue;
    const item = val as Partial<DailyReviewEntry>;
    const rating =
      typeof item.rating === "number" &&
      Number.isInteger(item.rating) &&
      item.rating >= 1 &&
      item.rating <= 10
        ? item.rating
        : undefined;
    const note =
      typeof item.note === "string" && item.note.trim() ? item.note.slice(0, 500) : undefined;
    const snapshot = normalizeSnapshot(item.snapshot);
    entries[key] = {
      ...(rating !== undefined ? { rating } : {}),
      plus: cleanChips(item.plus),
      minus: cleanChips(item.minus),
      ...(note ? { note } : {}),
      ...(snapshot ? { snapshot } : {}),
      ...(typeof item.firstMoveTaskId === "string" && item.firstMoveTaskId
        ? { firstMoveTaskId: item.firstMoveTaskId }
        : {}),
      ...(typeof item.firstMoveTitle === "string" && item.firstMoveTitle
        ? { firstMoveTitle: item.firstMoveTitle.slice(0, 200) }
        : {}),
      ...(typeof item.lockedAt === "string" && item.lockedAt ? { lockedAt: item.lockedAt } : {}),
      updatedAt:
        typeof item.updatedAt === "string" && item.updatedAt
          ? item.updatedAt
          : new Date().toISOString(),
    };
  }
  return Object.keys(entries).length > 0 ? entries : undefined;
}

function normalizeSettings(raw: unknown): FocusSettings | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const s = raw as Partial<FocusSettings>;
  return {
    sound: s.sound === undefined ? DEFAULT_SETTINGS.sound : Boolean(s.sound),
    dayStartHour: normalizeDayStartHour(s.dayStartHour),
  };
}

function normalizeTimeByDate(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const clean: Record<string, number> = {};
  let count = 0;
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!isValidDateISO(key) || typeof val !== "number" || !Number.isFinite(val) || val <= 0) {
      continue;
    }
    const secs = Math.floor(val);
    if (secs > 0) {
      clean[key] = secs;
      count += 1;
    }
  }
  return count > 0 ? clean : undefined;
}

function normalizeTask(raw: Task): Task {
  const rawElapsed =
    typeof raw.elapsedSeconds === "number" &&
    Number.isFinite(raw.elapsedSeconds) &&
    raw.elapsedSeconds >= 0
      ? Math.floor(raw.elapsedSeconds)
      : 0;
  const scheduledDate = isValidDateISO(raw.scheduledDate) ? raw.scheduledDate : null;
  const completedOn = isValidDateISO(raw.completedOn) ? raw.completedOn : undefined;
  const rankedOn = isValidDateISO(raw.rankedOn) ? raw.rankedOn : undefined;
  const missedOn = Array.isArray(raw.missedOn)
    ? [...new Set(raw.missedOn.filter(isValidDateISO))].sort().slice(-MAX_MISSED_DAYS)
    : [];

  let timeByDate = normalizeTimeByDate(raw.timeByDate);
  let elapsedSeconds = rawElapsed;

  if (timeByDate) {
    elapsedSeconds = sumTimeByDate(timeByDate);
  } else if (rawElapsed > 0) {
    const fallbackDate = completedOn ?? scheduledDate;
    if (fallbackDate) {
      timeByDate = { [fallbackDate]: rawElapsed };
    }
  }

  const checklist = normalizeChecklist(raw.checklist);

  return {
    id: String(raw.id),
    title: String(raw.title ?? ""),
    questId: String(raw.questId ?? ""),
    elapsedSeconds,
    ...(timeByDate ? { timeByDate } : {}),
    ...(completedOn ? { completedOn } : {}),
    ...(rankedOn ? { rankedOn } : {}),
    ...(missedOn.length > 0 ? { missedOn } : {}),
    done: Boolean(raw.done),
    scheduledDate,
    ...(checklist ? { checklist } : {}),
  };
}

function normalizeRoutineSchedule(
  raw: unknown,
  fallbackDateISO: string = toLocalDateISO(),
): RoutineSchedule {
  if (!raw || typeof raw !== "object") return { type: "daily" };
  const s = raw as {
    type?: unknown;
    days?: unknown;
    every?: unknown;
    unit?: unknown;
    startDate?: unknown;
  };
  if (s.type === "weekdays") return { type: "weekdays" };
  if (s.type === "days" && Array.isArray(s.days)) {
    const validDays = Array.from(
      new Set(
        s.days.filter(
          (d): d is WeekdayIndex =>
            typeof d === "number" && Number.isInteger(d) && d >= 0 && d <= 6,
        ),
      ),
    );
    return validDays.length > 0 ? { type: "days", days: validDays } : { type: "daily" };
  }
  if (s.type === "interval") {
    const rawEvery =
      typeof s.every === "number" && Number.isFinite(s.every) ? Math.floor(s.every) : 2;
    const every = Math.max(1, Math.min(365, rawEvery));
    const unit: RoutineIntervalUnit = s.unit === "weeks" || s.unit === "months" ? s.unit : "days";
    const startDate = isValidDateISO(s.startDate)
      ? s.startDate
      : isValidDateISO(fallbackDateISO)
        ? fallbackDateISO
        : toLocalDateISO();
    return { type: "interval", every, unit, startDate };
  }
  return { type: "daily" };
}

function normalizeRoutine(
  raw: unknown,
  fallbackDateISO: string = toLocalDateISO(),
): Routine | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<Routine>;
  if (typeof r.id !== "string" || !r.id) return null;
  const title = String(r.title ?? "").trim();
  if (!title) return null;
  const estimatedMinutes =
    typeof r.estimatedMinutes === "number" &&
    Number.isFinite(r.estimatedMinutes) &&
    r.estimatedMinutes >= 0
      ? Math.round(r.estimatedMinutes)
      : DEFAULT_ROUTINE_MINUTES;

  const logsByDate: Record<string, RoutineDayLog> = {};
  if (r.logsByDate && typeof r.logsByDate === "object" && !Array.isArray(r.logsByDate)) {
    for (const [dateISO, val] of Object.entries(r.logsByDate)) {
      if (!isValidDateISO(dateISO) || !val || typeof val !== "object") continue;
      const item = val as Partial<RoutineDayLog>;
      const done = Boolean(item.done);
      const seconds =
        typeof item.seconds === "number" && Number.isFinite(item.seconds) && item.seconds > 0
          ? Math.floor(item.seconds)
          : 0;
      if (done || seconds > 0) {
        logsByDate[dateISO] = { done, seconds };
      }
    }
  }

  const scheduledTime = isValidTimeHHMM(r.scheduledTime) ? r.scheduledTime.trim() : undefined;

  return {
    id: r.id,
    title,
    questId: String(r.questId ?? ""),
    schedule: normalizeRoutineSchedule(r.schedule, fallbackDateISO),
    ...(scheduledTime ? { scheduledTime } : {}),
    estimatedMinutes,
    archived: Boolean(r.archived),
    logsByDate,
  };
}

function normalizeWeeklyReviews(raw: unknown): Record<string, WeeklyReviewEntry> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const entries: Record<string, WeeklyReviewEntry> = {};
  let count = 0;

  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!isValidDateISO(key) || !val || typeof val !== "object") continue;
    const item = val as Partial<WeeklyReviewEntry>;
    const normalizedKey = getWeekStartISO(key);
    const rating =
      typeof item.rating === "number" &&
      Number.isInteger(item.rating) &&
      item.rating >= 1 &&
      item.rating <= 5
        ? (item.rating as WeeklyReviewRating)
        : undefined;
    const note = typeof item.note === "string" ? item.note.slice(0, 500) : undefined;
    const updatedAt =
      typeof item.updatedAt === "string" && item.updatedAt
        ? item.updatedAt
        : new Date().toISOString();

    if (rating === undefined && (!note || !note.trim())) continue;
    entries[normalizedKey] = {
      ...(rating !== undefined ? { rating } : {}),
      ...(note && note.trim() ? { note } : {}),
      updatedAt,
    };
    count += 1;
  }

  return count > 0 ? entries : undefined;
}

/** Snapshot legacy `elapsedSeconds` into `timeByDate` before changing a task's `scheduledDate`. */
function preserveTimeByDate(task: Task): Task {
  if (task.timeByDate || task.elapsedSeconds <= 0) return task;
  const existing = getTaskTimeByDate(task);
  return Object.keys(existing).length > 0 ? { ...task, timeByDate: existing } : task;
}

/**
 * An unfinished task moved off `todayISO` (to a later day, an earlier one or the Backlog)
 * still counts as planned-but-missed for today, so moving it can't win the day or lift
 * the score. Undo puts the task back as it was, mark included.
 */
function markMissedIfMovedOffToday(before: Task, after: Task, todayISO: string): Task {
  return !before.done &&
    !after.done &&
    before.scheduledDate === todayISO &&
    after.scheduledDate !== todayISO
    ? markMissedOn(after, todayISO)
    : after;
}

/** Roll incomplete tasks scheduled before `todayISO` into Today's queue without displacing already-ranked Today tasks. */
export function rolloverTasks(data: QuestData, todayISO: string): QuestData {
  const rankedToday: Task[] = [];
  const overdue: Task[] = [];
  const rest: Task[] = [];

  for (const task of data.tasks) {
    if (!task.done && task.scheduledDate !== null && task.scheduledDate < todayISO) {
      const preserved = preserveTimeByDate(task);
      const { rankedOn: _clearedRank, ...clean } = markMissedOn(preserved, task.scheduledDate);
      overdue.push({ ...clean, scheduledDate: todayISO });
    } else if (!task.done && task.scheduledDate === todayISO && task.rankedOn === todayISO) {
      rankedToday.push(task);
    } else {
      rest.push(task);
    }
  }

  if (overdue.length === 0) return data;

  const nextTasks = [...rankedToday, ...overdue, ...rest];
  const activeTimer =
    data.activeTimer.startedAtTimestamp === null &&
    (!data.activeTimer.taskId ||
      !nextTasks.some((t) => t.id === data.activeTimer.taskId && !t.done))
      ? maybePromoteTopTodayTask(nextTasks, data.activeTimer, todayISO, true)
      : data.activeTimer;

  return {
    ...data,
    tasks: nextTasks,
    activeTimer,
  };
}

/**
 * Normalize raw stored data and bring it up to `todayISO` (rollover + First Move).
 * When `todayISO` is omitted it is derived from the current time and the data's own
 * day-start hour, so the caller doesn't need the settings before the data is loaded.
 */
export function parseAndNormalizeData(raw: unknown, todayArg?: string): QuestData | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<QuestData>;
  if (!Array.isArray(candidate.tasks) || !Array.isArray(candidate.quests)) {
    return null;
  }
  const settings = normalizeSettings(candidate.settings);
  const todayISO =
    todayArg ?? focusDayISO(Date.now(), settings?.dayStartHour ?? DEFAULT_SETTINGS.dayStartHour);

  const quests = candidate.quests
    .map((q) => normalizeQuest(q))
    .filter((q): q is Quest => q !== null);
  const tasks = candidate.tasks.map((t) => normalizeTask(t as Task));
  const activeTask = tasks.find((t) => t.id === candidate.activeTimer?.taskId && !t.done);
  const startedAtTimestamp =
    activeTask && typeof candidate.activeTimer?.startedAtTimestamp === "number"
      ? candidate.activeTimer.startedAtTimestamp
      : null;
  const fallbackTopToday = !activeTask
    ? tasks.find((t) => !t.done && t.scheduledDate === todayISO)
    : undefined;

  const weeklyReviews = normalizeWeeklyReviews(candidate.weeklyReviews);
  const dailyReviews = normalizeDailyReviews(candidate.dailyReviews);
  const dailyFloorGoal =
    typeof candidate.dailyFloorGoal === "number" &&
    Number.isFinite(candidate.dailyFloorGoal) &&
    candidate.dailyFloorGoal > 0
      ? candidate.dailyFloorGoal
      : DEFAULT_DAILY_FLOOR_GOAL;
  const routines = Array.isArray(candidate.routines)
    ? candidate.routines
        .map((r) => normalizeRoutine(r, todayISO))
        .filter((r): r is Routine => r !== null)
    : undefined;

  const normalized: QuestData = {
    version: 5,
    quests,
    tasks,
    ...(routines && routines.length > 0 ? { routines } : {}),
    activeTimer: {
      taskId: activeTask ? activeTask.id : (fallbackTopToday?.id ?? null),
      startedAtTimestamp,
    },
    weeklyFloorGoal:
      typeof candidate.weeklyFloorGoal === "number" &&
      Number.isFinite(candidate.weeklyFloorGoal) &&
      candidate.weeklyFloorGoal > 0
        ? candidate.weeklyFloorGoal
        : DEFAULT_WEEKLY_FLOOR_GOAL,
    ...(weeklyReviews ? { weeklyReviews } : {}),
    dailyFloorGoal,
    ...(dailyReviews ? { dailyReviews } : {}),
    ...(settings ? { settings } : {}),
    ...(isValidDateISO(candidate.dayWonOn) ? { dayWonOn: candidate.dayWonOn } : {}),
  };

  return beginDay(normalized, todayISO);
}

/**
 * Bring data up to `todayISO`: roll unfinished past tasks into today, load yesterday's locked
 * #1 First Move into the Focus Pod, and if the pod would otherwise be empty, load today's top
 * task. Runs on load and whenever the running app crosses into a new Focus day.
 */
export function beginDay(data: QuestData, todayISO: string): QuestData {
  let next = promoteFirstMove(rolloverTasks(data, todayISO), todayISO);
  if (next.activeTimer.startedAtTimestamp === null) {
    const activeId = next.activeTimer.taskId;
    const hasOpenActive = Boolean(activeId) && next.tasks.some((t) => t.id === activeId && !t.done);
    if (!hasOpenActive) {
      const top = next.tasks.find((t) => !t.done && t.scheduledDate === todayISO);
      if (top) next = { ...next, activeTimer: { taskId: top.id, startedAtTimestamp: null } };
    }
  }
  return next;
}

/**
 * If yesterday's closeout locked in a #1 First Move that is still open today,
 * load it into the Focus Pod (only while the timer is paused).
 */
export function promoteFirstMove(data: QuestData, todayISO: string): QuestData {
  if (data.activeTimer.startedAtTimestamp !== null) return data;
  const yesterday = addDaysISO(todayISO, -1);
  const firstMoveId = data.dailyReviews?.[yesterday]?.firstMoveTaskId;
  if (!firstMoveId || data.activeTimer.taskId === firstMoveId) return data;
  const task = data.tasks.find((t) => t.id === firstMoveId);
  if (!task || task.done || task.scheduledDate !== todayISO) return data;
  // Only promote once per day: if the user already started something else today, keep it.
  const workedToday = data.tasks.some((t) => getTaskTimeByDate(t)[todayISO]);
  if (workedToday) return data;
  return { ...data, activeTimer: { taskId: firstMoveId, startedAtTimestamp: null } };
}

export function loadData(todayISO?: string): QuestData {
  if (typeof window === "undefined") {
    return seedData(todayISO ?? focusDayISO(Date.now(), DEFAULT_SETTINGS.dayStartHour));
  }
  try {
    for (const key of LEGACY_KEYS) {
      window.localStorage.removeItem(key);
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const seedDay = todayISO ?? focusDayISO(Date.now(), DEFAULT_SETTINGS.dayStartHour);
    if (!raw) return seedData(seedDay);
    const parsed = JSON.parse(raw) as QuestData;
    if (parsed?.version !== 5) return seedData(seedDay);
    return parseAndNormalizeData(parsed, todayISO) ?? seedData(seedDay);
  } catch {
    return seedData(todayISO ?? focusDayISO(Date.now(), DEFAULT_SETTINGS.dayStartHour));
  }
}

export function saveLocalData(data: QuestData) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* storage full or blocked */
  }
}

/*
 * Disk persistence safety rules:
 * 1. Nothing is written to disk until the disk copy has been read successfully
 *    (or the server confirmed no data file exists yet). Until then the window may be
 *    showing localStorage or demo seed data, which must never replace the real file.
 * 2. Writes are serialized: at most one POST is in flight, and only the latest
 *    snapshot is queued behind it, so an older snapshot can never land last.
 */
let diskWritesEnabled = false;
let diskWriteInFlight = false;
let queuedDiskBody: string | null = null;
let diskWriteListener: ((ok: boolean) => void) | null = null;

/** Allow or block disk writes. Called by the provider once the disk copy has been read. */
export function setDiskWritesEnabled(enabled: boolean) {
  diskWritesEnabled = enabled;
  if (!enabled) queuedDiskBody = null;
}

/** Receive the outcome of every disk write (used for the "not saved" banner). */
export function setDiskWriteListener(listener: ((ok: boolean) => void) | null) {
  diskWriteListener = listener;
}

function flushDiskWrites() {
  if (diskWriteInFlight || queuedDiskBody === null) return;
  if (typeof window === "undefined" || typeof window.fetch !== "function") return;
  const body = queuedDiskBody;
  queuedDiskBody = null;
  diskWriteInFlight = true;
  let request: Promise<Response>;
  try {
    request = window.fetch("/api/data", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
  } catch (err) {
    request = Promise.reject(err);
  }
  void request
    .then(
      (res) => diskWriteListener?.(res.ok),
      () => diskWriteListener?.(false),
    )
    .finally(() => {
      diskWriteInFlight = false;
      flushDiskWrites();
    });
}

export function saveDiskData(data: QuestData) {
  if (!diskWritesEnabled) return;
  queuedDiskBody = JSON.stringify(data);
  flushDiskWrites();
}

export function saveData(data: QuestData) {
  saveLocalData(data);
  saveDiskData(data);
}

export type DiskSyncResult =
  /** Disk copy read. `data` is null when no data file exists yet (fresh install). */
  | { status: "ready"; data: QuestData | null }
  /** No disk API here (plain web build or tests): run on localStorage only. */
  | { status: "unavailable" }
  /** The disk API exists but the file could not be read: never write over it. */
  | { status: "error"; message: string };

export async function syncWithDiskOnStartup(todayISO?: string): Promise<DiskSyncResult> {
  if (typeof window === "undefined" || typeof window.fetch !== "function") {
    return { status: "unavailable" };
  }
  let res: Response;
  try {
    res = await window.fetch("/api/data", {
      method: "GET",
      headers: { Accept: "application/json" },
    });
  } catch {
    return { status: "unavailable" };
  }
  const contentType = res.headers.get("content-type") ?? "";
  if (res.status === 404 || (res.ok && !contentType.includes("application/json"))) {
    return { status: "unavailable" };
  }
  if (!res.ok) {
    return { status: "error", message: `The data file could not be read (HTTP ${res.status}).` };
  }
  let payload: { exists?: boolean; data?: unknown };
  try {
    payload = (await res.json()) as { exists?: boolean; data?: unknown };
  } catch {
    return { status: "error", message: "The data file could not be read (invalid response)." };
  }
  if (payload?.exists === false) return { status: "ready", data: null };
  if (payload?.exists && payload.data) {
    const normalized = parseAndNormalizeData(payload.data, todayISO);
    if (normalized) return { status: "ready", data: normalized };
    return { status: "error", message: "The data file is not valid Focus data." };
  }
  return { status: "error", message: "The data file could not be read (unexpected response)." };
}

/** Fold running wall-clock timer time into the task's per-day `timeByDate` ledger & `elapsedSeconds`, then pause. */
function commitTimer(data: QuestData, now: number): QuestData {
  const { taskId, startedAtTimestamp } = data.activeTimer;
  if (!taskId || startedAtTimestamp === null) return data;

  const deltaByDate = splitIntervalByLocalDate(startedAtTimestamp, now, dayStartHourOf(data));
  const deltaSeconds = sumTimeByDate(deltaByDate);

  return {
    ...data,
    tasks: data.tasks.map((x) => {
      if (x.id !== taskId) return x;
      if (deltaSeconds <= 0) return x;
      const existingByDate = getTaskTimeByDate(x);
      const nextTimeByDate = mergeTimeByDate(existingByDate, deltaByDate);
      const nextElapsed = Math.max(x.elapsedSeconds + deltaSeconds, sumTimeByDate(nextTimeByDate));
      return {
        ...x,
        elapsedSeconds: nextElapsed,
        ...(Object.keys(nextTimeByDate).length > 0 ? { timeByDate: nextTimeByDate } : {}),
      };
    }),
    activeTimer: { taskId, startedAtTimestamp: null },
  };
}

function maybePromoteTopTodayTask(
  tasks: Task[],
  activeTimer: ActiveTimer,
  todayISO: string,
  promoteTopIfPaused: boolean,
): ActiveTimer {
  if (!promoteTopIfPaused || activeTimer.startedAtTimestamp !== null) return activeTimer;
  const topToday = tasks.find((t) => !t.done && t.scheduledDate === todayISO);
  return topToday ? { taskId: topToday.id, startedAtTimestamp: null } : activeTimer;
}

/**
 * When a task sitting in the paused Focus Pod is moved off Today, swap the pod to the next
 * open Today task — or clear it if none remain — so a moved task doesn't linger in Today's pod.
 * A running timer is never touched.
 */
function reconcileActiveTimerAfterMove(
  tasks: Task[],
  activeTimer: ActiveTimer,
  before: Task,
  after: Task,
  todayISO: string,
  promoteTopIfPaused: boolean,
): ActiveTimer {
  if (activeTimer.startedAtTimestamp !== null) return activeTimer;
  if (
    activeTimer.taskId === before.id &&
    before.scheduledDate === todayISO &&
    after.scheduledDate !== todayISO
  ) {
    const nextToday = tasks.find((t) => !t.done && t.scheduledDate === todayISO);
    return { taskId: nextToday?.id ?? null, startedAtTimestamp: null };
  }
  return maybePromoteTopTodayTask(tasks, activeTimer, todayISO, promoteTopIfPaused);
}

/** What it takes to put one task back the way it was before a delete, completion or move. */
export type TaskUndo = {
  before: Task;
  index: number;
  dayWonOn: { before: string | undefined; after: string | undefined };
  activeTimer: { before: ActiveTimer; after: ActiveTimer };
};

/** Record task `id` as it is in `before`, for undoing the change that produced `after`. */
export function captureTaskUndo(before: QuestData, after: QuestData, id: string): TaskUndo | null {
  const index = before.tasks.findIndex((t) => t.id === id);
  const task = before.tasks[index];
  if (!task) return null;
  return {
    before: task,
    index,
    dayWonOn: { before: before.dayWonOn, after: after.dayWonOn },
    activeTimer: { before: before.activeTimer, after: after.activeTimer },
  };
}

/** Whether `undoTaskChange` can put the task back (an open task must fit under the day's cap). */
export function canUndoTaskChange(data: QuestData, undo: TaskUndo): boolean {
  const { before } = undo;
  return before.done || canScheduleOpenTaskOnDate(data.tasks, before.scheduledDate, before.id);
}

function sameTimer(a: ActiveTimer, b: ActiveTimer): boolean {
  return a.taskId === b.taskId && a.startedAtTimestamp === b.startedAtTimestamp;
}

export const actions = {
  rolloverTasks(data: QuestData, todayISO: string): QuestData {
    return rolloverTasks(data, todayISO);
  },

  beginDay(data: QuestData, todayISO: string): QuestData {
    return beginDay(data, todayISO);
  },

  toggleTimer(data: QuestData, id: string, now: number): QuestData {
    const running = data.activeTimer.startedAtTimestamp !== null;
    if (data.activeTimer.taskId === id && running) {
      return commitTimer(data, now);
    }
    const committed = commitTimer(data, now);
    const target = committed.tasks.find((t) => t.id === id);
    if (!target || target.done) return committed;
    return { ...committed, activeTimer: { taskId: id, startedAtTimestamp: now } };
  },

  startTimer(data: QuestData, id: string, now: number): QuestData {
    if (data.activeTimer.taskId === id && data.activeTimer.startedAtTimestamp !== null) {
      return data;
    }
    const committed = commitTimer(data, now);
    const target = committed.tasks.find((t) => t.id === id);
    if (!target || target.done) return committed;
    return { ...committed, activeTimer: { taskId: id, startedAtTimestamp: now } };
  },

  complete(data: QuestData, id: string, now: number): QuestData {
    const task = data.tasks.find((x) => x.id === id);
    if (!task) return data;
    if (task.done && !canScheduleOpenTaskOnDate(data.tasks, task.scheduledDate, task.id)) {
      return data;
    }
    const completedDateISO = focusDayISO(now, dayStartHourOf(data));
    let next = data.activeTimer.taskId === id ? commitTimer(data, now) : data;
    next = {
      ...next,
      tasks: next.tasks.map((x) => {
        if (x.id !== id) return x;
        const nextDone = !x.done;
        if (nextDone) {
          return { ...x, done: true, completedOn: completedDateISO };
        }
        const { completedOn: _removed, ...rest } = x;
        return { ...rest, done: false };
      }),
    };
    // This completion wins the day: remember it so the celebration plays once per day,
    // not again after a task is added and finished.
    if (
      !task.done &&
      next.dayWonOn !== completedDateISO &&
      !isDayWon(data.tasks, completedDateISO) &&
      isDayWon(next.tasks, completedDateISO)
    ) {
      next = { ...next, dayWonOn: completedDateISO };
    }
    if (!task.done && next.activeTimer.taskId === id) {
      const following = next.tasks.find(
        (x) => !x.done && x.scheduledDate === task.scheduledDate && x.id !== id,
      );
      next = { ...next, activeTimer: { taskId: following?.id ?? null, startedAtTimestamp: null } };
    }
    return next;
  },

  addTask(
    data: QuestData,
    task: {
      id: string;
      title: string;
      questId: string;
      scheduledDate: string | null;
    },
    placement: "top" | "bottom",
    todayISO?: string,
  ): QuestData {
    if (!task.title.trim()) return data;
    if (!canScheduleOpenTaskOnDate(data.tasks, task.scheduledDate)) return data;
    const full: Task = {
      id: task.id,
      title: task.title.trim(),
      questId: task.questId,
      elapsedSeconds: 0,
      done: false,
      scheduledDate: task.scheduledDate,
    };
    const nextTasks = placement === "top" ? [full, ...data.tasks] : [...data.tasks, full];
    const shouldPromote =
      Boolean(todayISO) &&
      task.scheduledDate === todayISO &&
      data.activeTimer.startedAtTimestamp === null &&
      (placement === "top" || data.activeTimer.taskId === null);

    return {
      ...data,
      tasks: nextTasks,
      activeTimer:
        shouldPromote && todayISO
          ? maybePromoteTopTodayTask(nextTasks, data.activeTimer, todayISO, true)
          : data.activeTimer,
    };
  },

  updateTask(
    data: QuestData,
    id: string,
    patch: Partial<Omit<Task, "id">>,
    now: number,
  ): QuestData {
    const existing = data.tasks.find((x) => x.id === id);
    if (!existing) return data;

    const nextDone = patch.done !== undefined ? patch.done : existing.done;
    const nextDate =
      patch.scheduledDate !== undefined ? patch.scheduledDate : existing.scheduledDate;
    if (!nextDone && !canScheduleOpenTaskOnDate(data.tasks, nextDate, id)) {
      return data;
    }

    let next = data;
    const isRunningThisTask =
      data.activeTimer.taskId === id && data.activeTimer.startedAtTimestamp !== null;

    if (patch.elapsedSeconds !== undefined && isRunningThisTask) {
      next = { ...data, activeTimer: { taskId: id, startedAtTimestamp: now } };
    }

    const todayISO = focusDayISO(now, dayStartHourOf(data));
    let updatedTask: Task = existing;

    const nextTasks = next.tasks.map((x) => {
      if (x.id !== id) return x;
      const baseTask = patch.scheduledDate !== undefined ? preserveTimeByDate(x) : x;
      const merged: Task = { ...baseTask, ...patch };
      if (patch.elapsedSeconds !== undefined) {
        const nextElapsed = Math.max(0, Math.floor(patch.elapsedSeconds));
        merged.elapsedSeconds = nextElapsed;
        const anchorDate = baseTask.done
          ? (baseTask.completedOn ?? baseTask.scheduledDate ?? todayISO)
          : todayISO;
        const nextTimeByDate = reconcileTimeByDate(
          getTaskTimeByDate(baseTask),
          nextElapsed,
          anchorDate,
        );
        if (nextTimeByDate) {
          merged.timeByDate = nextTimeByDate;
        } else {
          delete merged.timeByDate;
        }
      }
      updatedTask = markMissedIfMovedOffToday(x, merged, todayISO);
      return updatedTask;
    });

    return {
      ...next,
      tasks: nextTasks,
      activeTimer: reconcileActiveTimerAfterMove(
        nextTasks,
        next.activeTimer,
        existing,
        updatedTask,
        todayISO,
        false,
      ),
    };
  },

  moveTaskToTarget(
    data: QuestData,
    draggedId: string,
    targetId: string,
    position: "before" | "after",
    todayISO: string,
    promoteTopIfPaused = false,
  ): QuestData {
    if (draggedId === targetId) return data;
    const dragged = data.tasks.find((t) => t.id === draggedId);
    const target = data.tasks.find((t) => t.id === targetId);
    if (!dragged || !target) return data;
    if (!dragged.done && !canScheduleOpenTaskOnDate(data.tasks, target.scheduledDate, dragged.id)) {
      return data;
    }

    const preservedDragged = preserveTimeByDate(dragged);
    const placed: Task =
      target.scheduledDate === todayISO
        ? { ...preservedDragged, scheduledDate: target.scheduledDate, rankedOn: todayISO }
        : { ...preservedDragged, scheduledDate: target.scheduledDate };
    const moved = markMissedIfMovedOffToday(dragged, placed, todayISO);
    const withoutDragged = data.tasks.filter((t) => t.id !== draggedId);
    const targetIdx = withoutDragged.findIndex((t) => t.id === targetId);
    if (targetIdx === -1) return data;

    const insertIdx = position === "before" ? targetIdx : targetIdx + 1;
    const nextTasks = [
      ...withoutDragged.slice(0, insertIdx),
      moved,
      ...withoutDragged.slice(insertIdx),
    ];

    return {
      ...data,
      tasks: nextTasks,
      activeTimer: reconcileActiveTimerAfterMove(
        nextTasks,
        data.activeTimer,
        dragged,
        moved,
        todayISO,
        promoteTopIfPaused,
      ),
    };
  },

  /**
   * Apply a strict Today execution order from the pairwise decision duel.
   * Reorders Today's pending tasks to `#1 -> #N`, defers any chosen tasks to tomorrow,
   * stamps `rankedOn: todayISO` on ranked items, and promotes `#1` in the Focus Pod when paused.
   */
  applyTodayRanking(
    data: QuestData,
    orderedIds: string[],
    rankedIds: string[],
    deferredIds: string[],
    todayISO: string,
    now: number,
  ): QuestData {
    const deferredSet = new Set(deferredIds);
    const rankedSet = new Set(rankedIds);
    const tomorrowISO = addDaysISO(todayISO, 1);

    // If a task being deferred to tomorrow currently has a running timer, fold & pause it safely first.
    let base = data;
    if (base.activeTimer.taskId && deferredSet.has(base.activeTimer.taskId)) {
      base = commitTimer(base, now);
    }

    const byId = new Map(base.tasks.map((t) => [t.id, t]));
    const placedTodayIds = new Set<string>();
    const orderedToday: Task[] = [];

    for (const id of orderedIds) {
      if (deferredSet.has(id) || placedTodayIds.has(id)) continue;
      const task = byId.get(id);
      if (!task || task.done || task.scheduledDate !== todayISO) continue;
      placedTodayIds.add(id);
      orderedToday.push(rankedSet.has(id) ? { ...task, rankedOn: todayISO } : task);
    }

    const remainingToday: Task[] = [];
    const otherTasks: Task[] = [];

    for (const task of base.tasks) {
      if (placedTodayIds.has(task.id)) continue;
      if (deferredSet.has(task.id) && !task.done) {
        const { rankedOn: _cleared, ...rest } = preserveTimeByDate(task);
        otherTasks.push(
          markMissedIfMovedOffToday(task, { ...rest, scheduledDate: tomorrowISO }, todayISO),
        );
        continue;
      }
      if (!task.done && task.scheduledDate === todayISO) {
        remainingToday.push(task);
      } else {
        otherTasks.push(task);
      }
    }

    const nextTasks = [...orderedToday, ...remainingToday, ...otherTasks];
    const nextTop = nextTasks.find((t) => !t.done && t.scheduledDate === todayISO);

    let nextActiveTimer = base.activeTimer;
    if (base.activeTimer.startedAtTimestamp === null) {
      nextActiveTimer = {
        taskId: nextTop ? nextTop.id : null,
        startedAtTimestamp: null,
      };
    } else if (base.activeTimer.taskId && deferredSet.has(base.activeTimer.taskId)) {
      nextActiveTimer = {
        taskId: nextTop ? nextTop.id : null,
        startedAtTimestamp: null,
      };
    }

    return {
      ...base,
      tasks: nextTasks,
      activeTimer: nextActiveTimer,
    };
  },

  moveTaskToDate(
    data: QuestData,
    draggedId: string,
    scheduledDate: string | null,
    todayISO: string,
    promoteTopIfPaused = false,
  ): QuestData {
    const dragged = data.tasks.find((t) => t.id === draggedId);
    if (!dragged) return data;
    if (!dragged.done && !canScheduleOpenTaskOnDate(data.tasks, scheduledDate, dragged.id)) {
      return data;
    }

    const moved = markMissedIfMovedOffToday(
      dragged,
      { ...preserveTimeByDate(dragged), scheduledDate },
      todayISO,
    );
    const nextTasks = [...data.tasks.filter((t) => t.id !== draggedId), moved];

    return {
      ...data,
      tasks: nextTasks,
      activeTimer: reconcileActiveTimerAfterMove(
        nextTasks,
        data.activeTimer,
        dragged,
        moved,
        todayISO,
        promoteTopIfPaused,
      ),
    };
  },

  /**
   * Closeout triage: move an unfinished task off Today (to another day or the Backlog) and
   * keep counting it as planned-but-missed for today, so the move can't inflate the score.
   * `moveTaskToDate` marks it already; marking again here keeps the guarantee explicit.
   */
  carryOverUnfinished(
    data: QuestData,
    taskId: string,
    scheduledDate: string | null,
    todayISO: string,
  ): QuestData {
    const task = data.tasks.find((t) => t.id === taskId);
    if (!task || task.done || task.scheduledDate !== todayISO || scheduledDate === todayISO) {
      return data;
    }
    const moved = actions.moveTaskToDate(data, taskId, scheduledDate, todayISO, false);
    if (moved === data) return data;
    return {
      ...moved,
      tasks: moved.tasks.map((t) => (t.id === taskId ? markMissedOn(t, todayISO) : t)),
    };
  },

  shiftTaskWeek(
    data: QuestData,
    draggedId: string,
    deltaDays: number,
    todayISO: string,
  ): QuestData {
    const dragged = data.tasks.find((t) => t.id === draggedId);
    if (!dragged) return data;

    const baseDate = dragged.scheduledDate ?? todayISO;
    const nextDate = addDaysISO(baseDate, deltaDays);
    if (!dragged.done && !canScheduleOpenTaskOnDate(data.tasks, nextDate, dragged.id)) {
      return data;
    }
    let shifted: Task = dragged;
    const nextTasks = data.tasks.map((t) => {
      if (t.id !== draggedId) return t;
      shifted = markMissedIfMovedOffToday(
        t,
        { ...preserveTimeByDate(t), scheduledDate: nextDate },
        todayISO,
      );
      return shifted;
    });
    return {
      ...data,
      tasks: nextTasks,
      activeTimer: reconcileActiveTimerAfterMove(
        nextTasks,
        data.activeTimer,
        dragged,
        shifted,
        todayISO,
        false,
      ),
    };
  },

  /**
   * Put a task back as it was before a delete, completion or move: same fields, same place
   * in the list. The timer and the day-won mark go back too, but only if nothing changed
   * them since; focus time logged in between is kept.
   */
  undoTaskChange(data: QuestData, undo: TaskUndo): QuestData {
    if (!canUndoTaskChange(data, undo)) return data;
    const current = data.tasks.find((t) => t.id === undo.before.id);
    const restoreTimer = sameTimer(data.activeTimer, undo.activeTimer.after);
    let restored: Task = undo.before;
    // With the timer left as it is now, the session committed by the change stays on the task.
    if (current && !restoreTimer) {
      const { timeByDate: _old, ...rest } = undo.before;
      restored = {
        ...rest,
        elapsedSeconds: current.elapsedSeconds,
        ...(current.timeByDate ? { timeByDate: current.timeByDate } : {}),
      };
    }
    const others = data.tasks.filter((t) => t.id !== undo.before.id);
    const index = Math.min(undo.index, others.length);
    let next: QuestData = {
      ...data,
      tasks: [...others.slice(0, index), restored, ...others.slice(index)],
      activeTimer: restoreTimer ? undo.activeTimer.before : data.activeTimer,
    };
    if (data.dayWonOn === undo.dayWonOn.after && undo.dayWonOn.after !== undo.dayWonOn.before) {
      if (undo.dayWonOn.before === undefined) {
        const { dayWonOn: _won, ...rest } = next;
        next = rest;
      } else {
        next = { ...next, dayWonOn: undo.dayWonOn.before };
      }
    }
    return next;
  },

  deleteTask(data: QuestData, id: string): QuestData {
    const activeTimer: ActiveTimer =
      data.activeTimer.taskId === id
        ? { taskId: null, startedAtTimestamp: null }
        : data.activeTimer;
    return { ...data, activeTimer, tasks: data.tasks.filter((x) => x.id !== id) };
  },

  addQuest(
    data: QuestData,
    quest: { id: string; name: string; color: QuestColor; why?: string | undefined },
  ): QuestData {
    if (!quest.name.trim()) return data;
    if (data.quests.filter((q) => !q.archived).length >= MAX_NORTH_STARS) return data;
    const why = quest.why?.trim();
    const quests: Quest[] = [
      ...data.quests,
      {
        id: quest.id,
        name: quest.name.trim(),
        color: quest.color,
        archived: false,
        ...(why ? { why: why.slice(0, 140) } : {}),
      },
    ];
    // Tasks and routines added while there was no North Star join the first one, so every
    // task points to a North Star.
    const isFirst = !data.quests.some((q) => !q.archived);
    if (!isFirst) return { ...data, quests };
    const known = new Set(data.quests.map((q) => q.id));
    const adopt = <T extends { questId: string }>(item: T): T =>
      known.has(item.questId) ? item : { ...item, questId: quest.id };
    return {
      ...data,
      quests,
      tasks: data.tasks.map(adopt),
      ...(data.routines ? { routines: data.routines.map(adopt) } : {}),
    };
  },

  updateQuest(data: QuestData, id: string, patch: Partial<Omit<Quest, "id">>): QuestData {
    const existing = data.quests.find((q) => q.id === id);
    if (!existing) return data;
    if (patch.archived === false && existing.archived) {
      const activeCount = data.quests.filter((q) => !q.archived).length;
      if (activeCount >= MAX_NORTH_STARS) return data;
    }
    return {
      ...data,
      quests: data.quests.map((q) => {
        if (q.id !== id) return q;
        const merged: Quest = { ...q, ...patch };
        if (patch.why !== undefined) {
          const why = patch.why.trim().slice(0, 140);
          if (why) merged.why = why;
          else delete merged.why;
        }
        return merged;
      }),
    };
  },

  addChecklistItem(
    data: QuestData,
    taskId: string,
    item: { id: string; title: string },
  ): QuestData {
    const title = item.title.trim().slice(0, 200);
    if (!title) return data;
    return {
      ...data,
      tasks: data.tasks.map((t) =>
        t.id === taskId
          ? { ...t, checklist: [...(t.checklist ?? []), { id: item.id, title, done: false }] }
          : t,
      ),
    };
  },

  toggleChecklistItem(data: QuestData, taskId: string, itemId: string): QuestData {
    return {
      ...data,
      tasks: data.tasks.map((t) =>
        t.id === taskId && t.checklist
          ? {
              ...t,
              checklist: t.checklist.map((i) => (i.id === itemId ? { ...i, done: !i.done } : i)),
            }
          : t,
      ),
    };
  },

  renameChecklistItem(data: QuestData, taskId: string, itemId: string, title: string): QuestData {
    const clean = title.trim().slice(0, 200);
    if (!clean) return actions.removeChecklistItem(data, taskId, itemId);
    return {
      ...data,
      tasks: data.tasks.map((t) =>
        t.id === taskId && t.checklist
          ? {
              ...t,
              checklist: t.checklist.map((i) => (i.id === itemId ? { ...i, title: clean } : i)),
            }
          : t,
      ),
    };
  },

  removeChecklistItem(data: QuestData, taskId: string, itemId: string): QuestData {
    return {
      ...data,
      tasks: data.tasks.map((t) => {
        if (t.id !== taskId || !t.checklist) return t;
        const next = t.checklist.filter((i) => i.id !== itemId);
        if (next.length === 0) {
          const { checklist: _removed, ...rest } = t;
          return rest;
        }
        return { ...t, checklist: next };
      }),
    };
  },

  setDailyFloorGoal(data: QuestData, hours: number): QuestData {
    if (!Number.isFinite(hours) || hours <= 0 || hours > 24) return data;
    return { ...data, dailyFloorGoal: Math.round(hours * 10) / 10 };
  },

  setSettings(data: QuestData, patch: Partial<FocusSettings>): QuestData {
    const merged = { ...DEFAULT_SETTINGS, ...(data.settings ?? {}), ...patch };
    return {
      ...data,
      settings: { ...merged, dayStartHour: normalizeDayStartHour(merged.dayStartHour) },
    };
  },

  /**
   * Save (part of) a daily closeout. The objective snapshot is refreshed from live data
   * for today; past days keep their frozen snapshot once one exists.
   */
  saveDailyReview(
    data: QuestData,
    dateISO: string,
    patch: { rating?: number | null; plus?: string[]; minus?: string[]; note?: string },
    now: number,
  ): QuestData {
    if (!isValidDateISO(dateISO)) return data;
    const todayISO = focusDayISO(now, dayStartHourOf(data));
    const existing = data.dailyReviews?.[dateISO];
    const nextRating =
      patch.rating === null
        ? undefined
        : patch.rating !== undefined &&
            Number.isInteger(patch.rating) &&
            patch.rating >= 1 &&
            patch.rating <= 10
          ? patch.rating
          : existing?.rating;
    const nextNote = patch.note !== undefined ? patch.note.slice(0, 500) : existing?.note;
    // Include a running session up to now, so locking mid-sprint matches what the closeout shows.
    const liveCard = computeDayScorecard(
      tasksWithLiveTimer(data.tasks, data.activeTimer, now, dayStartHourOf(data)),
      data.routines ?? [],
      dateISO,
      data.dailyFloorGoal ?? DEFAULT_DAILY_FLOOR_GOAL,
    );
    const snapshot: DailyReviewSnapshot =
      dateISO < todayISO && existing?.snapshot
        ? existing.snapshot
        : {
            plannedCount: liveCard.plannedCount,
            completedCount: liveCard.completedCount,
            focusSeconds: liveCard.focusSeconds,
            floorSeconds: liveCard.floorSeconds,
            score: liveCard.score,
            byNorthStar: liveCard.byNorthStar,
          };
    const entry: DailyReviewEntry = {
      ...(existing ?? { plus: [], minus: [] }),
      plus: patch.plus !== undefined ? cleanChips(patch.plus) : (existing?.plus ?? []),
      minus: patch.minus !== undefined ? cleanChips(patch.minus) : (existing?.minus ?? []),
      snapshot,
      updatedAt: new Date(now).toISOString(),
    };
    if (nextRating !== undefined) entry.rating = nextRating;
    else delete entry.rating;
    if (nextNote && nextNote.trim()) entry.note = nextNote;
    else delete entry.note;

    return { ...data, dailyReviews: { ...(data.dailyReviews ?? {}), [dateISO]: entry } };
  },

  /**
   * "Lock in tomorrow": freeze today's snapshot, record the #1 First Move,
   * and rank that task first for tomorrow so it opens in the Focus Pod.
   */
  lockTomorrow(
    data: QuestData,
    reviewDateISO: string,
    firstMoveTaskId: string | null,
    now: number,
  ): QuestData {
    if (!isValidDateISO(reviewDateISO)) return data;
    let next = actions.saveDailyReview(data, reviewDateISO, {}, now);
    const tomorrowISO = addDaysISO(reviewDateISO, 1);
    const firstMove = firstMoveTaskId
      ? next.tasks.find((t) => t.id === firstMoveTaskId && !t.done)
      : undefined;

    if (firstMove) {
      const moved: Task = {
        ...preserveTimeByDate(firstMove),
        scheduledDate: tomorrowISO,
        rankedOn: tomorrowISO,
      };
      next = { ...next, tasks: [moved, ...next.tasks.filter((t) => t.id !== firstMove.id)] };
    }

    const entry = next.dailyReviews![reviewDateISO]!;
    const lockedEntry: DailyReviewEntry = {
      ...entry,
      lockedAt: new Date(now).toISOString(),
    };
    if (firstMove) {
      lockedEntry.firstMoveTaskId = firstMove.id;
      lockedEntry.firstMoveTitle = firstMove.title;
    } else {
      delete lockedEntry.firstMoveTaskId;
      delete lockedEntry.firstMoveTitle;
    }
    return { ...next, dailyReviews: { ...next.dailyReviews, [reviewDateISO]: lockedEntry } };
  },

  /** Re-open a locked closeout for editing (keeps all content). */
  unlockDailyReview(data: QuestData, dateISO: string): QuestData {
    const entry = data.dailyReviews?.[dateISO];
    if (!entry?.lockedAt) return data;
    const { lockedAt: _removed, ...rest } = entry;
    return { ...data, dailyReviews: { ...data.dailyReviews, [dateISO]: rest } };
  },

  deleteQuest(data: QuestData, id: string): QuestData {
    const removed = new Set(data.tasks.filter((t) => t.questId === id).map((t) => t.id));
    const activeTimer: ActiveTimer =
      data.activeTimer.taskId && removed.has(data.activeTimer.taskId)
        ? { taskId: null, startedAtTimestamp: null }
        : data.activeTimer;
    const nextRoutines = data.routines?.map((r) => (r.questId === id ? { ...r, questId: "" } : r));
    return {
      ...data,
      activeTimer,
      quests: data.quests.filter((q) => q.id !== id),
      tasks: data.tasks.filter((t) => t.questId !== id),
      ...(nextRoutines ? { routines: nextRoutines } : {}),
    };
  },

  addRoutine(
    data: QuestData,
    routine: {
      id: string;
      title: string;
      questId: string;
      schedule: RoutineSchedule;
      scheduledTime?: string | undefined;
      estimatedMinutes: number;
    },
  ): QuestData {
    const title = routine.title.trim();
    if (!title) return data;
    const estimatedMinutes =
      Number.isFinite(routine.estimatedMinutes) && routine.estimatedMinutes >= 0
        ? Math.round(routine.estimatedMinutes)
        : DEFAULT_ROUTINE_MINUTES;
    const scheduledTime = isValidTimeHHMM(routine.scheduledTime)
      ? routine.scheduledTime.trim()
      : undefined;
    const nextRoutine: Routine = {
      id: routine.id,
      title,
      questId: routine.questId,
      schedule: normalizeRoutineSchedule(routine.schedule),
      ...(scheduledTime ? { scheduledTime } : {}),
      estimatedMinutes,
      archived: false,
      logsByDate: {},
    };
    return {
      ...data,
      routines: [...(data.routines ?? []), nextRoutine],
    };
  },

  updateRoutine(
    data: QuestData,
    id: string,
    patch: Partial<Omit<Routine, "id" | "logsByDate">>,
  ): QuestData {
    const list = data.routines ?? [];
    if (!list.some((r) => r.id === id)) return data;
    return {
      ...data,
      routines: list.map((r) => {
        if (r.id !== id) return r;
        const nextScheduledTime =
          patch.scheduledTime !== undefined
            ? isValidTimeHHMM(patch.scheduledTime)
              ? patch.scheduledTime.trim()
              : undefined
            : r.scheduledTime;
        const { scheduledTime: _prevTime, ...rest } = r;
        const { scheduledTime: _patchTime, ...cleanPatch } = patch;
        return {
          ...rest,
          ...cleanPatch,
          title: cleanPatch.title !== undefined ? cleanPatch.title.trim() || r.title : r.title,
          schedule:
            cleanPatch.schedule !== undefined
              ? normalizeRoutineSchedule(cleanPatch.schedule)
              : r.schedule,
          ...(nextScheduledTime ? { scheduledTime: nextScheduledTime } : {}),
          estimatedMinutes:
            cleanPatch.estimatedMinutes !== undefined &&
            Number.isFinite(cleanPatch.estimatedMinutes) &&
            cleanPatch.estimatedMinutes >= 0
              ? Math.round(cleanPatch.estimatedMinutes)
              : r.estimatedMinutes,
        };
      }),
    };
  },

  deleteRoutine(data: QuestData, id: string): QuestData {
    const next = (data.routines ?? []).filter((r) => r.id !== id);
    if (next.length === 0) {
      const { routines: _removed, ...rest } = data;
      return rest;
    }
    return { ...data, routines: next };
  },

  toggleRoutineDone(data: QuestData, id: string, dateISO: string): QuestData {
    if (!isValidDateISO(dateISO)) return data;
    const list = data.routines ?? [];
    if (!list.some((r) => r.id === id)) return data;
    return {
      ...data,
      routines: list.map((r) => {
        if (r.id !== id) return r;
        const existing = r.logsByDate[dateISO];
        const nextLogs = { ...r.logsByDate };
        if (existing?.done) {
          delete nextLogs[dateISO];
        } else {
          const seconds =
            existing && existing.seconds > 0
              ? existing.seconds
              : Math.max(0, Math.round(r.estimatedMinutes * 60));
          nextLogs[dateISO] = { done: true, seconds };
        }
        return { ...r, logsByDate: nextLogs };
      }),
    };
  },

  setRoutineDayMinutes(data: QuestData, id: string, dateISO: string, minutes: number): QuestData {
    if (!isValidDateISO(dateISO) || !Number.isFinite(minutes) || minutes < 0) return data;
    const list = data.routines ?? [];
    if (!list.some((r) => r.id === id)) return data;
    const seconds = Math.max(0, Math.round(minutes * 60));
    return {
      ...data,
      routines: list.map((r) => {
        if (r.id !== id) return r;
        const nextLogs = { ...r.logsByDate };
        nextLogs[dateISO] = {
          done: true,
          seconds,
        };
        return { ...r, logsByDate: nextLogs };
      }),
    };
  },

  setWeeklyFloorGoal(data: QuestData, hours: number): QuestData {
    if (!Number.isFinite(hours) || hours <= 0) return data;
    return { ...data, weeklyFloorGoal: Math.round(hours * 10) / 10 };
  },

  saveWeeklyReview(
    data: QuestData,
    weekStartISO: string,
    patch: { rating?: WeeklyReviewRating | null; note?: string },
    now: number,
  ): QuestData {
    if (!isValidDateISO(weekStartISO)) return data;
    const key = getWeekStartISO(weekStartISO);
    const existing = data.weeklyReviews?.[key];
    const nextRating =
      patch.rating === null
        ? undefined
        : patch.rating !== undefined
          ? patch.rating
          : existing?.rating;
    const nextNote = patch.note !== undefined ? patch.note.slice(0, 500) : existing?.note;
    const trimmedNote = nextNote?.trim() ? nextNote : undefined;

    const nextReviews = { ...(data.weeklyReviews ?? {}) };
    if (nextRating === undefined && !trimmedNote) {
      delete nextReviews[key];
    } else {
      nextReviews[key] = {
        ...(nextRating !== undefined ? { rating: nextRating } : {}),
        ...(trimmedNote ? { note: trimmedNote } : {}),
        updatedAt: new Date(now).toISOString(),
      };
    }

    if (Object.keys(nextReviews).length === 0) {
      const { weeklyReviews: _removed, ...rest } = data;
      return rest;
    }

    return {
      ...data,
      weeklyReviews: nextReviews,
    };
  },

  clearAllData(data: QuestData): QuestData {
    return {
      version: 5,
      quests: [],
      tasks: [],
      activeTimer: { taskId: null, startedAtTimestamp: null },
      weeklyFloorGoal: data.weeklyFloorGoal,
      dailyFloorGoal: data.dailyFloorGoal ?? DEFAULT_DAILY_FLOOR_GOAL,
      ...(data.settings ? { settings: data.settings } : {}),
    };
  },

  importData(data: QuestData, rawImported: unknown, todayISO: string): QuestData {
    return parseAndNormalizeData(rawImported, todayISO) ?? data;
  },
};
