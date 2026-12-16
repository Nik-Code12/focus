import { describe, expect, it } from "vitest";
import {
  addDaysISO,
  checklistProgress,
  completedStepsForQuest,
  computeDayScorecard,
  computeQuestEffortMetrics,
  computeWeeklyReview,
  DEFAULT_WEEKLY_FLOOR_GOAL,
  formatCompletedHours,
  formatCompletedSteps,
  formatDurationHM,
  formatEffortTooltip,
  formatLongDate,
  formatRoutineSchedule,
  formatSignedDurationDelta,
  formatTime,
  formatWeekHeading,
  formatWeekRangeLabel,
  getAvailableReviewWeeks,
  getNextScheduledDates,
  getWeekDaysISO,
  hoursFor,
  isDayWon,
  isRoutineScheduledOnDate,
  isValidTimeHHMM,
  liveElapsedSeconds,
  MAX_NORTH_STARS,
  MAX_OPEN_TASKS_PER_DAY,
  openTasksCountForDate,
  parseDuration,
  parseInlineQuestTag,
  routineWeeklyProgress,
  seedData,
  sortRoutinesByTime,
  splitIntervalByLocalDate,
  upNext,
} from "@/lib/quest-model";
import {
  actions,
  loadData,
  parseAndNormalizeData,
  promoteFirstMove,
  rolloverTasks,
  STORAGE_KEY,
} from "@/lib/store";

