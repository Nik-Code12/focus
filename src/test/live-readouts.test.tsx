import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuestProvider, useQuest } from "@/components/quest-state";
import { TaskChecklist } from "@/components/TaskChecklist";
import { HomeView, PlanView, WorkspaceHeader } from "@/components/quest-workspace";
import {
  computeDayScorecard,
  initialQuests,
  tasksWithLiveTimer,
  type QuestData,
  type Task,
} from "@/lib/quest-model";
import { STORAGE_KEY } from "@/lib/store";

const at = (h: number, min = 0, d = 15) => new Date(2026, 11, d, h, min).getTime();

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
    dailyFloorGoal: 2,
    ...extra,
  };
}

describe("tasksWithLiveTimer", () => {
  it("adds the running session to the active task, split at the day start", () => {
    const tasks = [
      task("a", "Running", "2026-12-15", {
        elapsedSeconds: 600,
        timeByDate: { "2026-12-15": 600 },
      }),
    ];
    const live = tasksWithLiveTimer(
      tasks,
      { taskId: "a", startedAtTimestamp: at(3) },
      at(5, 0, 16),
      4,
    );
    // 03:00 on the 15th is still the 14th's Focus day (day starts at 4:00)
    expect(live[0]!.timeByDate).toEqual({
      "2026-12-14": 3600,
      "2026-12-15": 600 + 24 * 3600,
      "2026-12-16": 3600,
    });
    expect(computeDayScorecard(live, [], "2026-12-15", 2).focusSeconds).toBe(600 + 24 * 3600);
  });

  it("returns the same list when no timer runs", () => {
    const tasks = [task("a", "Paused", "2026-12-15")];
    expect(tasksWithLiveTimer(tasks, { taskId: "a", startedAtTimestamp: null }, at(12))).toBe(
      tasks,
    );
  });
});

describe("live readouts in the app", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 15, 14, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function renderApp(path = "/") {
    const rootRoute = createRootRoute({
      component: () => (
        <QuestProvider>
          <WorkspaceHeader />
          <Outlet />
        </QuestProvider>
      ),
    });
    const routeTree = rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: "/", component: HomeView }),
      createRoute({ getParentRoute: () => rootRoute, path: "/plan", component: PlanView }),
    ]);
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: [path] }),
    });
    return { ...render(<RouterProvider router={router} />), router };
  }

  it("fills the Day Ring while the timer runs, before it is paused", async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(
        baseData([task("a", "Deep work block", "2026-12-15")], {
          activeTimer: { taskId: "a", startedAtTimestamp: at(13) },
        }),
      ),
    );
    renderApp();
    // One planned task, not done (0/50) + 1h of a 2h floor (25/50) = 25
    await waitFor(() => expect(document.querySelector(".day-ring-value")?.textContent).toBe("25"));
  });

  it("keeps the sprint target when you leave the page and come back", async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(
        baseData([task("a", "Deep work block", "2026-12-15")], {
          activeTimer: { taskId: "a", startedAtTimestamp: null },
        }),
      ),
    );
    const { router } = renderApp();
    fireEvent.click(await screen.findByRole("button", { name: "25m" }));
    expect(screen.getByRole("button", { name: "25m" })).toHaveAttribute("aria-pressed", "true");

    await act(() => router.navigate({ to: "/plan" }));
    await act(() => router.navigate({ to: "/" }));
    expect(await screen.findByRole("button", { name: "25m" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText(/left in 25m sprint/)).toBeInTheDocument();
  });
});

describe("checklist Backspace", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  function LiveChecklist() {
    const { tasks } = useQuest();
    const t = tasks.find((x) => x.id === "c");
    return t ? <TaskChecklist task={t} mode="card" /> : null;
  }

  it("removes only one step per press, not while Backspace is held down", async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(
        baseData([
          task("c", "Pack for the trip", null, {
            checklist: [
              { id: "s1", title: "Passport", done: false },
              { id: "s2", title: "Charger", done: false },
              { id: "s3", title: "Tickets", done: false },
            ],
          }),
        ]),
      ),
    );
    render(
      <QuestProvider>
        <LiveChecklist />
      </QuestProvider>,
    );
    const input = await screen.findByRole("textbox", { name: "Add sub-step to Pack for the trip" });
    const stored = () =>
      (JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as QuestData).tasks[0]!.checklist ??
      [];

    // Held key: the repeated events after the first one must not delete anything
    fireEvent.keyDown(input, { key: "Backspace", repeat: true });
    fireEvent.keyDown(input, { key: "Backspace", repeat: true });
    expect(screen.getByText("Tickets")).toBeInTheDocument();

    fireEvent.keyDown(input, { key: "Backspace" });
    await waitFor(() => expect(screen.queryByText("Tickets")).not.toBeInTheDocument());
    expect(screen.getByText("Charger")).toBeInTheDocument();
    await waitFor(() => expect(stored().map((i) => i.id)).toEqual(["s1", "s2"]));
  });
});
