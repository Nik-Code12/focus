import {
  addDaysISO,
  getWeekStartISO,
  routineCompletedCountOnDates,
  routineSecondsOnDates,
  routineTotalSeconds,
  sumTimeByDate,
  taskSecondsOnDates,
  type Quest,
  type Routine,
  type Task,
} from "@/lib/quest-model";

/** Format a duration as "52h 37m", "45m" or "0m". */
export function formatHoursMinutes(totalSeconds: number): string {
  const s = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/** Safe integer percentage; returns 0 when the denominator is 0 or values are not finite. */
export function safePercent(part: number, whole: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return 0;
  return Math.round((part / whole) * 100);
}

/** Date a completed task's step completion is credited to (completion date, falling back to scheduled date). */
export function creditDate(task: Task): string | null {
  return task.completedOn ?? task.scheduledDate;
}

/** Total committed seconds on a task (paused or completed). */
export function taskTotalSeconds(task: Task): number {
  const byDateSum = sumTimeByDate(task.timeByDate);
  if (byDateSum > 0) return byDateSum;
  return Number.isFinite(task.elapsedSeconds) && task.elapsedSeconds > 0
    ? Math.floor(task.elapsedSeconds)
    : 0;
}

/** Tasks with committed logged focus time (paused or completed). */
export function loggedTasks(tasks: Task[]): Task[] {
  return tasks.filter((t) => taskTotalSeconds(t) > 0);
}

export function allTimeSeconds(tasks: Task[], routines: Routine[] = []): number {
  const taskSecs = tasks.reduce((sum, t) => sum + taskTotalSeconds(t), 0);
  const routineSecs = routines.reduce((sum, r) => sum + routineTotalSeconds(r), 0);
  return taskSecs + routineSecs;
}

export function secondsOnDates(tasks: Task[], dates: string[], routines: Routine[] = []): number {
  const set = new Set(dates);
  const taskSecs = tasks.reduce((sum, t) => sum + taskSecondsOnDates(t, set), 0);
  const routineSecs = routines.reduce((sum, r) => sum + routineSecondsOnDates(r, set), 0);
  return taskSecs + routineSecs;
}

export function weekDaysFrom(weekStartISO: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysISO(weekStartISO, i));
}

/** Committed seconds per quest id on the given dates; items whose quest is not in `quests` count as "other". */
export function secondsByQuest(
  tasks: Task[],
  dates: string[],
  quests: Quest[],
  routines: Routine[] = [],
): { byQuest: Map<string, number>; other: number } {
  const set = new Set(dates);
  const ids = new Set(quests.map((q) => q.id));
  const byQuest = new Map<string, number>(quests.map((q) => [q.id, 0]));
  let other = 0;
  for (const t of tasks) {
    const secs = taskSecondsOnDates(t, set);
    if (secs <= 0) continue;
    if (ids.has(t.questId)) byQuest.set(t.questId, (byQuest.get(t.questId) ?? 0) + secs);
    else other += secs;
  }
  for (const r of routines) {
    const secs = routineSecondsOnDates(r, set);
    if (secs <= 0) continue;
    if (ids.has(r.questId)) byQuest.set(r.questId, (byQuest.get(r.questId) ?? 0) + secs);
    else other += secs;
  }
  return { byQuest, other };
}

/** All-time committed seconds per quest id across all tasks and routines. */
export function allTimeSecondsByQuest(
  tasks: Task[],
  quests: Quest[],
  routines: Routine[] = [],
): { byQuest: Map<string, number>; other: number } {
  const ids = new Set(quests.map((q) => q.id));
  const byQuest = new Map<string, number>(quests.map((q) => [q.id, 0]));
  let other = 0;
  for (const t of tasks) {
    const secs = taskTotalSeconds(t);
    if (secs <= 0) continue;
    if (ids.has(t.questId)) byQuest.set(t.questId, (byQuest.get(t.questId) ?? 0) + secs);
    else other += secs;
  }
  for (const r of routines) {
    const secs = routineTotalSeconds(r);
    if (secs <= 0) continue;
    if (ids.has(r.questId)) byQuest.set(r.questId, (byQuest.get(r.questId) ?? 0) + secs);
    else other += secs;
  }
  return { byQuest, other };
}

/** Days to divide by for the daily average: elapsed days in the current week, 7 for past weeks. */
export function averageDivisor(weekStartISO: string, todayISO: string): number {
  if (getWeekStartISO(todayISO) !== weekStartISO) return 7;
  const days = weekDaysFrom(weekStartISO);
  return Math.max(1, days.indexOf(todayISO) + 1);
}

/** Count completed tasks + routine checkoffs whose completion credit date falls inside `dates`. */
export function completedCountOnDates(
  tasks: Task[],
  dates: string[],
  routines: Routine[] = [],
): number {
  const set = new Set(dates);
  let count = 0;
  for (const t of tasks) {
    if (!t.done) continue;
    const d = creditDate(t);
    if (d && set.has(d)) count += 1;
  }
  for (const r of routines) {
    count += routineCompletedCountOnDates(r, set);
  }
  return count;
}

/** Count completed tasks + routine checkoffs for a specific quest whose completion date falls inside `dates`. */
export function completedCountForQuestOnDates(
  tasks: Task[],
  questId: string,
  dates: string[],
  routines: Routine[] = [],
): number {
  const set = new Set(dates);
  let count = 0;
  for (const t of tasks) {
    if (!t.done || t.questId !== questId) continue;
    const d = creditDate(t);
    if (d && set.has(d)) count += 1;
  }
  for (const r of routines) {
    if (r.questId !== questId) continue;
    count += routineCompletedCountOnDates(r, set);
  }
  return count;
}

/** Totals for `count` consecutive weeks ending with `endWeekStartISO`, oldest first, with 4-week rolling averages. */
export function recentWeeks(
  tasks: Task[],
  endWeekStartISO: string,
  count = 8,
  routines: Routine[] = [],
) {
  const all = Array.from({ length: count + 3 }, (_, i) => {
    const start = addDaysISO(endWeekStartISO, -(count + 2 - i) * 7);
    return { start, seconds: secondsOnDates(tasks, weekDaysFrom(start), routines) };
  });
  return all.slice(3).map((w, i) => {
    const window = all.slice(i, i + 4);
    return { ...w, rollingAverage: window.reduce((s, x) => s + x.seconds, 0) / 4 };
  });
}
