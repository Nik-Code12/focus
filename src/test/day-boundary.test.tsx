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
import { QuestProvider } from "@/components/quest-state";
import { HomeView, WorkspaceHeader } from "@/components/quest-workspace";
import {
  focusDayISO,
  initialQuests,
  splitIntervalByLocalDate,
  type QuestData,
  type Task,
} from "@/lib/quest-model";
import { actions, beginDay, parseAndNormalizeData, STORAGE_KEY } from "@/lib/store";

const at = (y: number, m: number, d: number, h: number, min = 0) =>
  new Date(y, m - 1, d, h, min).getTime();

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

describe("focusDayISO", () => {
  it("counts the hours before the day start toward the previous day", () => {
    expect(focusDayISO(at(2026, 12, 16, 1, 30), 4)).toBe("2026-12-15");
    expect(focusDayISO(at(2026, 12, 16, 3, 59), 4)).toBe("2026-12-15");
    expect(focusDayISO(at(2026, 12, 16, 4, 0), 4)).toBe("2026-12-16");
    expect(focusDayISO(at(2026, 12, 16, 1, 30), 0)).toBe("2026-12-16");
    // Across a month and year boundary
    expect(focusDayISO(at(2027, 1, 1, 2), 4)).toBe("2026-12-31");
  });
});

describe("splitIntervalByLocalDate with a day start", () => {
  it("splits a late-night session at the day start, not at midnight", () => {
    expect(splitIntervalByLocalDate(at(2026, 12, 15, 23), at(2026, 12, 16, 5), 4)).toEqual({
      "2026-12-15": 5 * 3600,
      "2026-12-16": 3600,
    });
    expect(splitIntervalByLocalDate(at(2026, 12, 15, 23), at(2026, 12, 16, 5), 0)).toEqual({
      "2026-12-15": 3600,
      "2026-12-16": 5 * 3600,
    });
  });
});

describe("date-stamping actions respect the day start", () => {
  it("credits a 01:00 completion and timer session to the previous day", () => {
    const d0 = baseData([task("a", "Late task", "2026-12-15")], {
      activeTimer: { taskId: "a", startedAtTimestamp: at(2026, 12, 16, 0, 30) },
      settings: { sound: true, dayStartHour: 4 },
    });
    const done = actions.complete(d0, "a", at(2026, 12, 16, 1));
    const a = done.tasks.find((t) => t.id === "a")!;
    expect(a.completedOn).toBe("2026-12-15");
    expect(a.timeByDate).toEqual({ "2026-12-15": 1800 });
  });

  it("keeps midnight behaviour when the day start is set to midnight", () => {
    const d0 = baseData([task("a", "Late task", "2026-12-15")], {
      settings: { sound: true, dayStartHour: 0 },
    });
    const done = actions.complete(d0, "a", at(2026, 12, 16, 1));
    expect(done.tasks[0]!.completedOn).toBe("2026-12-16");
  });

  it("defaults stored settings without a day start to 4:00", () => {
    const parsed = parseAndNormalizeData(
      { ...baseData([]), settings: { sound: false } },
      "2026-12-15",
    )!;
    expect(parsed.settings).toEqual({ sound: false, dayStartHour: 4 });
  });
});

describe("beginDay", () => {
  const reviewDay = "2026-12-15";
  const nextDay = "2026-12-16";

  it("loads the locked First Move even when another paused task is in the pod", () => {
    const d = baseData(
      [
        task("x", "Paused yesterday", reviewDay),
        task("fm", "First move", nextDay, { rankedOn: nextDay }),
      ],
      {
        activeTimer: { taskId: "x", startedAtTimestamp: null },
        dailyReviews: {
          [reviewDay]: { plus: [], minus: [], firstMoveTaskId: "fm", updatedAt: "" },
        },
      },
    );
    expect(beginDay(d, nextDay).activeTimer).toEqual({ taskId: "fm", startedAtTimestamp: null });
  });

  it("loads today's top task when the pod would otherwise be empty", () => {
    const d = baseData([task("t1", "Planned for today", nextDay), task("t2", "Second", nextDay)]);
    expect(beginDay(d, nextDay).activeTimer.taskId).toBe("t1");
  });

  it("never replaces a running timer", () => {
    const d = baseData([task("x", "Running", reviewDay), task("fm", "First move", nextDay)], {
      activeTimer: { taskId: "x", startedAtTimestamp: at(2026, 12, 16, 3) },
      dailyReviews: { [reviewDay]: { plus: [], minus: [], firstMoveTaskId: "fm", updatedAt: "" } },
    });
    expect(beginDay(d, nextDay).activeTimer.taskId).toBe("x");
  });
});

describe("running app crossing into a new day", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function renderHome() {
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
    ]);
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    return render(<RouterProvider router={router} />);
  }

  const podTitle = () => document.querySelector(".focus-pod h2")?.textContent;

  it("loads the locked First Move at the day start without a restart", async () => {
    vi.setSystemTime(new Date(2026, 11, 15, 22, 0));
    // Evening state after a closeout: a different task is paused in the pod, and the
    // First Move for tomorrow is locked.
    const evening = baseData(
      [
        task("x", "Still paused from tonight", "2026-12-15"),
        task("fm", "Write the intro paragraph", "2026-12-16", { rankedOn: "2026-12-16" }),
      ],
      {
        activeTimer: { taskId: "x", startedAtTimestamp: null },
        dailyReviews: {
          "2026-12-15": {
            plus: [],
            minus: [],
            firstMoveTaskId: "fm",
            firstMoveTitle: "Write the intro paragraph",
            lockedAt: new Date(2026, 11, 15, 21, 30).toISOString(),
            updatedAt: new Date(2026, 11, 15, 21, 30).toISOString(),
          },
        },
      },
    );
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(evening));
    renderHome();
    await waitFor(() => expect(podTitle()).toBe("Still paused from tonight"));

    // 02:00: still the same Focus day (day starts at 4:00), nothing moves yet.
    vi.setSystemTime(new Date(2026, 11, 16, 2, 0));
    act(() => {
      fireEvent.focus(window);
    });
    expect(podTitle()).toBe("Still paused from tonight");

    // 04:01: the app, still running, crosses into the new day and loads the First Move.
    vi.setSystemTime(new Date(2026, 11, 16, 4, 1));
    act(() => {
      fireEvent.focus(window);
    });
    await waitFor(() => expect(podTitle()).toBe("Write the intro paragraph"));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("December 16");

    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as QuestData;
    expect(saved.activeTimer.taskId).toBe("fm");
    // The unfinished task rolled into the new day
    expect(saved.tasks.find((t) => t.id === "x")?.scheduledDate).toBe("2026-12-16");
  });
});