describe("Focus execution rules", () => {
  it("formats upward stopwatch as MM:SS and HH:MM:SS past 60 minutes", () => {
    expect(formatTime(0)).toBe("00:00");
    expect(formatTime(2160)).toBe("36:00");
    expect(formatTime(2161)).toBe("36:01");
    expect(formatTime(3661)).toBe("01:01:01");
  });

  it("starts seed tasks at 00:00 so initial floor totals are 0.0h", () => {
    const todayISO = "2026-11-18";
    const d = seedData(todayISO);
    expect(d.weeklyFloorGoal).toBe(DEFAULT_WEEKLY_FLOOR_GOAL);
    expect(d.tasks.every((t) => t.elapsedSeconds === 0)).toBe(true);
    expect(hoursFor(d.tasks, [todayISO])).toBe(0);
    expect(hoursFor(d.tasks, getWeekDaysISO(todayISO, 0))).toBe(0);
  });

  it("computes real local calendar weeks and formatted headings", () => {
    const todayISO = "2026-11-18";
    expect(formatLongDate(todayISO)).toBe("Wednesday, November 18");
    const week = getWeekDaysISO(todayISO, 0);
    expect(week).toEqual([
      "2026-11-16",
      "2026-11-17",
      "2026-11-18",
      "2026-11-19",
      "2026-11-20",
      "2026-11-21",
      "2026-11-22",
    ]);
    expect(formatWeekHeading(week)).toBe("November 2026");
    expect(getWeekDaysISO(todayISO, 1)[0]).toBe("2026-11-23");
    expect(getWeekDaysISO(todayISO, -1)[0]).toBe("2026-11-09");
  });

  it("limits the focus mini-queue to 3 pending tasks for today", () => {
    const todayISO = "2026-11-18";
    const d = seedData(todayISO);
    expect(upNext(d.tasks, "design", todayISO).map((t) => t.id)).toEqual([
      "impression",
      "essay",
      "run",
    ]);
  });

  it("commits elapsed time on pause across N days, preserves time on reopen, and splits midnight sessions", () => {
    const day1ISO = "2026-11-18";
    const day2ISO = "2026-11-19";
    const day3ISO = "2026-11-20";
    const week = getWeekDaysISO(day1ISO, 0);

    // Day 1: run for 45 minutes and pause (not completed yet)
    const day1Start = new Date(2026, 10, 18, 9, 0, 0).getTime();
    const base = seedData(day1ISO);
    let d = actions.startTimer(
      { ...base, tasks: base.tasks.filter((t) => t.id === "essay" || t.id === "design") },
      "essay",
      day1Start,
    );

    const essayRunning = d.tasks.find((t) => t.id === "essay")!;
    expect(liveElapsedSeconds(essayRunning, d.activeTimer, day1Start + 1_800_000)).toBe(1800);

    // While actively running (before pause), committed hours remain 0
    expect(hoursFor(d.tasks, [day1ISO], d.activeTimer, day1Start + 1_800_000)).toBe(0);

    // Pausing after 45m immediately credits 0.75h to Day 1 even though task is still incomplete
    d = actions.toggleTimer(d, "essay", day1Start + 2_700_000);
    expect(d.tasks.find((t) => t.id === "essay")?.elapsedSeconds).toBe(2700);
    expect(d.tasks.find((t) => t.id === "essay")?.timeByDate).toEqual({ [day1ISO]: 2700 });
    expect(hoursFor(d.tasks, [day1ISO])).toBeCloseTo(0.75);
    expect(hoursFor(d.tasks, week)).toBeCloseTo(0.75);

    // Rollover to Day 2: run 30m and pause -> Day 1 keeps 45m, Day 2 gets 30m
    d = rolloverTasks(d, day2ISO);
    const day2Start = new Date(2026, 10, 19, 10, 0, 0).getTime();
    d = actions.startTimer(d, "essay", day2Start);
    d = actions.toggleTimer(d, "essay", day2Start + 1_800_000);
    expect(hoursFor(d.tasks, [day1ISO])).toBeCloseTo(0.75);
    expect(hoursFor(d.tasks, [day2ISO])).toBeCloseTo(0.5);

    // Rollover to Day 3: run 15m and complete -> Day 1 = 45m, Day 2 = 30m, Day 3 = 15m, total = 90m
    d = rolloverTasks(d, day3ISO);
    const day3Start = new Date(2026, 10, 20, 14, 0, 0).getTime();
    d = actions.startTimer(d, "essay", day3Start);
    d = actions.complete(d, "essay", day3Start + 900_000);

    const finishedEssay = d.tasks.find((t) => t.id === "essay")!;
    expect(finishedEssay.done).toBe(true);
    expect(finishedEssay.completedOn).toBe(day3ISO);
    expect(finishedEssay.elapsedSeconds).toBe(5400);
    expect(finishedEssay.timeByDate).toEqual({
      [day1ISO]: 2700,
      [day2ISO]: 1800,
      [day3ISO]: 900,
    });
    expect(hoursFor(d.tasks, [day1ISO])).toBeCloseTo(0.75);
    expect(hoursFor(d.tasks, [day2ISO])).toBeCloseTo(0.5);
    expect(hoursFor(d.tasks, [day3ISO])).toBeCloseTo(0.25);
    expect(hoursFor(d.tasks, week)).toBeCloseTo(1.5);

    // Reopening keeps committed daily work intact
    d = actions.complete(d, "essay", day3Start + 900_000);
    expect(d.tasks.find((t) => t.id === "essay")?.done).toBe(false);
    expect(hoursFor(d.tasks, [day1ISO])).toBeCloseTo(0.75);
    expect(hoursFor(d.tasks, [day2ISO])).toBeCloseTo(0.5);
    expect(hoursFor(d.tasks, [day3ISO])).toBeCloseTo(0.25);

    // Midnight crossover splits cleanly across calendar days
    const lateNight = new Date(2026, 10, 18, 23, 30, 0).getTime();
    const afterMidnight = new Date(2026, 10, 19, 0, 30, 0).getTime();
    expect(splitIntervalByLocalDate(lateNight, afterMidnight)).toEqual({
      "2026-11-18": 1800,
      "2026-11-19": 1800,
    });
  });

  it("rolls unfinished past tasks to the top of today while keeping completed tasks intact", () => {
    const yesterdayISO = "2026-11-17";
    const todayISO = "2026-11-18";
    let d = seedData(todayISO);
    d = {
      ...d,
      tasks: [
        ...d.tasks,
        {
          id: "overdue",
          title: "Unfinished yesterday work",
          questId: "write",
          elapsedSeconds: 900,
          done: false,
          scheduledDate: yesterdayISO,
        },
        {
          id: "past-done",
          title: "Finished yesterday work",
          questId: "write",
          elapsedSeconds: 1800,
          completedOn: yesterdayISO,
          done: true,
          scheduledDate: yesterdayISO,
        },
      ],
    };

    const rolled = rolloverTasks(d, todayISO);
    const todayPending = rolled.tasks.filter((t) => !t.done && t.scheduledDate === todayISO);
    expect(todayPending[0]?.id).toBe("overdue");
    expect(rolled.tasks.find((t) => t.id === "past-done")?.scheduledDate).toBe(yesterdayISO);
    // Overdue task's 900s stays permanently attributed to yesterday (900 + 1800 = 2700s = 0.75h)
    expect(hoursFor(rolled.tasks, [todayISO])).toBe(0);
    expect(hoursFor(rolled.tasks, [yesterdayISO])).toBeCloseTo(0.75);

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(d));
    const reloaded = loadData(todayISO);
    expect(reloaded.tasks.find((t) => t.id === "overdue")?.scheduledDate).toBe(todayISO);
  });

  it("reorders tasks on Home, promotes top task when paused, and moves tasks across days and weeks", () => {
    const todayISO = "2026-11-18";
    let d = seedData(todayISO);

    d = actions.moveTaskToTarget(d, "essay", "design", "before", todayISO, true);
    const todayPending = d.tasks.filter((t) => !t.done && t.scheduledDate === todayISO);
    expect(todayPending[0]?.id).toBe("essay");
    expect(d.activeTimer.taskId).toBe("essay");

    const fridayISO = "2026-11-20";
    d = actions.moveTaskToDate(d, "run", fridayISO, todayISO, false);
    expect(d.tasks.find((t) => t.id === "run")?.scheduledDate).toBe(fridayISO);

    d = actions.shiftTaskWeek(d, "run", 7, todayISO);
    expect(d.tasks.find((t) => t.id === "run")?.scheduledDate).toBe("2026-11-27");

    d = actions.shiftTaskWeek(d, "run", -7, todayISO);
    expect(d.tasks.find((t) => t.id === "run")?.scheduledDate).toBe("2026-11-20");
  });

  it("updates weekly floor goal and reconciles manual logged time edits immediately across timeByDate", () => {
    const todayISO = "2026-11-18";
    const nextDayISO = "2026-11-19";
    const day1Now = new Date(2026, 10, 18, 12, 0, 0).getTime();
    const day2Now = new Date(2026, 10, 19, 12, 0, 0).getTime();
    let d = actions.setWeeklyFloorGoal(seedData(todayISO), 25);
    expect(d.weeklyFloorGoal).toBe(25);

    // Manual edit immediately credits today's hours
    d = actions.updateTask(d, "design", { elapsedSeconds: 3600 }, day1Now);
    expect(hoursFor(d.tasks, [todayISO])).toBeCloseTo(1.0);
    expect(d.tasks.find((t) => t.id === "design")?.timeByDate).toEqual({ [todayISO]: 3600 });

    // Adding 30m on Day 2 adds delta to Day 2 without altering Day 1
    d = actions.updateTask(d, "design", { elapsedSeconds: 5400 }, day2Now);
    expect(d.tasks.find((t) => t.id === "design")?.timeByDate).toEqual({
      [todayISO]: 3600,
      [nextDayISO]: 1800,
    });

    // Reducing total by 40m deducts from most recent date (Day 2) first, then Day 1
    d = actions.updateTask(d, "design", { elapsedSeconds: 3000 }, day2Now);
    expect(d.tasks.find((t) => t.id === "design")?.timeByDate).toEqual({ [todayISO]: 3000 });
    expect(hoursFor(d.tasks, [todayISO])).toBeCloseTo(3000 / 3600);
    expect(hoursFor(d.tasks, [nextDayISO])).toBe(0);
  });

  it("parses duration edits and deletes quests/tasks cleanly", () => {
    expect(parseDuration("45")).toBe(2700);
    expect(parseDuration("1:30")).toBe(90);
    expect(parseDuration("1:00:00")).toBe(3600);
    expect(parseDuration("x")).toBeNull();

    const todayISO = "2026-11-18";
    const next = actions.deleteQuest(seedData(todayISO), "north-1");
    expect(next.quests.some((q) => q.id === "north-1")).toBe(false);
    expect(next.tasks.some((t) => t.questId === "north-1")).toBe(false);
    expect(next.activeTimer.taskId).toBeNull();
  });

  it("computes relative date shifts without UTC drift", () => {
    expect(addDaysISO("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDaysISO("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("clears demo data and imports JSON backup payloads cleanly", () => {
    const todayISO = "2026-11-18";
    const initial = seedData(todayISO);
    const cleared = actions.clearAllData(initial);
    expect(cleared.tasks).toEqual([]);
    expect(cleared.quests).toEqual([]);
    expect(cleared.weeklyFloorGoal).toBe(initial.weeklyFloorGoal);

    const restored = actions.importData(cleared, initial, todayISO);
    expect(restored.tasks.length).toBe(initial.tasks.length);
    expect(restored.quests.length).toBe(initial.quests.length);
  });

  it("computes open-ended cumulative done counts and relative effort shares cleanly without NaN", () => {
    const quests = [
      { id: "q1", name: "North Star 1", color: "rose" as const, archived: false },
      { id: "q2", name: "North Star 2", color: "violet" as const, archived: false },
      { id: "q3", name: "North Star 3", color: "teal" as const, archived: false },
    ];

    // All zeros: 0% width, no NaN
    const emptyMetrics = computeQuestEffortMetrics(quests, []);
    for (const q of quests) {
      const m = emptyMetrics.get(q.id)!;
      expect(m.completedSteps).toBe(0);
      expect(m.sharePercent).toBe(0);
      expect(Number.isNaN(m.sharePercent)).toBe(false);
    }
    expect(formatCompletedSteps(0)).toBe("0 steps completed");
    expect(formatCompletedSteps(1)).toBe("1 step completed");
    expect(formatCompletedSteps(14)).toBe("14 steps completed");
    expect(formatCompletedHours(0)).toBeNull();
    expect(formatCompletedHours(5400)).toBe("1.5h");

    // Proportional distribution across active categories
    const tasks = [
      {
        id: "t1",
        title: "A",
        questId: "q1",
        elapsedSeconds: 3600,
        done: true,
        scheduledDate: "2026-11-19",
      },
      {
        id: "t2",
        title: "B",
        questId: "q1",
        elapsedSeconds: 1800,
        done: true,
        scheduledDate: "2026-11-19",
      },
      {
        id: "t3",
        title: "C",
        questId: "q1",
        elapsedSeconds: 0,
        done: true,
        scheduledDate: "2026-11-19",
      },
      {
        id: "t4",
        title: "D",
        questId: "q2",
        elapsedSeconds: 0,
        done: true,
        scheduledDate: "2026-11-19",
      },
      {
        id: "t5",
        title: "E",
        questId: "q2",
        elapsedSeconds: 900,
        done: false,
        scheduledDate: "2026-11-19",
      },
    ];

    const metrics = computeQuestEffortMetrics(quests, tasks);
    expect(metrics.get("q1")?.completedSteps).toBe(3);
    expect(metrics.get("q1")?.completedSeconds).toBe(5400);
    expect(metrics.get("q1")?.sharePercent).toBeCloseTo(75);
    expect(formatEffortTooltip(3, 75)).toBe("3 steps completed (75% of total completed steps)");

    expect(metrics.get("q2")?.completedSteps).toBe(1);
    expect(metrics.get("q2")?.sharePercent).toBeCloseTo(25);
    expect(formatEffortTooltip(1, 25)).toBe("1 step completed (25% of total completed steps)");

    expect(metrics.get("q3")?.completedSteps).toBe(0);
    expect(metrics.get("q3")?.sharePercent).toBe(0);

    // Preserves optional historicalCompletedSteps if present
    const questWithHistory = { ...quests[2]!, historicalCompletedSteps: 4 };
    expect(completedStepsForQuest(questWithHistory, tasks)).toBe(4);
  });

  it("migrates legacy saved quests with target / targetSteps without losing user data", () => {
    const legacyPayload = {
      version: 5,
      quests: [
        {
          id: "north-1",
          name: "North Star 1",
          color: "rose",
          target: 10,
          targetSteps: 10,
          archived: false,
        },
        { id: "north-2", name: "North Star 2", color: "violet", target: 7, archived: false },
      ],
      tasks: [
        {
          id: "t1",
          title: "Ship v1",
          questId: "north-1",
          elapsedSeconds: 1200,
          done: true,
          scheduledDate: "2026-11-19",
        },
      ],
      activeTimer: { taskId: null, startedAtTimestamp: null },
      weeklyFloorGoal: 20,
    };

    const normalized = parseAndNormalizeData(legacyPayload, "2026-11-19");
    expect(normalized).not.toBeNull();
    expect(normalized!.quests).toHaveLength(2);
    const firstQuest = normalized!.quests[0]!;
    expect(firstQuest).toEqual({
      id: "north-1",
      name: "North Star 1",
      color: "rose",
      archived: false,
    });
    expect("target" in firstQuest).toBe(false);
    expect("targetSteps" in firstQuest).toBe(false);
    expect(normalized!.tasks).toHaveLength(1);
    expect(normalized!.tasks[0]?.title).toBe("Ship v1");
  });

  it("computes weekly review metrics, bounded week history, and reflection persistence cleanly", () => {
    const todayISO = "2026-11-28"; // Saturday in week 2026-11-23 .. 2026-11-29
    const quests = [
      { id: "run", name: "North Star 1", color: "teal" as const, archived: false },
      { id: "write", name: "North Star 2", color: "violet" as const, archived: false },
    ];
    const tasks = [
      {
        id: "w1-a",
        title: "Weekly problem set",
        questId: "run",
        elapsedSeconds: 3600,
        completedOn: "2026-11-19",
        done: true,
        scheduledDate: "2026-11-19",
      },
      {
        id: "w2-a",
        title: "Conceptual draft",
        questId: "run",
        elapsedSeconds: 7200,
        completedOn: "2026-11-23",
        done: true,
        scheduledDate: "2026-11-23",
      },
      {
        id: "w2-b",
        title: "Project outreach",
        questId: "write",
        elapsedSeconds: 1800,
        completedOn: "2026-11-25",
        done: true,
        scheduledDate: "2026-11-25",
      },
      {
        id: "w2-open",
        title: "Not done yet",
        questId: "run",
        elapsedSeconds: 5000,
        done: false,
        scheduledDate: "2026-11-28",
      },
    ];

    expect(formatDurationHM(0)).toBe("0m");
    expect(formatDurationHM(1800)).toBe("30m");
    expect(formatDurationHM(3600)).toBe("1h");
    expect(formatDurationHM(9000)).toBe("2h 30m");
    expect(formatSignedDurationDelta(5400)).toBe("+1h 30m");
    expect(formatSignedDurationDelta(-1800)).toBe("-30m");
    expect(formatWeekRangeLabel("2026-11-23", todayISO)).toBe("Nov 23 – 29");
    expect(formatWeekRangeLabel("2025-12-29", todayISO)).toBe("Dec 29, 2025 – Jan 4, 2026");

    const weeks = getAvailableReviewWeeks(tasks, undefined, todayISO, 4);
    expect(weeks).toHaveLength(4);
    expect(weeks[0]?.weekStartISO).toBe("2026-11-23");
    expect(weeks[0]?.relativeTag).toBe("This week");
    expect(weeks[0]?.totalSeconds).toBe(14000); // includes paused w2-open (5000s) + completed (9000s)
    expect(weeks[1]?.weekStartISO).toBe("2026-11-16");
    expect(weeks[1]?.relativeTag).toBe("Last week");
    expect(weeks[1]?.totalSeconds).toBe(3600);

    const review = computeWeeklyReview(tasks, quests, "2026-11-23", 20, todayISO, 6);
    expect(review.totalSeconds).toBe(14000); // includes paused w2-open (5000s)
    expect(review.previousWeekSeconds).toBe(3600);
    expect(review.deltaSeconds).toBe(10400);
    expect(review.completedSteps).toBe(2); // still counts only completed tasks
    expect(review.deltaSteps).toBe(1);
    expect(review.elapsedDaysInWeek).toBe(6); // Mon..Sat
    expect(review.activeDaysCount).toBe(3); // Mon, Wed, Sat
    expect(review.dailyAverageSeconds).toBe(Math.round(14000 / 6));
    expect(review.peakDay?.dateISO).toBe("2026-11-23");
    expect(review.questBreakdown[0]?.name).toBe("North Star 1");
    expect(review.questBreakdown[0]?.sharePercent).toBeCloseTo((12200 / 14000) * 100);
    expect(review.fourWeekAverageSeconds).toBe(Math.round((14000 + 3600) / 4));

    // Persistence of weekly reflection rating + note
    const now = new Date(2026, 10, 28, 20, 0, 0).getTime();
    let d = seedData(todayISO);
    d = actions.saveWeeklyReview(
      d,
      "2026-11-25",
      { rating: 4, note: "Strong deep work week" },
      now,
    );
    expect(d.weeklyReviews?.["2026-11-23"]?.rating).toBe(4);
    expect(d.weeklyReviews?.["2026-11-23"]?.note).toBe("Strong deep work week");

    const roundTrip = parseAndNormalizeData(d, todayISO);
    expect(roundTrip?.weeklyReviews?.["2026-11-23"]?.rating).toBe(4);
    expect(roundTrip?.weeklyReviews?.["2026-11-23"]?.note).toBe("Strong deep work week");
  });
});

import {
  formatHoursMinutes,
  safePercent,
  averageDivisor,
  recentWeeks,
  secondsByQuest,
} from "@/lib/analytics";
import {
  answerRankingComparison,
  createRankingSession,
  deferTaskInSession,
  undoRankingStep,
} from "@/lib/priority-ranker";
describe("Analytics rules", () => {
  it("formats durations", () => {
    expect(formatHoursMinutes(0)).toBe("0m");
    expect(formatHoursMinutes(45 * 60)).toBe("45m");
    expect(formatHoursMinutes(52 * 3600 + 37 * 60)).toBe("52h 37m");
    expect(formatHoursMinutes(NaN)).toBe("0m");
  });
  it("never returns NaN percent", () => {
    expect(safePercent(0, 0)).toBe(0);
    expect(safePercent(5, 0)).toBe(0);
  });
  it("divides current week by elapsed days, past weeks by 7", () => {
    expect(averageDivisor("2026-11-16", "2026-11-18")).toBe(3);
    expect(averageDivisor("2026-11-09", "2026-11-18")).toBe(7);
  });
  const t = (id: string, s: number, done: boolean, d: string, q = "launch") => ({
    id,
    title: id,
    questId: q,
    elapsedSeconds: s,
    done,
    scheduledDate: d,
  });
  it("counts all committed focus time across paused and completed tasks by work date", () => {
    const r = secondsByQuest(
      [
        t("a", 600, true, "2026-11-18"),
        t("b", 900, false, "2026-11-18"),
        t("c", 300, true, "2026-11-18", "gone"),
        {
          id: "multi",
          title: "multi",
          questId: "launch",
          elapsedSeconds: 4500,
          timeByDate: { "2026-11-18": 2700, "2026-11-19": 1800 },
          done: false,
          scheduledDate: "2026-11-19",
        },
      ],
      ["2026-11-18"],
      [{ id: "launch", name: "L", color: "rose", archived: false }],
    );
    expect(r.byQuest.get("launch")).toBe(4200); // 600 + 900 + 2700 (excludes 1800 from Nov 19)
    expect(r.other).toBe(300);
  });
  it("averages the 4 weeks ending on each week", () => {
    const w = recentWeeks([t("a", 4 * 3600, true, "2026-11-18")], "2026-11-16");
    expect(w).toHaveLength(8);
    expect(w[7]!.seconds).toBe(4 * 3600);
    expect(w[7]!.rollingAverage).toBe(3600);
  });
});

describe("Pairwise daily ranking engine", () => {
  it("crowns #1 in exact N-1 clicks in pick-first mode, supports undo, and defers cleanly", () => {
    let session = createRankingSession("pick-first", ["a", "b", "c", "d"]);
    expect(session.done).toBe(false);
    expect(session.estimatedRemaining).toBe(3);
    expect(session.currentPair).toEqual(["a", "b"]);

    // b beats a, then c beats b, then undo -> back to b vs c
    session = answerRankingComparison(session, "right"); // king = b
    expect(session.currentPair).toEqual(["b", "c"]);
    session = answerRankingComparison(session, "right"); // king = c
    expect(session.currentPair).toEqual(["c", "d"]);
    session = undoRankingStep(session);
    expect(session.currentPair).toEqual(["b", "c"]);

    // Defer c to tomorrow, then d beats b -> d is #1, b is runner-up #2
    session = deferTaskInSession(session, "right");
    expect(session.deferredIds).toEqual(["c"]);
    expect(session.currentPair).toEqual(["b", "d"]);
    session = answerRankingComparison(session, "right");

    expect(session.done).toBe(true);
    expect(session.orderedIds).toEqual(["d", "b", "a"]);
    expect(session.rankedIds).toEqual(["d"]);
    expect(session.deferredIds).toEqual(["c"]);
  });

  it("orders all tasks deterministically via binary insertion and places newly added tasks incrementally", () => {
    // True hidden preference: e > d > c > b > a
    const pref = new Map([
      ["e", 5],
      ["d", 4],
      ["c", 3],
      ["b", 2],
      ["a", 1],
    ]);

    let full = createRankingSession("order-all", ["a", "b", "c", "d", "e"]);
    while (!full.done && full.currentPair) {
      const [left, right] = full.currentPair;
      full = answerRankingComparison(full, pref.get(left)! > pref.get(right)! ? "left" : "right");
    }
    expect(full.orderedIds).toEqual(["e", "d", "c", "b", "a"]);
    expect(full.rankedIds).toEqual(["e", "d", "c", "b", "a"]);
    expect(full.comparisonsDone).toBeLessThanOrEqual(8);

    // Place 1 new task 'm' (weight 3.5 -> should land right between d and c) in <= 3 clicks
    pref.set("m", 3.5);
    let inc = createRankingSession(
      "place-new",
      ["e", "d", "c", "b", "a", "m"],
      ["e", "d", "c", "b", "a"],
    );
    while (!inc.done && inc.currentPair) {
      const [left, right] = inc.currentPair;
      inc = answerRankingComparison(inc, pref.get(left)! > pref.get(right)! ? "left" : "right");
    }
    expect(inc.orderedIds).toEqual(["e", "d", "m", "c", "b", "a"]);
    expect(inc.comparisonsDone).toBeLessThanOrEqual(3);
  });

  it("applies Today ranking, selects #1 when paused, protects running timers, and respects ranked #1 on rollover", () => {
    const todayISO = "2026-11-30";
    const yesterdayISO = "2026-11-29";
    const now = new Date(2026, 10, 30, 10, 0, 0).getTime();

    let d = seedData(todayISO);
    // Apply ranking putting 'run' at #1, 'essay' at #2, and deferring 'impression' to tomorrow
    d = actions.applyTodayRanking(
      d,
      ["run", "essay", "design"],
      ["run", "essay", "design"],
      ["impression"],
      todayISO,
      now,
    );

    const todayPending = d.tasks.filter((t) => !t.done && t.scheduledDate === todayISO);
    expect(todayPending.map((t) => t.id)).toEqual(["run", "essay", "design"]);
    expect(todayPending.every((t) => t.rankedOn === todayISO)).toBe(true);
    expect(d.tasks.find((t) => t.id === "impression")?.scheduledDate).toBe("2026-12-01");
    // Paused timer auto-selects #1
    expect(d.activeTimer.taskId).toBe("run");

    // If a task is actively running, re-ranking updates order without interrupting the running timer
    d = actions.startTimer(d, "essay", now);
    d = actions.applyTodayRanking(
      d,
      ["design", "run", "essay"],
      ["design"],
      [],
      todayISO,
      now + 1000,
    );
    expect(d.tasks.filter((t) => !t.done && t.scheduledDate === todayISO)[0]?.id).toBe("design");
    expect(d.activeTimer.taskId).toBe("essay");
    expect(d.activeTimer.startedAtTimestamp).not.toBeNull();

    // Overdue rollover does not displace an already-ranked Today #1 task
    const withOverdue = {
      ...d,
      tasks: [
        ...d.tasks,
        {
          id: "late-task",
          title: "Yesterday leftover",
          questId: "write",
          elapsedSeconds: 0,
          done: false,
          scheduledDate: yesterdayISO,
        },
      ],
    };
    const rolled = rolloverTasks(withOverdue, todayISO);
    const rolledPending = rolled.tasks.filter((t) => !t.done && t.scheduledDate === todayISO);
    expect(rolledPending[0]?.id).toBe("design");
    expect(rolledPending.some((t) => t.id === "late-task")).toBe(true);
  });

  it("parses inline #tag quest shortcuts case-insensitively and strips matched tags", () => {
    const quests = [
      { id: "alpha", name: "Design Craft", color: "teal" as const, archived: false },
      { id: "beta", name: "Deep Writing", color: "rose" as const, archived: false },
      { id: "gamma", name: "Open Research", color: "violet" as const, archived: false },
      { id: "old", name: "Legacy Hobby", color: "glacier" as const, archived: true },
    ];

    expect(parseInlineQuestTag("Read paper #des", quests)).toEqual({
      quest: quests[0],
      cleanTitle: "Read paper",
    });
    expect(parseInlineQuestTag("#WRITING Draft intro section", quests)).toEqual({
      quest: quests[1],
      cleanTitle: "Draft intro section",
    });
    expect(parseInlineQuestTag("Prep #research notes today", quests)).toEqual({
      quest: quests[2],
      cleanTitle: "Prep notes today",
    });
    expect(parseInlineQuestTag("Quick note #2", quests)).toEqual({
      quest: quests[1],
      cleanTitle: "Quick note",
    });

    // Ignores archived quests and preserves unmatched tags / C# syntax
    expect(parseInlineQuestTag("Practice #legacy", quests)).toEqual({
      quest: null,
      cleanTitle: "Practice #legacy",
    });
    expect(parseInlineQuestTag("Fix issue #42 in C# parser", quests)).toEqual({
      quest: null,
      cleanTitle: "Fix issue #42 in C# parser",
    });
  });

  it("enforces the 5-task per-day open cap across add, move, shift, update, and reopen while keeping Backlog unlimited and rollover non-destructive", () => {
    const todayISO = "2026-11-18";
    const tomorrowISO = "2026-11-19";
    const yesterdayISO = "2026-11-17";
    const now = new Date(2026, 10, 18, 10, 0, 0).getTime();

    // seedData starts with 4 open tasks on todayISO
    let d = seedData(todayISO);
    expect(openTasksCountForDate(d.tasks, todayISO)).toBe(4);
    expect(MAX_OPEN_TASKS_PER_DAY).toBe(5);

    // 5th open task succeeds
    d = actions.addTask(
      d,
      { id: "fifth", title: "Fifth task", questId: "launch", scheduledDate: todayISO },
      "bottom",
      todayISO,
    );
    expect(openTasksCountForDate(d.tasks, todayISO)).toBe(5);

    // 6th open task on todayISO is blocked
    const afterSixth = actions.addTask(
      d,
      { id: "sixth", title: "Sixth task", questId: "launch", scheduledDate: todayISO },
      "bottom",
      todayISO,
    );
    expect(afterSixth.tasks.some((t) => t.id === "sixth")).toBe(false);
    expect(openTasksCountForDate(afterSixth.tasks, todayISO)).toBe(5);

    // Backlog remains unlimited (can add 6+ tasks to Backlog even while Today is full)
    for (let i = 1; i <= 6; i += 1) {
      d = actions.addTask(
        d,
        { id: `bl-${i}`, title: `Backlog ${i}`, questId: "launch", scheduledDate: null },
        "bottom",
        todayISO,
      );
    }
    expect(d.tasks.filter((t) => t.scheduledDate === null && !t.done)).toHaveLength(6);

    // Moving a Backlog task or tomorrow task onto full todayISO is blocked
    const afterMove = actions.moveTaskToDate(d, "bl-1", todayISO, todayISO, false);
    expect(afterMove.tasks.find((t) => t.id === "bl-1")?.scheduledDate).toBeNull();
    const afterTargetMove = actions.moveTaskToTarget(
      d,
      "bl-1",
      "design",
      "before",
      todayISO,
      false,
    );
    expect(afterTargetMove.tasks.find((t) => t.id === "bl-1")?.scheduledDate).toBeNull();
    const afterUpdate = actions.updateTask(d, "bl-1", { scheduledDate: todayISO }, now);
    expect(afterUpdate.tasks.find((t) => t.id === "bl-1")?.scheduledDate).toBeNull();

    // Intra-day reordering within a full 5/5 day still works
    const reordered = actions.moveTaskToTarget(d, "fifth", "design", "before", todayISO, true);
    expect(reordered.tasks.filter((t) => !t.done && t.scheduledDate === todayISO)[0]?.id).toBe(
      "fifth",
    );

    // Reopening a completed task on a full 5/5 day is blocked
    const afterReopenBlocked = actions.complete(d, "chapter", now);
    expect(afterReopenBlocked.tasks.find((t) => t.id === "chapter")?.done).toBe(true);

    // Completing 1 open task frees a slot (4/5), allowing a new task or reopen
    d = actions.complete(d, "fifth", now);
    expect(openTasksCountForDate(d.tasks, todayISO)).toBe(4);
    d = actions.addTask(
      d,
      { id: "replacement", title: "Replacement task", questId: "launch", scheduledDate: todayISO },
      "bottom",
      todayISO,
    );
    expect(d.tasks.some((t) => t.id === "replacement")).toBe(true);
    expect(openTasksCountForDate(d.tasks, todayISO)).toBe(5);

    // Tomorrow still has room independently of Today being full
    d = actions.addTask(
      d,
      { id: "tmrw-extra", title: "Tomorrow extra", questId: "launch", scheduledDate: tomorrowISO },
      "bottom",
      todayISO,
    );
    expect(d.tasks.some((t) => t.id === "tmrw-extra")).toBe(true);

    // Rollover is non-destructive even if it pushes Today over 5
    const withOverdue = {
      ...d,
      tasks: [
        ...d.tasks,
        {
          id: "overdue-yesterday",
          title: "Overdue task",
          questId: "write",
          elapsedSeconds: 0,
          done: false,
          scheduledDate: yesterdayISO,
        },
      ],
    };
    const rolled = rolloverTasks(withOverdue, todayISO);
    expect(openTasksCountForDate(rolled.tasks, todayISO)).toBe(6);
    expect(rolled.tasks.some((t) => t.id === "overdue-yesterday")).toBe(true);
  });

  it("tracks fixed/recurring routines outside the 5-task cap while counting completions and rough time identically", () => {
    const wedISO = "2026-11-18"; // Wednesday
    const thuISO = "2026-11-19"; // Thursday
    const satISO = "2026-11-21"; // Saturday
    const week = getWeekDaysISO(wedISO, 0);

    let d = seedData(wedISO);
    // Fill Today to 5/5 one-time tasks
    d = actions.addTask(
      d,
      { id: "slot-5", title: "Slot 5", questId: "launch", scheduledDate: wedISO },
      "bottom",
      wedISO,
    );
    expect(openTasksCountForDate(d.tasks, wedISO)).toBe(5);

    // Adding recurring routines succeeds even while Today is 5/5 and never affects the cap
    d = actions.addRoutine(d, {
      id: "r-anki",
      title: "Daily Anki review",
      questId: "north-3",
      schedule: { type: "weekdays" },
      estimatedMinutes: 30,
    });
    d = actions.addRoutine(d, {
      id: "r-stretch",
      title: "Mobility routine",
      questId: "north-2",
      schedule: { type: "days", days: [1, 3, 5] },
      estimatedMinutes: 15,
    });
    expect(openTasksCountForDate(d.tasks, wedISO)).toBe(5);
    expect(d.routines).toHaveLength(2);

    const anki = d.routines![0]!;
    const stretch = d.routines![1]!;
    expect(formatRoutineSchedule(anki.schedule)).toBe("Weekdays");
    expect(formatRoutineSchedule(stretch.schedule)).toBe("Mon · Wed · Fri");
    expect(isRoutineScheduledOnDate(anki, wedISO)).toBe(true);
    expect(isRoutineScheduledOnDate(anki, satISO)).toBe(false);
    expect(isRoutineScheduledOnDate(stretch, wedISO)).toBe(true);
    expect(isRoutineScheduledOnDate(stretch, thuISO)).toBe(false);

    // 1-click checkoff on Wed logs rough 30m (1800s) and counts toward Focus Hours + Review + Quest effort
    d = actions.toggleRoutineDone(d, "r-anki", wedISO);
    expect(hoursFor(d.tasks, [wedISO], d.activeTimer, 0, d.routines)).toBeCloseTo(0.5);
    expect(secondsByQuest(d.tasks, [wedISO], d.quests, d.routines).byQuest.get("north-3")).toBe(
      1800,
    );

    // Log adjusted rough time (45m) on Thu without altering Wed's 30m
    d = actions.setRoutineDayMinutes(d, "r-anki", thuISO, 45);
    expect(hoursFor(d.tasks, [wedISO], d.activeTimer, 0, d.routines)).toBeCloseTo(0.5);
    expect(hoursFor(d.tasks, [thuISO], d.activeTimer, 0, d.routines)).toBeCloseTo(0.75);
    expect(hoursFor(d.tasks, week, d.activeTimer, 0, d.routines)).toBeCloseTo(1.25);

    // Weekly progress shows 2/5 completed this week
    expect(routineWeeklyProgress(d.routines![0]!, week)).toEqual({ done: 2, scheduled: 5 });

    // Weekly review includes routine rough time and completion count with isRoutine flag
    const review = computeWeeklyReview(d.tasks, d.quests, week[0]!, 20, thuISO, 4, d.routines);
    expect(review.totalSeconds).toBe(4500);
    const thuSummary = review.days.find((day) => day.dateISO === thuISO)!;
    expect(
      thuSummary.taskEntries.some(
        (e) => e.isRoutine && e.title === "Daily Anki review" && e.secondsOnDay === 2700,
      ),
    ).toBe(true);

    // Unchecking Thu reverts only Thu while preserving Wed
    d = actions.toggleRoutineDone(d, "r-anki", thuISO);
    expect(hoursFor(d.tasks, [thuISO], d.activeTimer, 0, d.routines)).toBe(0);
    expect(hoursFor(d.tasks, [wedISO], d.activeTimer, 0, d.routines)).toBeCloseTo(0.5);

    // Round-trip normalization preserves routines cleanly
    const normalized = parseAndNormalizeData(d, thuISO);
    expect(normalized?.routines).toHaveLength(2);
    expect(normalized?.routines?.[0]?.logsByDate[wedISO]).toEqual({ done: true, seconds: 1800 });

    // Optional set time validation, persistence, clearing, and chronological sorting
    expect(isValidTimeHHMM("07:30")).toBe(true);
    expect(isValidTimeHHMM("23:59")).toBe(true);
    expect(isValidTimeHHMM("25:00")).toBe(false);
    expect(isValidTimeHHMM("")).toBe(false);

    d = actions.addRoutine(d, {
      id: "r-morning",
      title: "Morning pages",
      questId: "write",
      schedule: { type: "daily" },
      scheduledTime: "07:15",
      estimatedMinutes: 20,
    });
    d = actions.updateRoutine(d, "r-anki", { scheduledTime: "18:30" });
    const sorted = sortRoutinesByTime(d.routines!);
    expect(sorted.map((r) => r.id)).toEqual(["r-morning", "r-anki", "r-stretch"]);

    // Clearing scheduledTime removes the property cleanly
    d = actions.updateRoutine(d, "r-anki", { scheduledTime: "" });
    expect(d.routines!.find((r) => r.id === "r-anki")?.scheduledTime).toBeUndefined();
    const afterRoundTrip = parseAndNormalizeData(d, thuISO);
    expect(afterRoundTrip?.routines?.find((r) => r.id === "r-morning")?.scheduledTime).toBe(
      "07:15",
    );
    expect(afterRoundTrip?.routines?.find((r) => r.id === "r-anki")?.scheduledTime).toBeUndefined();
  });

  it("supports anchored interval schedules (every N days/weeks/months) and off-day early completions without shifting the anchor", () => {
    const mon = "2026-11-16";
    const tue = "2026-11-17";
    const wed = "2026-11-18";
    const thu = "2026-11-19";
    const fri = "2026-11-20";
    const sun = "2026-11-22";

    let d = seedData(mon);
    d = actions.addRoutine(d, {
      id: "r-e2d",
      title: "Strength training",
      questId: "run",
      schedule: { type: "interval", every: 2, unit: "days", startDate: mon },
      scheduledTime: "18:00",
      estimatedMinutes: 45,
    });
    d = actions.addRoutine(d, {
      id: "r-e3d",
      title: "Deep review",
      questId: "learn",
      schedule: { type: "interval", every: 3, unit: "days", startDate: mon },
      estimatedMinutes: 30,
    });
    d = actions.addRoutine(d, {
      id: "r-monthly",
      title: "Monthly finance check",
      questId: "launch",
      schedule: { type: "interval", every: 1, unit: "months", startDate: "2026-01-31" },
      estimatedMinutes: 60,
    });

    const e2d = d.routines!.find((r) => r.id === "r-e2d")!;
    const e3d = d.routines!.find((r) => r.id === "r-e3d")!;
    const monthly = d.routines!.find((r) => r.id === "r-monthly")!;

    // Every 2 days anchored on Mon: Mon, Wed, Fri, Sun (never Sun before anchor, never Tue/Thu)
    expect(formatRoutineSchedule(e2d.schedule)).toBe("Every 2 days");
    expect(isRoutineScheduledOnDate(e2d, "2026-11-15")).toBe(false);
    expect(isRoutineScheduledOnDate(e2d, mon)).toBe(true);
    expect(isRoutineScheduledOnDate(e2d, tue)).toBe(false);
    expect(isRoutineScheduledOnDate(e2d, wed)).toBe(true);
    expect(isRoutineScheduledOnDate(e2d, thu)).toBe(false);
    expect(isRoutineScheduledOnDate(e2d, fri)).toBe(true);
    expect(isRoutineScheduledOnDate(e2d, sun)).toBe(true);

    // Every 3 days anchored on Mon -> Mon, Thu, Sun
    expect(formatRoutineSchedule(e3d.schedule)).toBe("Every 3 days");
    expect(getNextScheduledDates(e3d.schedule, mon, 3)).toEqual([mon, thu, sun]);

    // Monthly anchored on Jan 31 clamps cleanly to Feb 28 and returns to Mar 31
    expect(formatRoutineSchedule(monthly.schedule)).toBe("Monthly");
    expect(isRoutineScheduledOnDate(monthly, "2026-02-28")).toBe(true);
    expect(isRoutineScheduledOnDate(monthly, "2026-03-31")).toBe(true);

    // Doing Strength training early on Tuesday (an off-day) credits Tuesday WITHOUT shifting the Mon/Wed/Fri anchor!
    d = actions.toggleRoutineDone(d, "r-e2d", tue);
    expect(hoursFor(d.tasks, [tue], d.activeTimer, 0, d.routines)).toBeCloseTo(0.75);
    expect(hoursFor(d.tasks, [wed], d.activeTimer, 0, d.routines)).toBe(0);

    const updatedE2d = d.routines!.find((r) => r.id === "r-e2d")!;
    expect(updatedE2d.schedule).toEqual({
      type: "interval",
      every: 2,
      unit: "days",
      startDate: mon,
    });
    expect(isRoutineScheduledOnDate(updatedE2d, wed)).toBe(true);
    expect(isRoutineScheduledOnDate(updatedE2d, fri)).toBe(true);

    // Round-trip persistence preserves interval schedule cleanly
    const restored = parseAndNormalizeData(d, wed);
    expect(restored?.routines?.find((r) => r.id === "r-e2d")?.schedule).toEqual({
      type: "interval",
      every: 2,
      unit: "days",
      startDate: mon,
    });
  });

  it("enforces the 3 North Star cap, supports #1/#2/#3 tags, checklists, scorecards, and First Move locking", () => {
    const today = "2026-12-15";
    const tomorrow = "2026-12-16";
    let d = seedData(today);

    // Default seed ships 3 placeholder North Stars
    expect(d.quests).toHaveLength(MAX_NORTH_STARS);
    expect(d.quests.map((q) => q.name)).toEqual(["North Star 1", "North Star 2", "North Star 3"]);

    // Adding a 4th active North Star is blocked until one is archived
    const blocked = actions.addQuest(d, { id: "extra", name: "Fourth", color: "rose" });
    expect(blocked.quests).toHaveLength(3);

    d = actions.updateQuest(d, "north-3", { archived: true });
    d = actions.addQuest(d, {
      id: "custom-3",
      name: "Custom Star",
      color: "rose",
      why: "Why it matters",
    });
    expect(d.quests.filter((q) => !q.archived)).toHaveLength(3);
    // Restoring archived while 3 active is blocked
    expect(
      actions.updateQuest(d, "north-3", { archived: false }).quests.filter((q) => !q.archived),
    ).toHaveLength(3);

    // #1 / #2 / #3 shortcuts pick active North Stars by slot
    const active = d.quests.filter((q) => !q.archived);
    expect(parseInlineQuestTag("Read paper #2", active)).toEqual({
      quest: active[1],
      cleanTitle: "Read paper",
    });

    // Mini checklist CRUD + progress
    d = actions.addChecklistItem(d, "impression", { id: "s1", title: "Step A" });
    d = actions.addChecklistItem(d, "impression", { id: "s2", title: "Step B" });
    d = actions.toggleChecklistItem(d, "impression", "s1");
    const imp = d.tasks.find((t) => t.id === "impression")!;
    expect(checklistProgress(imp)).toEqual({ done: 1, total: 2 });
    d = actions.removeChecklistItem(d, "impression", "s2");
    expect(checklistProgress(d.tasks.find((t) => t.id === "impression")!)).toEqual({
      done: 1,
      total: 1,
    });

    // Objective day scorecard + Day Won
    d.tasks = [
      {
        id: "a",
        title: "Task A",
        questId: "north-1",
        elapsedSeconds: 5400,
        timeByDate: { [today]: 5400 },
        done: true,
        completedOn: today,
        scheduledDate: today,
      },
      {
        id: "b",
        title: "Task B",
        questId: "north-2",
        elapsedSeconds: 5400,
        timeByDate: { [today]: 5400 },
        done: true,
        completedOn: today,
        scheduledDate: today,
      },
      {
        id: "tmrw-1",
        title: "Tomorrow main",
        questId: "north-1",
        elapsedSeconds: 0,
        done: false,
        scheduledDate: tomorrow,
      },
      {
        id: "tmrw-2",
        title: "Tomorrow hero",
        questId: "north-2",
        elapsedSeconds: 0,
        done: false,
        scheduledDate: tomorrow,
      },
    ];
    expect(isDayWon(d.tasks, today)).toBe(true);
    const card = computeDayScorecard(d.tasks, [], today, 3);
    expect(card.score).toBe(100);
    expect(card.completedCount).toBe(2);
    expect(card.plannedCount).toBe(2);

    // Daily closeout + Lock in tomorrow promotes #1 First Move next morning
    const at = new Date(2026, 11, 15, 20, 30, 0).getTime();
    d = actions.saveDailyReview(
      d,
      today,
      { rating: 9, plus: ["Deep morning block"], minus: ["Late lunch"], note: "Strong flow" },
      at,
    );
    d = actions.lockTomorrow(d, today, "tmrw-2", at);
    expect(d.dailyReviews?.[today]?.rating).toBe(9);
    expect(d.dailyReviews?.[today]?.firstMoveTaskId).toBe("tmrw-2");
    expect(d.dailyReviews?.[today]?.snapshot?.score).toBe(100);

    // Round-trip normalization preserves checklist, daily reviews, settings, and promotes First Move on tomorrow
    d.activeTimer = { taskId: "tmrw-1", startedAtTimestamp: null };
    const nextMorning = parseAndNormalizeData(d, tomorrow)!;
    expect(nextMorning.dailyReviews?.[today]?.plus).toEqual(["Deep morning block"]);
    expect(nextMorning.activeTimer.taskId).toBe("tmrw-2");
    expect(promoteFirstMove(nextMorning, tomorrow).activeTimer.taskId).toBe("tmrw-2");
  });
});
