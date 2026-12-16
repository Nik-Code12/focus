import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { QuestProvider } from "@/components/quest-state";
import { ReviewView } from "@/components/ReviewView";
import {
  addDaysISO,
  computeDayScorecard,
  DEFAULT_SETTINGS,
  focusDayISO,
  initialQuests,
  isDayWon,
  type QuestData,
  type Task,
} from "@/lib/quest-model";
import { actions, captureTaskUndo, rolloverTasks, STORAGE_KEY } from "@/lib/store";

const DAY = "2026-12-15";
const NEXT = "2026-12-16";

function task(
  id: string,
  title: string,
  scheduledDate: string | null,
  extra: Partial<Task> = {},
): Task {
  return { id, title, questId: "north-1", elapsedSeconds: 0, done: false, scheduledDate, ...extra };
}

function baseData(tasks: Task[], extra: Partial<QuestData> = {}): QuestData {
  return {
    version: 5,
    quests: initialQuests.map((q) => ({ ...q })),
    tasks,
    activeTimer: { taskId: null, startedAtTimestamp: null },
    weeklyFloorGoal: 20,
    dailyFloorGoal: 3,
    ...extra,
  };
}

const card = (d: QuestData, date = DAY) => computeDayScorecard(d.tasks, [], date, 3);

describe("carrying unfinished tasks over in the closeout", () => {
  const day = () =>
    baseData([
      task("done", "Finished", DAY, { done: true, completedOn: DAY }),
      task("open", "Not finished", DAY),
    ]);

  it("keeps the task counted as planned when it is moved to tomorrow or the Backlog", () => {
    expect(card(day())).toMatchObject({ plannedCount: 2, completedCount: 1 });
    for (const target of [NEXT, null]) {
      const moved = actions.carryOverUnfinished(day(), "open", target, DAY);
      expect(moved.tasks.find((t) => t.id === "open")?.scheduledDate).toBe(target);
      expect(card(moved)).toMatchObject({ plannedCount: 2, completedCount: 1 });
      expect(isDayWon(moved.tasks, DAY)).toBe(false);
    }
  });

  it("does not count a deferred task against the day it moved to", () => {
    const moved = actions.carryOverUnfinished(day(), "open", NEXT, DAY);
    const nextDone = actions.complete(moved, "open", new Date(2026, 11, 16, 10).getTime());
    expect(card(nextDone, NEXT)).toMatchObject({ plannedCount: 1, completedCount: 1 });
    // Finishing it the next day doesn't retroactively win the day it was missed on
    expect(card(nextDone)).toMatchObject({ plannedCount: 2, completedCount: 1 });
    expect(isDayWon(nextDone.tasks, DAY)).toBe(false);
  });

  it("marks unfinished tasks as missed when the day rolls over", () => {
    const rolled = rolloverTasks(day(), NEXT);
    expect(rolled.tasks.find((t) => t.id === "open")).toMatchObject({
      scheduledDate: NEXT,
      missedOn: [DAY],
    });
    expect(card(rolled)).toMatchObject({ plannedCount: 2, completedCount: 1 });
  });

  it("counts every other way of moving an unfinished task off Today as missed too", () => {
    const at = new Date(2026, 11, 15, 10).getTime();
    const later = baseData([...day().tasks, task("later", "Later", NEXT)]);
    const moves: Array<[string, QuestData]> = [
      ["menu / Plan day drop", actions.moveTaskToDate(day(), "open", NEXT, DAY)],
      ["to the Backlog", actions.moveTaskToDate(day(), "open", null, DAY)],
      ["Plan drag onto a task", actions.moveTaskToTarget(later, "open", "later", "before", DAY)],
      ["week arrow", actions.shiftTaskWeek(day(), "open", 7, DAY)],
      ["edit popover day", actions.updateTask(day(), "open", { scheduledDate: NEXT }, at)],
      ["ranking duel defer", actions.applyTodayRanking(day(), [], [], ["open"], DAY, at)],
    ];
    for (const [how, moved] of moves) {
      const open = moved.tasks.find((t) => t.id === "open");
      expect(open?.scheduledDate, how).not.toBe(DAY);
      expect(open?.missedOn, how).toEqual([DAY]);
      expect(card(moved), how).toMatchObject({ plannedCount: 2, completedCount: 1 });
      expect(isDayWon(moved.tasks, DAY), how).toBe(false);
    }
  });

  it("does not mark tasks that are done, not on Today, or staying on Today", () => {
    const at = new Date(2026, 11, 15, 10).getTime();
    const d = baseData([
      ...day().tasks,
      task("later", "Later", NEXT),
      task("next-week", "Next week", addDaysISO(NEXT, 7)),
    ]);
    const missed = (x: QuestData) => x.tasks.filter((t) => t.missedOn).map((t) => t.id);
    expect(missed(actions.moveTaskToDate(d, "done", NEXT, DAY))).toEqual([]);
    expect(missed(actions.moveTaskToDate(d, "later", null, DAY))).toEqual([]);
    expect(missed(actions.shiftTaskWeek(d, "next-week", -7, DAY))).toEqual([]);
    expect(missed(actions.moveTaskToTarget(d, "later", "open", "after", DAY))).toEqual([]);
    expect(missed(actions.updateTask(d, "open", { title: "Renamed" }, at))).toEqual([]);
  });

  it("wins the day again once the moved task is undone or finished today", () => {
    const moved = actions.moveTaskToDate(day(), "open", NEXT, DAY);
    const undo = captureTaskUndo(day(), moved, "open");
    expect(undo).not.toBeNull();
    const restored = actions.undoTaskChange(moved, undo!);
    expect(restored.tasks.find((t) => t.id === "open")?.missedOn).toBeUndefined();
    const doneToday = actions.complete(restored, "open", new Date(2026, 11, 15, 11).getTime());
    expect(isDayWon(doneToday.tasks, DAY)).toBe(true);
    // Finished today even though it was moved away first: the mark no longer counts
    const doneAfterMove = actions.complete(moved, "open", new Date(2026, 11, 15, 11).getTime());
    expect(isDayWon(doneAfterMove.tasks, DAY)).toBe(true);
  });

  it("ignores tasks that are done or not on today", () => {
    const d = baseData([task("later", "Later", NEXT)]);
    expect(actions.carryOverUnfinished(d, "later", null, DAY)).toBe(d);
  });
});

