import {
  addDaysISO,
  canScheduleOpenTaskOnDate,
  DEFAULT_ROUTINE_MINUTES,
  DEFAULT_WEEKLY_FLOOR_GOAL,
  getTaskTimeByDate,
  getWeekStartISO,
  isValidDateISO,
  isValidTimeHHMM,
  mergeTimeByDate,
  questColors,
  reconcileTimeByDate,
  seedData,
  splitIntervalByLocalDate,
  sumTimeByDate,
  toLocalDateISO,
  type ActiveTimer,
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
} from '@/lib/quest-model';

export const STORAGE_KEY = 'focus-data-v5';
const LEGACY_KEYS = ['quest-data-v2', 'quest-data-v3', 'quest-data-v4'];

function normalizeQuest(raw: unknown): Quest | null {
  if (!raw || typeof raw !== 'object') return null;
  const q = raw as Partial<Quest>;
  if (typeof q.id !== 'string' || !q.id) return null;
  const color: QuestColor = questColors.includes(q.color as QuestColor)
    ? (q.color as QuestColor)
    : 'glacier';
  const historicalCompletedSteps =
    typeof q.historicalCompletedSteps === 'number' &&
    Number.isFinite(q.historicalCompletedSteps) &&
    q.historicalCompletedSteps > 0
      ? Math.floor(q.historicalCompletedSteps)
      : undefined;

  return {
    id: q.id,
    name: String(q.name ?? ''),
    color,
    archived: Boolean(q.archived),
    ...(historicalCompletedSteps ? { historicalCompletedSteps } : {}),
  };
}

function normalizeTimeByDate(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const clean: Record<string, number> = {};
  let count = 0;
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!isValidDateISO(key) || typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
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
    typeof raw.elapsedSeconds === 'number' && Number.isFinite(raw.elapsedSeconds) && raw.elapsedSeconds >= 0
      ? Math.floor(raw.elapsedSeconds)
      : 0;
  const scheduledDate = isValidDateISO(raw.scheduledDate) ? raw.scheduledDate : null;
  const completedOn = isValidDateISO(raw.completedOn) ? raw.completedOn : undefined;
  const rankedOn = isValidDateISO(raw.rankedOn) ? raw.rankedOn : undefined;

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

  return {
    id: String(raw.id),
    title: String(raw.title ?? ''),
    questId: String(raw.questId ?? ''),
    elapsedSeconds,
    ...(timeByDate ? { timeByDate } : {}),
    ...(completedOn ? { completedOn } : {}),
    ...(rankedOn ? { rankedOn } : {}),
    done: Boolean(raw.done),
    scheduledDate,
  };
}

function normalizeRoutineSchedule(
  raw: unknown,
  fallbackDateISO: string = toLocalDateISO(),
): RoutineSchedule {
  if (!raw || typeof raw !== 'object') return { type: 'daily' };
  const s = raw as {
    type?: unknown;
    days?: unknown;
    every?: unknown;
    unit?: unknown;
    startDate?: unknown;
  };
  if (s.type === 'weekdays') return { type: 'weekdays' };
  if (s.type === 'days' && Array.isArray(s.days)) {
    const validDays = Array.from(
      new Set(
        s.days.filter(
          (d): d is WeekdayIndex => typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6,
        ),
      ),
    );
    return validDays.length > 0 ? { type: 'days', days: validDays } : { type: 'daily' };
  }
  if (s.type === 'interval') {
    const rawEvery = typeof s.every === 'number' && Number.isFinite(s.every) ? Math.floor(s.every) : 2;
    const every = Math.max(1, Math.min(365, rawEvery));
    const unit: RoutineIntervalUnit =
      s.unit === 'weeks' || s.unit === 'months' ? s.unit : 'days';
    const startDate = isValidDateISO(s.startDate)
      ? s.startDate
      : isValidDateISO(fallbackDateISO)
        ? fallbackDateISO
        : toLocalDateISO();
    return { type: 'interval', every, unit, startDate };
  }
  return { type: 'daily' };
}

