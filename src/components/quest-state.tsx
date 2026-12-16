import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  canScheduleOpenTaskOnDate,
  computeDayScorecard,
  DEFAULT_DAILY_FLOOR_GOAL,
  DEFAULT_SETTINGS,
  dayStartHourOf,
  focusDayISO,
  formatDurationHM,
  getWeekDaysISO,
  hoursFor,
  isDayWon,
  tasksWithLiveTimer,
  liveElapsedSeconds,
  MAX_NORTH_STARS,
  sprintEndsAt,
  openTasksCountForDate,
  seedData,
  type FocusSettings,
  type QuestColor,
  type QuestData,
  type Routine,
  type RoutineSchedule,
  type Task,
  type WeeklyReviewRating,
} from '@/lib/quest-model';
import {
  actions,
  loadData,
  parseAndNormalizeData,
  saveData,
  saveDiskData,
  saveLocalData,
  setDiskWriteListener,
  setDiskWritesEnabled,
  syncWithDiskOnStartup,
  type DiskSyncResult,
} from '@/lib/store';

/**
 * pending: reading the disk copy · ready: disk is the source of truth and receives writes ·
 * unavailable: no disk API (web/tests), localStorage only · error: disk read failed, writes blocked.
 */
/** A sprint target set in the Focus Pod: `minutes` measured from the task's elapsed `baseSeconds`. */
export type SprintTarget = { taskId: string; minutes: number; baseSeconds: number };

export type DiskStatus = 'pending' | 'ready' | 'unavailable' | 'error';
type DataOp = (d: QuestData) => QuestData;
import {
  playDayWonChord,
  playSprintDoneChime,
  playSubstepTick,
  playTaskCompleteChime,
  playTomorrowLockedChime,
  type RewardEvent,
} from '@/lib/rewards';
import { getFocusDesktop } from '@/lib/desktop-bridge';

/** An in-app sprint alert that fires later than this (sleep, a hidden window) is skipped. */
const SPRINT_ALERT_GRACE_MS = 60_000;

/**
 * Alerts once when the running sprint reaches its target: a chime and a toast in the window,
 * and (desktop app) a Windows notification from the main process when the window isn't
 * focused. Rescheduled when the timer pauses or resumes, cancelled when the sprint changes.
 */
function useSprintAlert(
  data: QuestData,
  sprint: SprintTarget | null,
  emitReward: (event: Omit<RewardEvent, 'id'>, durationMs?: number) => void,
) {
  const task = sprint ? data.tasks.find(t => t.id === sprint.taskId) : undefined;
  const endsAt = sprint && task ? sprintEndsAt(task, data.activeTimer, sprint) : null;
  const key = sprint ? `${sprint.taskId}:${sprint.minutes}:${sprint.baseSeconds}` : '';
  const minutes = sprint?.minutes ?? 0;
  const taskTitle = task?.title ?? '';
  const color: QuestColor = data.quests.find(q => q.id === task?.questId)?.color ?? 'glacier';
  const soundOn = (data.settings?.sound ?? DEFAULT_SETTINGS.sound) !== false;
  const firedRef = useRef(new Set<string>());

  useEffect(() => {
    if (endsAt === null || firedRef.current.has(key)) return;
    const delay = endsAt - Date.now();
    if (delay <= 0) return;
    const desktop = getFocusDesktop();
    const title = `${minutes}m sprint done`;
    desktop?.scheduleSprintAlert?.({ at: endsAt, title, body: taskTitle, silent: !soundOn });
    const handle = window.setTimeout(() => {
      firedRef.current.add(key);
      if (Date.now() - endsAt > SPRINT_ALERT_GRACE_MS) return;
      // In the desktop app a window in the tray still reports itself "visible", so go by
      // focus: unfocused, the Windows notification makes the sound instead.
      const hearsChime = desktop?.scheduleSprintAlert
        ? document.hasFocus()
        : document.visibilityState === 'visible';
      if (hearsChime) playSprintDoneChime(soundOn);
      emitReward({ kind: 'sprint', color, title, subtitle: taskTitle }, 4000);
    }, delay);
    return () => {
      window.clearTimeout(handle);
      desktop?.cancelSprintAlert?.();
    };
  }, [endsAt, key, minutes, taskTitle, color, soundOn, emitReward]);
}