describe("closeout view", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  function renderCloseout() {
    const rootRoute = createRootRoute({
      component: () => (
        <QuestProvider>
          <Outlet />
        </QuestProvider>
      ),
    });
    const routeTree = rootRoute.addChildren([
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/closeout",
        component: () => <ReviewView initialTab="today" />,
      }),
    ]);
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/closeout"] }),
    });
    return render(<RouterProvider router={router} />);
  }

  const stored = () => JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as QuestData;

  it("lets you pick a different First Move after unlocking", async () => {
    const today = focusDayISO(Date.now(), DEFAULT_SETTINGS.dayStartHour);
    const tomorrow = addDaysISO(today, 1);
    const lockedAt = new Date().toISOString();
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(
        baseData(
          [
            task("a", "Draft the outline", tomorrow, { rankedOn: tomorrow }),
            task("b", "Call the workshop", tomorrow),
          ],
          {
            dailyReviews: {
              [today]: {
                plus: [],
                minus: [],
                firstMoveTaskId: "a",
                firstMoveTitle: "Draft the outline",
                lockedAt,
                updatedAt: lockedAt,
              },
            },
          },
        ),
      ),
    );
    renderCloseout();

    fireEvent.click(await screen.findByRole("button", { name: /edit lock/i }));
    const starB = await screen.findByRole("button", {
      name: "Set Call the workshop as #1 First Move",
    });
    fireEvent.click(starB);
    await waitFor(() => expect(starB).toHaveAttribute("aria-pressed", "true"));
    expect(
      screen.getByRole("button", { name: "Set Draft the outline as #1 First Move" }),
    ).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(screen.getByRole("button", { name: /lock in tomorrow/i }));
    await waitFor(() => expect(stored().dailyReviews?.[today]?.firstMoveTaskId).toBe("b"));
  });

  it("keeps the planned count when an unfinished task is sent to the Backlog", async () => {
    const today = focusDayISO(Date.now(), DEFAULT_SETTINGS.dayStartHour);
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(
        baseData([
          task("done", "Finished report", today, { done: true, completedOn: today }),
          task("open", "Unfinished report", today),
        ]),
      ),
    );
    renderCloseout();

    const row = (await screen.findByText("Unfinished report")).closest("li")!;
    fireEvent.click(within(row as HTMLElement).getByRole("button", { name: "Backlog" }));
    await waitFor(() =>
      expect(stored().tasks.find((t) => t.id === "open")).toMatchObject({
        scheduledDate: null,
        missedOn: [today],
      }),
    );
    expect(screen.getByText(/\/ 2 planned/)).toBeInTheDocument();
  });
});