function normalizeRoutine(raw: unknown, fallbackDateISO: string = toLocalDateISO()): Routine | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<Routine>;
  if (typeof r.id !== 'string' || !r.id) return null;
  const title = String(r.title ?? '').trim();
  if (!title) return null;
  const estimatedMinutes =
    typeof r.estimatedMinutes === 'number' &&
    Number.isFinite(r.estimatedMinutes) &&
    r.estimatedMinutes >= 0
      ? Math.round(r.estimatedMinutes)
      : DEFAULT_ROUTINE_MINUTES;

  const logsByDate: Record<string, RoutineDayLog> = {};
  if (r.logsByDate && typeof r.logsByDate === 'object' && !Array.isArray(r.logsByDate)) {
    for (const [dateISO, val] of Object.entries(r.logsByDate)) {
      if (!isValidDateISO(dateISO) || !val || typeof val !== 'object') continue;
      const item = val as Partial<RoutineDayLog>;
      const done = Boolean(item.done);
      const seconds =
        typeof item.seconds === 'number' && Number.isFinite(item.seconds) && item.seconds > 0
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
    questId: String(r.questId ?? ''),
    schedule: normalizeRoutineSchedule(r.schedule, fallbackDateISO),
    ...(scheduledTime ? { scheduledTime } : {}),
    estimatedMinutes,
    archived: Boolean(r.archived),
    logsByDate,
  };
}

function normalizeWeeklyReviews(
  raw: unknown,
): Record<string, WeeklyReviewEntry> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const entries: Record<string, WeeklyReviewEntry> = {};
  let count = 0;

  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!isValidDateISO(key) || !val || typeof val !== 'object') continue;
    const item = val as Partial<WeeklyReviewEntry>;
    const normalizedKey = getWeekStartISO(key);
    const rating =
      typeof item.rating === 'number' &&
      Number.isInteger(item.rating) &&
      item.rating >= 1 &&
      item.rating <= 5
        ? (item.rating as WeeklyReviewRating)
        : undefined;
    const note = typeof item.note === 'string' ? item.note.slice(0, 500) : undefined;
    const updatedAt =
      typeof item.updatedAt === 'string' && item.updatedAt ? item.updatedAt : new Date().toISOString();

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

/** Roll incomplete tasks scheduled before `todayISO` into Today's queue without displacing already-ranked Today tasks. */
export function rolloverTasks(data: QuestData, todayISO: string): QuestData {
  const rankedToday: Task[] = [];
  const overdue: Task[] = [];
  const rest: Task[] = [];

  for (const task of data.tasks) {
    if (!task.done && task.scheduledDate !== null && task.scheduledDate < todayISO) {
      const preserved = preserveTimeByDate(task);
      const { rankedOn: _clearedRank, ...clean } = preserved;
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
    (!data.activeTimer.taskId || !nextTasks.some(t => t.id === data.activeTimer.taskId && !t.done))
      ? maybePromoteTopTodayTask(nextTasks, data.activeTimer, todayISO, true)
      : data.activeTimer;

  return {
    ...data,
    tasks: nextTasks,
    activeTimer,
  };
}

export function parseAndNormalizeData(
  raw: unknown,
  todayISO: string = toLocalDateISO(),
): QuestData | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<QuestData>;
  if (!Array.isArray(candidate.tasks) || !Array.isArray(candidate.quests)) {
    return null;
  }

  const quests = candidate.quests
    .map(q => normalizeQuest(q))
    .filter((q): q is Quest => q !== null);
  const tasks = candidate.tasks.map(t => normalizeTask(t as Task));
  const activeTask = tasks.find(t => t.id === candidate.activeTimer?.taskId && !t.done);
  const startedAtTimestamp =
    activeTask && typeof candidate.activeTimer?.startedAtTimestamp === 'number'
      ? candidate.activeTimer.startedAtTimestamp
      : null;
  const fallbackTopToday = !activeTask
    ? tasks.find(t => !t.done && t.scheduledDate === todayISO)
    : undefined;

  const weeklyReviews = normalizeWeeklyReviews(candidate.weeklyReviews);
  const routines = Array.isArray(candidate.routines)
    ? candidate.routines
        .map(r => normalizeRoutine(r, todayISO))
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
      typeof candidate.weeklyFloorGoal === 'number' &&
      Number.isFinite(candidate.weeklyFloorGoal) &&
      candidate.weeklyFloorGoal > 0
        ? candidate.weeklyFloorGoal
        : DEFAULT_WEEKLY_FLOOR_GOAL,
    ...(weeklyReviews ? { weeklyReviews } : {}),
  };

  return rolloverTasks(normalized, todayISO);
}

