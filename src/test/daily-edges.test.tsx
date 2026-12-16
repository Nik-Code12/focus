import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QuestProvider } from "@/components/quest-state";
import { HomeView } from "@/components/quest-workspace";
import {
  DEFAULT_DAY_START_HOUR,
  focusDayISO,
  initialQuests,
  type QuestData,
  type Task,
} from "@/lib/quest-model";
import { playDayWonChord } from "@/lib/rewards";
import { actions, parseAndNormalizeData, STORAGE_KEY } from "@/lib/store";

vi.mock("@/lib/rewards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rewards")>()),
  playDayWonChord: vi.fn(),
}));

const DAY = "2026-12-15";
const NOON = new Date(2026, 11, 15, 12, 0, 0).getTime();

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

describe("locking tomorrow while a timer runs", () => {
  it("counts the running session in the locked snapshot and keeps the timer running", () => {
    const running = baseData([task("a", "Deep work", DAY)], {
      activeTimer: { taskId: "a", startedAtTimestamp: NOON - 30 * 60 * 1000 },
    });
    const locked = actions.lockTomorrow(running, DAY, null, NOON);
    const entry = locked.dailyReviews?.[DAY];
    expect(entry?.lockedAt).toBeDefined();
    expect(entry?.snapshot?.focusSeconds).toBe(30 * 60);
    expect(locked.activeTimer).toEqual(running.activeTimer);
  });
});

describe("Day won is celebrated once per day", () => {
  const twoTasks = () =>
    baseData([
      task("a", "First thing", DAY, { done: true, completedOn: DAY }),
      task("b", "Second thing", DAY),
    ]);

  it("records the day when the last planned task is finished", () => {
    const won = actions.complete(twoTasks(), "b", NOON);
    expect(won.dayWonOn).toBe(DAY);
  });

  it("does not record it again after a task is added and finished", () => {
    const won = actions.complete(twoTasks(), "b", NOON);
    const added = actions.addTask(
      won,
      { id: "c", title: "One more", questId: "north-1", scheduledDate: DAY },
      "bottom",
      DAY,
    );
    const again = actions.complete(added, "c", NOON + 60_000);
    expect(again.dayWonOn).toBe(DAY);
    // The provider celebrates only when the recorded day changes.
    expect(again.dayWonOn).toBe(added.dayWonOn);
  });

  it("keeps the recorded day across a reload and drops an invalid value", () => {
    const won = actions.complete(twoTasks(), "b", NOON);
    expect(parseAndNormalizeData(JSON.parse(JSON.stringify(won)), DAY)?.dayWonOn).toBe(DAY);
    expect(parseAndNormalizeData({ ...won, dayWonOn: "yesterday" }, DAY)?.dayWonOn).toBeUndefined();
  });
});

describe("with no North Stars", () => {
  it("gives tasks and routines added before the first North Star to that North Star", () => {
    const empty = baseData([task("x", "Captured idea", null, { questId: "" })], {
      quests: [],
      routines: [
        {
          id: "r",
          title: "Stretch",
          questId: "",
          schedule: { type: "daily" },
          estimatedMinutes: 10,
          archived: false,
          logsByDate: {},
        },
      ],
    });
    const withStar = actions.addQuest(empty, { id: "star", name: "Craft", color: "glacier" });
    expect(withStar.tasks.find((t) => t.id === "x")?.questId).toBe("star");
    expect(withStar.routines?.[0]?.questId).toBe("star");
  });

  it("leaves tasks of other North Stars alone when a later North Star is added", () => {
    const data = baseData([task("x", "Orphan", null, { questId: "gone" })], {
      quests: [{ id: "north-1", name: "One", color: "glacier", archived: false }],
    });
    const next = actions.addQuest(data, { id: "star", name: "Two", color: "green" });
    expect(next.tasks.find((t) => t.id === "x")?.questId).toBe("gone");
  });
});

describe("Today", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.mocked(playDayWonChord).mockClear();
  });

  function renderToday(data: QuestData) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    const rootRoute = createRootRoute({
      component: () => (
        <QuestProvider>
          <Outlet />
        </QuestProvider>
      ),
    });
    const routeTree = rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: "/", component: HomeView }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/quests",
        component: () => <p>North Stars page</p>,
      }),
    ]);
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    render(<RouterProvider router={router} />);
    return router;
  }

  it("plays the Day-won chord once, not again after reopening and finishing a task", async () => {
    const today = focusDayISO(Date.now(), DEFAULT_DAY_START_HOUR);
    renderToday(baseData([task("a", "First thing", today), task("b", "Second thing", today)]));

    // The Focus Pod and the task card both offer Complete; either one does.
    const click = async (name: string) =>
      fireEvent.click((await screen.findAllByRole("button", { name }))[0]!);

    await click("Complete First thing");
    await click("Complete Second thing");
    await waitFor(() => expect(playDayWonChord).toHaveBeenCalledTimes(1));

    await click("Reopen Second thing");
    await click("Complete Second thing");
    await screen.findByRole("button", { name: "Reopen Second thing" });
    expect(playDayWonChord).toHaveBeenCalledTimes(1);
  });

  it("asks for a first North Star when there are none", async () => {
    const router = renderToday(baseData([], { quests: [] }));
    expect(await screen.findByText("Set your first North Star.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Set North Stars" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/quests"));
  });
});
