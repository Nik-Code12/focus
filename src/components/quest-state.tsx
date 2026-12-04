import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  canScheduleOpenTaskOnDate,
  getWeekDaysISO,
  hoursFor,
  liveElapsedSeconds,
  openTasksCountForDate,
  seedData,
  toLocalDateISO,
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
  saveLocalData,
  syncWithDiskOnStartup,
} from '@/lib/store';

function useQuestState() {
  const [todayISO, setTodayISO] = useState(() => toLocalDateISO());
  const [data, setData] = useState<QuestData>(() => seedData(todayISO));
  const [now, setNow] = useState(() => Date.now());
  const [rankDialogOpen, setRankDialogOpen] = useState(false);
  const [lastSelectedQuestId, setLastSelectedQuestId] = useState('');
  const todayRef = useRef(todayISO);
  todayRef.current = todayISO;
  const userMutatedRef = useRef(false);

  useEffect(() => {
    const clientToday = toLocalDateISO();
    todayRef.current = clientToday;
    setTodayISO(clientToday);
    const localLoaded = loadData(clientToday);
    setData(localLoaded);
    saveLocalData(localLoaded);
    setNow(Date.now());

    let cancelled = false;
    void syncWithDiskOnStartup(clientToday).then(diskData => {
      if (!cancelled && diskData && !userMutatedRef.current) {
        setData(diskData);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const running = data.activeTimer.startedAtTimestamp !== null;

  useEffect(() => {
    const syncClock = () => {
      const currentNow = Date.now();
      setNow(currentNow);
      const nextToday = toLocalDateISO(new Date(currentNow));
      if (nextToday !== todayRef.current) {
        todayRef.current = nextToday;
        setTodayISO(nextToday);
        setData(d => {
          const next = actions.rolloverTasks(d, nextToday);
          if (next !== d) saveData(next);
          return next;
        });
      }
    };

    const intervalMs = running ? 250 : 30_000;
    const timer = window.setInterval(syncClock, intervalMs);
    const onVisibility = () => {
      if (!document.hidden) syncClock();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', syncClock);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', syncClock);
    };
  }, [running]);

  const apply = (fn: (d: QuestData, at: number) => QuestData) => {
    const at = Date.now();
    userMutatedRef.current = true;
    setNow(at);
    setData(d => {
      const next = fn(d, at);
      if (next !== d) saveData(next);
      return next;
    });
  };

  const weekDays = useMemo(() => getWeekDaysISO(todayISO, 0), [todayISO]);
  const questOf = (id: string) => data.quests.find(q => q.id === id);
  const routines = data.routines ?? [];

  return {
    data,
    todayISO,
    weekDays,
    quests: data.quests,
    activeQuests: data.quests.filter(q => !q.archived),
    tasks: data.tasks,
    routines,
    activeRoutines: routines.filter(r => !r.archived),
    activeId: data.activeTimer.taskId,
    running,
    weeklyFloorGoal: data.weeklyFloorGoal,
    weeklyReviews: data.weeklyReviews ?? {},
    todayHours: hoursFor(data.tasks, [todayISO], data.activeTimer, now, routines),
    weekHours: hoursFor(data.tasks, weekDays, data.activeTimer, now, routines),
    rankDialogOpen,
    setRankDialogOpen,
    lastSelectedQuestId,
    setLastSelectedQuestId,
    elapsedOf: (task: Task) => liveElapsedSeconds(task, data.activeTimer, now),
    questOf,
    openCountForDate: (dateISO: string | null, excludeTaskId?: string) =>
      openTasksCountForDate(data.tasks, dateISO, excludeTaskId),
    canScheduleOnDate: (dateISO: string | null, excludeTaskId?: string) =>
      canScheduleOpenTaskOnDate(data.tasks, dateISO, excludeTaskId),
    toggleTimer: (id: string) => apply((d, at) => actions.toggleTimer(d, id, at)),
    startTimer: (id: string) => apply((d, at) => actions.startTimer(d, id, at)),
    complete: (id: string) => apply((d, at) => actions.complete(d, id, at)),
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
    shiftTaskWeek: (draggedId: string, deltaDays: number) =>
      apply(d => actions.shiftTaskWeek(d, draggedId, deltaDays, todayRef.current)),
    applyTodayRanking: (orderedIds: string[], rankedIds: string[], deferredIds: string[]) =>
      apply((d, at) =>
        actions.applyTodayRanking(d, orderedIds, rankedIds, deferredIds, todayRef.current, at),
      ),
    deleteTask: (id: string) => apply(d => actions.deleteTask(d, id)),
    addQuest: (name: string, color: QuestColor) =>
      apply(d => actions.addQuest(d, { id: crypto.randomUUID(), name, color })),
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
    saveWeeklyReview: (
      weekStartISO: string,
      patch: { rating?: WeeklyReviewRating | null; note?: string },
    ) => apply((d, at) => actions.saveWeeklyReview(d, weekStartISO, patch, at)),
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

type QuestState = ReturnType<typeof useQuestState>;
const QuestContext = createContext<QuestState | null>(null);

export function QuestProvider({ children }: { children: ReactNode }) {
  const state = useQuestState();
  return <QuestContext.Provider value={state}>{children}</QuestContext.Provider>;
}

export function useQuest() {
  const state = useContext(QuestContext);
  if (!state) throw new Error('QuestProvider is required');
  return state;
}
