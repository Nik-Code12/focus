import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuestProvider, useQuest } from "@/components/quest-state";
import { HomeView, WorkspaceHeader } from "@/components/quest-workspace";
import { initialQuests, type QuestData, type Task } from "@/lib/quest-model";
import { STORAGE_KEY } from "@/lib/store";

function task(id: string, title: string, scheduledDate: string | null): Task {
  return { id, title, questId: "north-1", elapsedSeconds: 0, done: false, scheduledDate };
}

describe("timer tick cost", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 14, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("only the time readouts redraw while the timer runs", async () => {
    const data: QuestData = {
      version: 5,
      quests: initialQuests.map((q) => ({ ...q })),
      tasks: [task("a", "Deep work block", "2026-12-15"), task("b", "Second task", "2026-12-15")],
      activeTimer: {
        taskId: "a",
        startedAtTimestamp: new Date(2026, 11, 15, 13, 59, 50).getTime(),
      },
      weeklyFloorGoal: 20,
      dailyFloorGoal: 3,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));

    let probeRenders = 0;
    // Stands in for any component that reads the app state but shows no running time.
    function Probe() {
      useQuest();
      probeRenders += 1;
      return null;
    }
    const rootRoute = createRootRoute({
      component: () => (
        <QuestProvider>
          <Probe />
          <WorkspaceHeader />
          <Outlet />
        </QuestProvider>
      ),
    });
    const routeTree = rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: "/", component: HomeView }),
    ]);
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    render(<RouterProvider router={router} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(document.querySelector(".stopwatch")?.textContent).toBe("00:10");

    const before = probeRenders;
    // One act() per tick: a single act() would batch all ticks into one render.
    for (let i = 0; i < 20; i += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
      });
    }
    // The stopwatch and the running task's time pill keep ticking...
    expect(document.querySelector(".stopwatch")?.textContent).toBe("00:15");
    expect(screen.getAllByText("00:15").length).toBeGreaterThanOrEqual(2);
    // ...but the rest of the app doesn't redraw on every tick (20 ticks in 5 seconds).
    expect(probeRenders - before).toBeLessThanOrEqual(1);
  });
});