export function loadData(todayISO: string = toLocalDateISO()): QuestData {
  if (typeof window === 'undefined') return seedData(todayISO);
  try {
    for (const key of LEGACY_KEYS) {
      window.localStorage.removeItem(key);
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return seedData(todayISO);
    const parsed = JSON.parse(raw) as QuestData;
    if (parsed?.version !== 5) return seedData(todayISO);
    return parseAndNormalizeData(parsed, todayISO) ?? seedData(todayISO);
  } catch {
    return seedData(todayISO);
  }
}

export function saveLocalData(data: QuestData) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* storage full or blocked */
  }
}

export function saveDiskData(data: QuestData) {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  try {
    void window
      .fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      .catch(() => {
        /* ignore offline or test environment without API middleware */
      });
  } catch {
    /* ignore */
  }
}

export function saveData(data: QuestData) {
  saveLocalData(data);
  saveDiskData(data);
}

export async function syncWithDiskOnStartup(
  todayISO: string = toLocalDateISO(),
): Promise<QuestData | null> {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') return null;
  try {
    const res = await window.fetch('/api/data', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as { exists?: boolean; data?: unknown };
    if (payload?.exists && payload.data) {
      const normalized = parseAndNormalizeData(payload.data, todayISO);
      if (normalized) {
        saveLocalData(normalized);
        return normalized;
      }
    }
    // Disk file does not exist yet: migrate current localStorage (or seed) state to disk
    const fallback = loadData(todayISO);
    saveLocalData(fallback);
    saveDiskData(fallback);
    return fallback;
  } catch {
    return null;
  }
}

/** Fold running wall-clock timer time into the task's per-day `timeByDate` ledger & `elapsedSeconds`, then pause. */
function commitTimer(data: QuestData, now: number): QuestData {
  const { taskId, startedAtTimestamp } = data.activeTimer;
  if (!taskId || startedAtTimestamp === null) return data;

  const deltaByDate = splitIntervalByLocalDate(startedAtTimestamp, now);
  const deltaSeconds = sumTimeByDate(deltaByDate);

  return {
    ...data,
    tasks: data.tasks.map(x => {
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
  const topToday = tasks.find(t => !t.done && t.scheduledDate === todayISO);
  return topToday ? { taskId: topToday.id, startedAtTimestamp: null } : activeTimer;
}

export const actions = {
  rolloverTasks(data: QuestData, todayISO: string): QuestData {
    return rolloverTasks(data, todayISO);
  },

  toggleTimer(data: QuestData, id: string, now: number): QuestData {
    const running = data.activeTimer.startedAtTimestamp !== null;
    if (data.activeTimer.taskId === id && running) {
      return commitTimer(data, now);
    }
    const committed = commitTimer(data, now);
    const target = committed.tasks.find(t => t.id === id);
    if (!target || target.done) return committed;
    return { ...committed, activeTimer: { taskId: id, startedAtTimestamp: now } };
  },

  startTimer(data: QuestData, id: string, now: number): QuestData {
    if (data.activeTimer.taskId === id && data.activeTimer.startedAtTimestamp !== null) {
      return data;
    }
    const committed = commitTimer(data, now);
    const target = committed.tasks.find(t => t.id === id);
    if (!target || target.done) return committed;
    return { ...committed, activeTimer: { taskId: id, startedAtTimestamp: now } };
  },

  complete(data: QuestData, id: string, now: number): QuestData {
    const task = data.tasks.find(x => x.id === id);
    if (!task) return data;
    if (task.done && !canScheduleOpenTaskOnDate(data.tasks, task.scheduledDate, task.id)) {
      return data;
    }
    const completedDateISO = toLocalDateISO(new Date(now));
    let next = data.activeTimer.taskId === id ? commitTimer(data, now) : data;
    next = {
      ...next,
      tasks: next.tasks.map(x => {
        if (x.id !== id) return x;
        const nextDone = !x.done;
        if (nextDone) {
          return { ...x, done: true, completedOn: completedDateISO };
        }
        const { completedOn: _removed, ...rest } = x;
        return { ...rest, done: false };
      }),
    };
    if (!task.done && next.activeTimer.taskId === id) {
      const following = next.tasks.find(
        x => !x.done && x.scheduledDate === task.scheduledDate && x.id !== id,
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
    placement: 'top' | 'bottom',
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
    const nextTasks = placement === 'top' ? [full, ...data.tasks] : [...data.tasks, full];
    const shouldPromote =
      Boolean(todayISO) &&
      task.scheduledDate === todayISO &&
      data.activeTimer.startedAtTimestamp === null &&
      (placement === 'top' || data.activeTimer.taskId === null);

    return {
      ...data,
      tasks: nextTasks,
      activeTimer:
        shouldPromote && todayISO
          ? maybePromoteTopTodayTask(nextTasks, data.activeTimer, todayISO, true)
          : data.activeTimer,
    };
  },

  updateTask(data: QuestData, id: string, patch: Partial<Omit<Task, 'id'>>, now: number): QuestData {
    const existing = data.tasks.find(x => x.id === id);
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

    const todayISO = toLocalDateISO(new Date(now));

    return {
      ...next,
      tasks: next.tasks.map(x => {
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
        return merged;
      }),
    };
  },

  moveTaskToTarget(
    data: QuestData,
    draggedId: string,
    targetId: string,
    position: 'before' | 'after',
    todayISO: string,
    promoteTopIfPaused = false,
  ): QuestData {
    if (draggedId === targetId) return data;
    const dragged = data.tasks.find(t => t.id === draggedId);
    const target = data.tasks.find(t => t.id === targetId);
    if (!dragged || !target) return data;
    if (!dragged.done && !canScheduleOpenTaskOnDate(data.tasks, target.scheduledDate, dragged.id)) {
      return data;
    }

    const preservedDragged = preserveTimeByDate(dragged);
    const moved: Task =
      target.scheduledDate === todayISO
        ? { ...preservedDragged, scheduledDate: target.scheduledDate, rankedOn: todayISO }
        : { ...preservedDragged, scheduledDate: target.scheduledDate };
    const withoutDragged = data.tasks.filter(t => t.id !== draggedId);
    const targetIdx = withoutDragged.findIndex(t => t.id === targetId);
    if (targetIdx === -1) return data;

    const insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
    const nextTasks = [
      ...withoutDragged.slice(0, insertIdx),
      moved,
      ...withoutDragged.slice(insertIdx),
    ];

    return {
      ...data,
      tasks: nextTasks,
      activeTimer: maybePromoteTopTodayTask(nextTasks, data.activeTimer, todayISO, promoteTopIfPaused),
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

    const byId = new Map(base.tasks.map(t => [t.id, t]));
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
        otherTasks.push({ ...rest, scheduledDate: tomorrowISO });
        continue;
      }
      if (!task.done && task.scheduledDate === todayISO) {
        remainingToday.push(task);
      } else {
        otherTasks.push(task);
      }
    }

    const nextTasks = [...orderedToday, ...remainingToday, ...otherTasks];
    const nextTop = nextTasks.find(t => !t.done && t.scheduledDate === todayISO);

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
    const dragged = data.tasks.find(t => t.id === draggedId);
    if (!dragged) return data;
    if (!dragged.done && !canScheduleOpenTaskOnDate(data.tasks, scheduledDate, dragged.id)) {
      return data;
    }

    const moved: Task = { ...preserveTimeByDate(dragged), scheduledDate };
    const nextTasks = [...data.tasks.filter(t => t.id !== draggedId), moved];

    return {
      ...data,
      tasks: nextTasks,
      activeTimer: maybePromoteTopTodayTask(nextTasks, data.activeTimer, todayISO, promoteTopIfPaused),
    };
  },

  shiftTaskWeek(data: QuestData, draggedId: string, deltaDays: number, todayISO: string): QuestData {
    const dragged = data.tasks.find(t => t.id === draggedId);
    if (!dragged) return data;

    const baseDate = dragged.scheduledDate ?? todayISO;
    const nextDate = addDaysISO(baseDate, deltaDays);
    if (!dragged.done && !canScheduleOpenTaskOnDate(data.tasks, nextDate, dragged.id)) {
      return data;
    }
    return {
      ...data,
      tasks: data.tasks.map(t =>
        t.id === draggedId ? { ...preserveTimeByDate(t), scheduledDate: nextDate } : t,
      ),
    };
  },

  deleteTask(data: QuestData, id: string): QuestData {
    const activeTimer: ActiveTimer =
      data.activeTimer.taskId === id ? { taskId: null, startedAtTimestamp: null } : data.activeTimer;
    return { ...data, activeTimer, tasks: data.tasks.filter(x => x.id !== id) };
  },

  addQuest(
    data: QuestData,
    quest: { id: string; name: string; color: QuestColor },
  ): QuestData {
    if (!quest.name.trim()) return data;
    return {
      ...data,
      quests: [
        ...data.quests,
        { id: quest.id, name: quest.name.trim(), color: quest.color, archived: false },
      ],
    };
  },

  updateQuest(data: QuestData, id: string, patch: Partial<Omit<Quest, 'id'>>): QuestData {
    return { ...data, quests: data.quests.map(q => (q.id === id ? { ...q, ...patch } : q)) };
  },

  deleteQuest(data: QuestData, id: string): QuestData {
    const removed = new Set(data.tasks.filter(t => t.questId === id).map(t => t.id));
    const activeTimer: ActiveTimer =
      data.activeTimer.taskId && removed.has(data.activeTimer.taskId)
        ? { taskId: null, startedAtTimestamp: null }
        : data.activeTimer;
    const nextRoutines = data.routines?.map(r => (r.questId === id ? { ...r, questId: '' } : r));
    return {
      ...data,
      activeTimer,
      quests: data.quests.filter(q => q.id !== id),
      tasks: data.tasks.filter(t => t.questId !== id),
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
    patch: Partial<Omit<Routine, 'id' | 'logsByDate'>>,
  ): QuestData {
    const list = data.routines ?? [];
    if (!list.some(r => r.id === id)) return data;
    return {
      ...data,
      routines: list.map(r => {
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
    const next = (data.routines ?? []).filter(r => r.id !== id);
    if (next.length === 0) {
      const { routines: _removed, ...rest } = data;
      return rest;
    }
    return { ...data, routines: next };
  },

  toggleRoutineDone(data: QuestData, id: string, dateISO: string): QuestData {
    if (!isValidDateISO(dateISO)) return data;
    const list = data.routines ?? [];
    if (!list.some(r => r.id === id)) return data;
    return {
      ...data,
      routines: list.map(r => {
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
    if (!list.some(r => r.id === id)) return data;
    const seconds = Math.max(0, Math.round(minutes * 60));
    return {
      ...data,
      routines: list.map(r => {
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
      patch.rating === null ? undefined : patch.rating !== undefined ? patch.rating : existing?.rating;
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
    };
  },

  importData(data: QuestData, rawImported: unknown, todayISO: string): QuestData {
    return parseAndNormalizeData(rawImported, todayISO) ?? data;
  },
};