function useQuestState() {
  const [todayISO, setTodayISO] = useState(() =>
    focusDayISO(Date.now(), DEFAULT_SETTINGS.dayStartHour),
  );
  const [data, setData] = useState<QuestData>(() => seedData(todayISO));
  // Coarse clock (15-second steps) for the live score and hour totals. The per-second clock
  // for stopwatches lives in <LiveClock>, so its ticks don't redraw the whole app.
  const [now, setNow] = useState(() => coarseClock(Date.now()));
  const [rankDialogOpen, setRankDialogOpen] = useState(false);
  const [lastSelectedQuestId, setLastSelectedQuestId] = useState('');
  const [rewardEvent, setRewardEvent] = useState<RewardEvent | null>(null);
  const [dayWonBannerDismissedFor, setDayWonBannerDismissedFor] = useState<string | null>(null);
  // Kept here rather than in the Focus Pod so it survives switching pages.
  const [sprintTarget, setSprintTarget] = useState<SprintTarget | null>(null);
  const [diskStatus, setDiskStatus] = useState<DiskStatus>('pending');
  const [diskError, setDiskError] = useState<string | null>(null);
  const [diskWriteFailed, setDiskWriteFailed] = useState(false);
  const todayRef = useRef(todayISO);
  todayRef.current = todayISO;
  const dataRef = useRef(data);
  dataRef.current = data;
  const dayStartHour = dayStartHourOf(data);
  const dayStartRef = useRef(dayStartHour);
  dayStartRef.current = dayStartHour;
  // Every change made before the disk copy is loaded is recorded here and replayed on
  // top of the disk data once it arrives, so neither the disk data nor the change is lost.
  // null once the disk copy is authoritative (or there is no disk).
  const pendingOpsRef = useRef<DataOp[] | null>([]);
  const rewardSeqRef = useRef(0);
  const rewardTimerRef = useRef<number | null>(null);

  const emitReward = useCallback((event: Omit<RewardEvent, 'id'>, durationMs = 2400) => {
    rewardSeqRef.current += 1;
    const id = rewardSeqRef.current;
    setRewardEvent({ ...event, id });
    if (typeof window !== 'undefined') {
      if (rewardTimerRef.current !== null) window.clearTimeout(rewardTimerRef.current);
      rewardTimerRef.current = window.setTimeout(() => {
        setRewardEvent(curr => (curr?.id === id ? null : curr));
        rewardTimerRef.current = null;
      }, durationMs);
    }
  }, []);

  useSprintAlert(
    data,
    sprintTarget && sprintTarget.taskId === data.activeTimer.taskId ? sprintTarget : null,
    emitReward,
  );

  useEffect(() => {
    return () => {
      if (rewardTimerRef.current !== null) window.clearTimeout(rewardTimerRef.current);
    };
  }, []);

  const applyDiskResult = useCallback((result: DiskSyncResult) => {
    if (result.status === 'unavailable') {
      pendingOpsRef.current = null;
      setDiskWritesEnabled(false);
      setDiskStatus('unavailable');
      setDiskError(null);
      return;
    }
    if (result.status === 'error') {
      // Keep recording changes so a successful retry can replay them onto the disk copy.
      setDiskWritesEnabled(false);
      setDiskStatus('error');
      setDiskError(result.message);
      return;
    }
    const ops = pendingOpsRef.current ?? [];
    pendingOpsRef.current = null;
    setDiskWritesEnabled(true);
    setDiskStatus('ready');
    setDiskError(null);
    if (result.data === null) {
      // Fresh install: no data file yet, so the current state becomes the disk copy.
      saveData(dataRef.current);
      return;
    }
    let next = result.data;
    for (const op of ops) next = op(next);
    setData(next);
    saveLocalData(next);
    if (ops.length > 0) saveDiskData(next);
  }, []);

  useEffect(() => {
    const localLoaded = loadData();
    const clientToday = focusDayISO(Date.now(), dayStartHourOf(localLoaded));
    todayRef.current = clientToday;
    setTodayISO(clientToday);
    setData(localLoaded);
    saveLocalData(localLoaded);
    setNow(coarseClock(Date.now()));

    setDiskWriteListener(ok => setDiskWriteFailed(!ok));
    let cancelled = false;
    // No date passed: the disk data's own day-start setting decides what "today" is.
    void syncWithDiskOnStartup().then(result => {
      if (!cancelled) applyDiskResult(result);
    });
    return () => {
      cancelled = true;
      setDiskWriteListener(null);
      setDiskWritesEnabled(false);
    };
  }, [applyDiskResult]);

  const retryDisk = useCallback(() => {
    if (pendingOpsRef.current === null) {
      // Disk was already loaded: only the last write failed, so send the current state again.
      saveDiskData(dataRef.current);
      return;
    }
    setDiskStatus('pending');
    void syncWithDiskOnStartup().then(applyDiskResult);
  }, [applyDiskResult]);

  /** Record a change for replay while the disk copy is not loaded yet. */
  const record = (op: DataOp) => {
    pendingOpsRef.current?.push(op);
  };

  const running = data.activeTimer.startedAtTimestamp !== null;

  /**
   * Switch to a new Focus day when the clock (or the day-start setting) says so: roll
   * unfinished tasks forward and load yesterday's locked #1 First Move into the Focus Pod,
   * exactly as a fresh launch would. This is what runs overnight while Focus sits in the tray.
   */
  const checkDay = useCallback((currentNow: number) => {
    const nextToday = focusDayISO(currentNow, dayStartRef.current);
    if (nextToday === todayRef.current) return;
    todayRef.current = nextToday;
    setTodayISO(nextToday);
    setData(d => {
      const next = actions.beginDay(d, nextToday);
      if (next !== d) saveData(next);
      return next;
    });
  }, []);

  // Data loaded or the day-start setting changed: re-evaluate which day it is.
  useEffect(() => {
    checkDay(Date.now());
  }, [dayStartHour, checkDay]);

  /** Called by <LiveClock> on every tick: advance the coarse clock and check for a new day. */
  const onClockTick = useCallback(
    (currentNow: number) => {
      setNow(coarseClock(currentNow)); // same 15-second step -> no re-render
      checkDay(currentNow);
    },
    [checkDay],
  );

  const apply = useCallback((fn: (d: QuestData, at: number) => QuestData) => {
    const at = Date.now();
    const op: DataOp = d => fn(d, at);
    pendingOpsRef.current?.push(op);
    setNow(coarseClock(at));
    setData(d => {
      const next = op(d);
      if (next !== d) saveData(next);
      return next;
    });
  }, []);

  const weekDays = useMemo(() => getWeekDaysISO(todayISO, 0), [todayISO]);
  const questOf = (id: string) => data.quests.find(q => q.id === id);
  const routines = data.routines ?? [];
  const activeQuests = useMemo(() => data.quests.filter(q => !q.archived), [data.quests]);
  const settings: FocusSettings = useMemo(
    () => ({ ...DEFAULT_SETTINGS, ...(data.settings ?? {}) }),
    [data.settings],
  );
  const dailyFloorGoal = data.dailyFloorGoal ?? DEFAULT_DAILY_FLOOR_GOAL;
  const dailyReviews = data.dailyReviews ?? {};

  // Tasks including the running session, so the Day Ring and hour totals move while the
  // timer runs instead of jumping on pause. Refreshed every 15 seconds, not on every tick.
  const liveClock = data.activeTimer.startedAtTimestamp === null ? 0 : now;
  const liveTasks = useMemo(
    () =>
      liveClock === 0
        ? data.tasks
        : tasksWithLiveTimer(data.tasks, data.activeTimer, liveClock, dayStartHour),
    [data.tasks, data.activeTimer, liveClock, dayStartHour],
  );

  const todayScorecard = useMemo(
    () => computeDayScorecard(liveTasks, routines, todayISO, dailyFloorGoal),
    [liveTasks, routines, todayISO, dailyFloorGoal],
  );
  const dayWon = useMemo(() => isDayWon(data.tasks, todayISO), [data.tasks, todayISO]);

  // Keep Electron quick-capture window aware of the live 3 North Stars and Today's cap
  useEffect(() => {
    const desktop = getFocusDesktop();
    if (!desktop?.syncQuickCaptureMeta) return;
    desktop.syncQuickCaptureMeta({
      northStars: activeQuests.slice(0, MAX_NORTH_STARS).map(q => ({
        id: q.id,
        name: q.name,
        color: q.color,
      })),
      todayFull: !canScheduleOpenTaskOnDate(data.tasks, todayISO),
    });
  }, [activeQuests, data.tasks, todayISO]);

  // Listen for ideas captured via global Electron quick-capture hotkey
  useEffect(() => {
    const desktop = getFocusDesktop();
    if (!desktop?.onQuickCapture) return;
    return desktop.onQuickCapture(payload => {
      const title = payload?.title?.trim();
      if (!title) return undefined;
      // The capture id becomes the task id, so a capture delivered twice is added once.
      const id = payload.id || crypto.randomUUID();
      const placeFor = (d: QuestData) => {
        const currentToday = todayRef.current;
        const scheduledDate =
          payload.target === 'today' && canScheduleOpenTaskOnDate(d.tasks, currentToday)
            ? currentToday
            : null;
        const quest =
          d.quests.find(q => q.id === payload.questId && !q.archived) ??
          d.quests.find(q => !q.archived);
        return { scheduledDate, quest };
      };

      const existing = dataRef.current.tasks.find(t => t.id === id);
      if (!existing) {
        apply(d => {
          if (d.tasks.some(t => t.id === id)) return d;
          const { scheduledDate, quest } = placeFor(d);
          return actions.addTask(
            d,
            { id, title, scheduledDate, questId: quest?.id ?? '' },
            'bottom',
            todayRef.current,
          );
        });
      }
      const placed = existing
        ? {
            scheduledDate: existing.scheduledDate,
            quest: dataRef.current.quests.find(q => q.id === existing.questId),
          }
        : placeFor(dataRef.current);
      return {
        id,
        target: placed.scheduledDate === todayRef.current ? 'today' : 'backlog',
        questName: placed.quest?.name ?? '',
      };
    });
  }, [apply]);

  const complete = (id: string, origin?: { x?: number; y?: number }) => {
    const at = Date.now();
    record(d => actions.complete(d, id, at));
    setNow(coarseClock(at));
    setData(d => {
      const target = d.tasks.find(t => t.id === id);
      const wasDone = target?.done ?? false;
      const next = actions.complete(d, id, at);
      if (next !== d) {
        saveData(next);
        if (!wasDone && target) {
          const soundOn = (next.settings?.sound ?? DEFAULT_SETTINGS.sound) !== false;
          const completedTask = next.tasks.find(t => t.id === id);
          const quest = next.quests.find(q => q.id === target.questId);
          // actions.complete records the day the first time it is won; only then celebrate.
          const celebrateDayWon = next.dayWonOn !== d.dayWonOn;
          const color: QuestColor = quest?.color ?? 'glacier';
          const focusSecs = completedTask?.elapsedSeconds ?? target.elapsedSeconds;
          const timeLabel = focusSecs >= 60 ? ` · ${formatDurationHM(focusSecs)} focused` : '';

          if (celebrateDayWon) {
            playDayWonChord(soundOn);
            emitReward(
              {
                kind: 'day-won',
                color,
                title: 'Day won',
                subtitle: `${quest?.name ?? 'North Star'}${timeLabel}`,
                x: origin?.x,
                y: origin?.y,
              },
              3400,
            );
          } else {
            playTaskCompleteChime(soundOn);
            emitReward(
              {
                kind: 'task',
                color,
                title: `${quest?.name ?? 'Completed'}${timeLabel}`,
                subtitle: target.title,
                x: origin?.x,
                y: origin?.y,
              },
              2200,
            );
          }
        }
      }
      return next;
    });
  };

  const toggleChecklistItem = (taskId: string, itemId: string, origin?: { x?: number; y?: number }) => {
    const at = Date.now();
    record(d => actions.toggleChecklistItem(d, taskId, itemId));
    setNow(coarseClock(at));
    setData(d => {
      const task = d.tasks.find(t => t.id === taskId);
      const item = task?.checklist?.find(i => i.id === itemId);
      const next = actions.toggleChecklistItem(d, taskId, itemId);
      if (next !== d) {
        saveData(next);
        if (item && !item.done) {
          const soundOn = (next.settings?.sound ?? DEFAULT_SETTINGS.sound) !== false;
          const quest = next.quests.find(q => q.id === task?.questId);
          playSubstepTick(soundOn);
          emitReward(
            {
              kind: 'substep',
              color: quest?.color ?? 'glacier',
              x: origin?.x,
              y: origin?.y,
            },
            900,
          );
        }
      }
      return next;
    });
  };

  const lockTomorrow = (reviewDateISO: string, firstMoveTaskId: string | null) => {
    const at = Date.now();
    record(d => actions.lockTomorrow(d, reviewDateISO, firstMoveTaskId, at));
    setNow(coarseClock(at));
    setData(d => {
      const next = actions.lockTomorrow(d, reviewDateISO, firstMoveTaskId, at);
      if (next !== d) {
        saveData(next);
        const soundOn = (next.settings?.sound ?? DEFAULT_SETTINGS.sound) !== false;
        playTomorrowLockedChime(soundOn);
        const firstMove = firstMoveTaskId
          ? next.tasks.find(t => t.id === firstMoveTaskId)
          : undefined;
        const quest = firstMove ? next.quests.find(q => q.id === firstMove.questId) : undefined;
        emitReward(
          {
            kind: 'locked',
            color: quest?.color ?? 'glacier',
            title: 'Tomorrow locked in',
            subtitle: firstMove ? `First move: ${firstMove.title}` : 'Your slate is set.',
          },
          2800,
        );
      }
      return next;
    });
  };

  return {
    data,
    diskStatus,
    diskError,
    diskWriteFailed,
    retryDisk,
    todayISO,
    weekDays,
    quests: data.quests,
    activeQuests,
    canAddNorthStar: activeQuests.length < MAX_NORTH_STARS,
    tasks: data.tasks,
    routines,
    activeRoutines: routines.filter(r => !r.archived),
    activeId: data.activeTimer.taskId,
    running,
    weeklyFloorGoal: data.weeklyFloorGoal,
    dailyFloorGoal,
    weeklyReviews: data.weeklyReviews ?? {},
    dailyReviews,
    settings,
    todayHours: hoursFor(liveTasks, [todayISO], undefined, undefined, routines),
    weekHours: hoursFor(liveTasks, weekDays, undefined, undefined, routines),
    todayScorecard,
    dayWon,
    dayWonBannerDismissed: dayWonBannerDismissedFor === todayISO,
    dismissDayWonBanner: () => setDayWonBannerDismissedFor(todayISO),
    rewardEvent,
    dismissReward: () => setRewardEvent(null),
    /** The sprint target for the task in the Focus Pod (null when Open or set for another task). */
    sprint: sprintTarget && sprintTarget.taskId === data.activeTimer.taskId ? sprintTarget : null,
    setSprint: setSprintTarget,
    rankDialogOpen,
    setRankDialogOpen,
    lastSelectedQuestId,
    setLastSelectedQuestId,
    /** Elapsed seconds at render time. To show a ticking time, use useLiveElapsed instead. */
    elapsedOf: (task: Task) => liveElapsedSeconds(task, data.activeTimer, Date.now()),
    elapsedAt: (task: Task, at: number) => liveElapsedSeconds(task, data.activeTimer, at),
    onClockTick,
    questOf,
    openCountForDate: (dateISO: string | null, excludeTaskId?: string) =>
      openTasksCountForDate(data.tasks, dateISO, excludeTaskId),
    canScheduleOnDate: (dateISO: string | null, excludeTaskId?: string) =>
      canScheduleOpenTaskOnDate(data.tasks, dateISO, excludeTaskId),
    toggleTimer: (id: string) => apply((d, at) => actions.toggleTimer(d, id, at)),
    startTimer: (id: string) => apply((d, at) => actions.startTimer(d, id, at)),
    complete,
    addTask: (
      title: string,
      scheduledDate: string | null,
      placement: 'top' | 'bottom',
      questId: string,
    ) =>
      apply(d =>
        actions.addTask(
          d,
          { id: crypto.randomUUID(), title, scheduledDate, questId },
          placement,
          todayRef.current,
        ),
      ),
    updateTask: (id: string, patch: Partial<Omit<Task, 'id'>>) =>
      apply((d, at) => actions.updateTask(d, id, patch, at)),
    addChecklistItem: (taskId: string, title: string) =>
      apply(d => actions.addChecklistItem(d, taskId, { id: crypto.randomUUID(), title })),
    toggleChecklistItem,
    renameChecklistItem: (taskId: string, itemId: string, title: string) =>
      apply(d => actions.renameChecklistItem(d, taskId, itemId, title)),
    removeChecklistItem: (taskId: string, itemId: string) =>
      apply(d => actions.removeChecklistItem(d, taskId, itemId)),
    moveTaskToTarget: (
      draggedId: string,
      targetId: string,
      position: 'before' | 'after',
      promoteTopIfPaused = false,
    ) =>
      apply(d =>
        actions.moveTaskToTarget(
          d,
          draggedId,
          targetId,
          position,
          todayRef.current,
          promoteTopIfPaused,
        ),
      ),
    moveTaskToDate: (
      draggedId: string,
      scheduledDate: string | null,
      promoteTopIfPaused = false,
    ) =>
      apply(d =>
        actions.moveTaskToDate(d, draggedId, scheduledDate, todayRef.current, promoteTopIfPaused),
      ),
    carryOverUnfinished: (taskId: string, scheduledDate: string | null) =>
      apply(d => actions.carryOverUnfinished(d, taskId, scheduledDate, todayRef.current)),
    shiftTaskWeek: (draggedId: string, deltaDays: number) =>
      apply(d => actions.shiftTaskWeek(d, draggedId, deltaDays, todayRef.current)),
    applyTodayRanking: (orderedIds: string[], rankedIds: string[], deferredIds: string[]) =>
      apply((d, at) =>
        actions.applyTodayRanking(d, orderedIds, rankedIds, deferredIds, todayRef.current, at),
      ),
    deleteTask: (id: string) => apply(d => actions.deleteTask(d, id)),
    addQuest: (name: string, color: QuestColor, why?: string) =>
      apply(d => actions.addQuest(d, { id: crypto.randomUUID(), name, color, why })),
    updateQuest: (id: string, patch: Parameters<typeof actions.updateQuest>[2]) =>
      apply(d => actions.updateQuest(d, id, patch)),
    deleteQuest: (id: string) => apply(d => actions.deleteQuest(d, id)),
    addRoutine: (
      title: string,
      questId: string,
      schedule: RoutineSchedule,
      estimatedMinutes: number,
      scheduledTime?: string,
    ) =>
      apply(d =>
        actions.addRoutine(d, {
          id: crypto.randomUUID(),
          title,
          questId,
          schedule,
          scheduledTime,
          estimatedMinutes,
        }),
      ),
    updateRoutine: (id: string, patch: Partial<Omit<Routine, 'id' | 'logsByDate'>>) =>
      apply(d => actions.updateRoutine(d, id, patch)),
    deleteRoutine: (id: string) => apply(d => actions.deleteRoutine(d, id)),
    toggleRoutineDone: (id: string, dateISO: string = todayRef.current) =>
      apply(d => actions.toggleRoutineDone(d, id, dateISO)),
    setRoutineDayMinutes: (id: string, minutes: number, dateISO: string = todayRef.current) =>
      apply(d => actions.setRoutineDayMinutes(d, id, dateISO, minutes)),
    setWeeklyFloorGoal: (hours: number) => apply(d => actions.setWeeklyFloorGoal(d, hours)),
    setDailyFloorGoal: (hours: number) => apply(d => actions.setDailyFloorGoal(d, hours)),
    setSettings: (patch: Partial<FocusSettings>) => apply(d => actions.setSettings(d, patch)),
    saveWeeklyReview: (
      weekStartISO: string,
      patch: { rating?: WeeklyReviewRating | null; note?: string },
    ) => apply((d, at) => actions.saveWeeklyReview(d, weekStartISO, patch, at)),
    saveDailyReview: (
      dateISO: string,
      patch: { rating?: number | null; plus?: string[]; minus?: string[]; note?: string },
    ) => apply((d, at) => actions.saveDailyReview(d, dateISO, patch, at)),
    lockTomorrow,
    unlockDailyReview: (dateISO: string) => apply(d => actions.unlockDailyReview(d, dateISO)),
    clearAllData: () => apply(d => actions.clearAllData(d)),
    importBackup: (jsonText: string): boolean => {
      try {
        const parsed = JSON.parse(jsonText);
        const normalized = parseAndNormalizeData(parsed?.data ?? parsed, todayRef.current);
        if (!normalized) return false;
        apply(() => normalized);
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** Round a timestamp down to the coarse clock's 15-second step. */
function coarseClock(ms: number): number {
  return Math.floor(ms / 15_000) * 15_000;
}

type QuestState = ReturnType<typeof useQuestState>;
const QuestContext = createContext<QuestState | null>(null);
const ClockContext = createContext<number>(0);

/**
 * The fast clock: ticks every 250 ms while a timer runs (every 30 s otherwise), and on
 * window focus / wake. Only components that call useClockNow() redraw on a tick; the rest
 * of the app is passed through as `children`, which React leaves alone.
 */
function LiveClock({
  running,
  onTick,
  children,
}: {
  running: boolean;
  onTick: (now: number) => void;
  children: ReactNode;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const sync = () => {
      const current = Date.now();
      setNow(current);
      onTick(current);
    };
    const timer = window.setInterval(sync, running ? 250 : 30_000);
    const onVisibility = () => {
      if (!document.hidden) sync();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', sync);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', sync);
    };
  }, [running, onTick]);
  return <ClockContext.Provider value={now}>{children}</ClockContext.Provider>;
}

export function QuestProvider({ children }: { children: ReactNode }) {
  const state = useQuestState();
  return (
    <QuestContext.Provider value={state}>
      <LiveClock running={state.running} onTick={state.onClockTick}>
        {children}
      </LiveClock>
    </QuestContext.Provider>
  );
}

/** The current time, updated 4x a second while a timer runs. Subscribing redraws on each tick. */
export function useClockNow(): number {
  return useContext(ClockContext);
}

/** A task's elapsed seconds that keeps ticking while its timer runs. */
export function useLiveElapsed(task: Task | undefined): number {
  const now = useClockNow();
  const { elapsedAt } = useQuest();
  return task ? elapsedAt(task, Math.max(now, Date.now())) : 0;
}

export function useQuest() {
  const state = useContext(QuestContext);
  if (!state) throw new Error('QuestProvider is required');
  return state;
}
