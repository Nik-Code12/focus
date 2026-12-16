import { createRequire } from "node:module";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuestProvider } from "@/components/quest-state";
import { CelebrationOverlay } from "@/components/CelebrationOverlay";
import { HomeView } from "@/components/quest-workspace";
import type { FocusDesktopAPI, SprintAlert } from "@/lib/desktop-bridge";
import {
  DEFAULT_DAY_START_HOUR,
  focusDayISO,
  initialQuests,
  sprintEndsAt,
  type QuestData,
  type Task,
} from "@/lib/quest-model";
import { playSprintDoneChime } from "@/lib/rewards";
import { STORAGE_KEY } from "@/lib/store";

vi.mock("@/lib/rewards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rewards")>()),
  playSprintDoneChime: vi.fn(),
}));

type Fired = { title: string; body: string; silent: boolean };
const require = createRequire(import.meta.url);
const { createSprintAlert } = require("../../electron/sprint-alert.cjs") as {
  createSprintAlert: (options: {
    fire: (alert: Fired) => void;
    now?: () => number;
    setTimer?: (fn: () => void, ms: number) => unknown;
    clearTimer?: (handle: unknown) => void;
  }) => { schedule: (payload: unknown) => boolean; cancel: () => void; isScheduled: () => boolean };
};

const MIN = 60_000;

describe("main-process sprint alert timer", () => {
  function setup() {
    let clock = 1_000_000;
    const timers = new Map<number, { fn: () => void; at: number }>();
    let seq = 0;
    const fired: Fired[] = [];
    const alert = createSprintAlert({
      fire: (a) => fired.push(a),
      now: () => clock,
      setTimer: (fn, ms) => {
        seq += 1;
        timers.set(seq, { fn, at: clock + ms });
        return seq;
      },
      clearTimer: (h) => timers.delete(h as number),
    });
    const advance = (ms: number) => {
      clock += ms;
      for (const [id, t] of [...timers]) {
        if (t.at <= clock) {
          timers.delete(id);
          t.fn();
        }
      }
    };
    return { alert, fired, advance, now: () => clock };
  }

  it("fires once at the given time", () => {
    const { alert, fired, advance, now } = setup();
    expect(
      alert.schedule({
        at: now() + 25 * MIN,
        title: "25m sprint done",
        body: "Write",
        silent: false,
      }),
    ).toBe(true);
    advance(25 * MIN - 1);
    expect(fired).toEqual([]);
    advance(1);
    expect(fired).toEqual([{ title: "25m sprint done", body: "Write", silent: false }]);
    advance(60 * MIN);
    expect(fired).toHaveLength(1);
    expect(alert.isScheduled()).toBe(false);
  });

  it("replaces the previous alert and can be cancelled", () => {
    const { alert, fired, advance, now } = setup();
    alert.schedule({ at: now() + 10 * MIN, title: "first", body: "", silent: false });
    alert.schedule({ at: now() + 20 * MIN, title: "second", body: "", silent: true });
    advance(15 * MIN);
    expect(fired).toEqual([]);
    alert.cancel();
    advance(10 * MIN);
    expect(fired).toEqual([]);
  });

  it("ignores past times, times over a day ahead, and bad payloads", () => {
    const { alert, now } = setup();
    expect(alert.schedule({ at: now() - 1, title: "x" })).toBe(false);
    expect(alert.schedule({ at: now() + 25 * 60 * MIN, title: "x" })).toBe(false);
    expect(alert.schedule({ at: now() + MIN, title: "   " })).toBe(false);
    expect(alert.schedule({ at: "soon", title: "x" })).toBe(false);
    expect(alert.schedule(null)).toBe(false);
    expect(alert.isScheduled()).toBe(false);
  });
});

describe("sprintEndsAt", () => {
  const task: Task = {
    id: "t",
    title: "T",
    questId: "q",
    elapsedSeconds: 600,
    done: false,
    scheduledDate: null,
  };
  it("counts the sprint from the elapsed time it was set at", () => {
    // Sprint set at 10:00 elapsed, resumed at 12:00 elapsed: 23 minutes still to go.
    const resumed = { ...task, elapsedSeconds: 720 };
    const timer = { taskId: "t", startedAtTimestamp: 5_000_000 };
    expect(sprintEndsAt(resumed, timer, { minutes: 25, baseSeconds: 600 })).toBe(
      5_000_000 + 23 * MIN,
    );
  });
  it("is null while paused or on another task", () => {
    expect(
      sprintEndsAt(
        task,
        { taskId: "t", startedAtTimestamp: null },
        { minutes: 25, baseSeconds: 0 },
      ),
    ).toBeNull();
    expect(
      sprintEndsAt(task, { taskId: "x", startedAtTimestamp: 1 }, { minutes: 25, baseSeconds: 0 }),
    ).toBeNull();
  });
});

describe("reaching the sprint target in the app", () => {
  const scheduled: SprintAlert[] = [];
  let cancelled = 0;

  beforeEach(() => {
    window.localStorage.clear();
    scheduled.length = 0;
    cancelled = 0;
    vi.mocked(playSprintDoneChime).mockClear();
    const desktop: FocusDesktopAPI = {
      isElectron: true,
      platform: "win32",
      scheduleSprintAlert: (a) => scheduled.push(a),
      cancelSprintAlert: () => {
        cancelled += 1;
      },
    };
    window.focusDesktop = desktop;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete window.focusDesktop;
  });

  async function renderToday() {
    const today = focusDayISO(Date.now(), DEFAULT_DAY_START_HOUR);
    const data: QuestData = {
      version: 5,
      quests: initialQuests.map((q) => ({ ...q })),
      tasks: [
        {
          id: "w",
          title: "Write the intro",
          questId: "north-1",
          elapsedSeconds: 0,
          done: false,
          scheduledDate: today,
        },
      ],
      activeTimer: { taskId: "w", startedAtTimestamp: null },
      weeklyFloorGoal: 20,
      dailyFloorGoal: 3,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    const rootRoute = createRootRoute({
      component: () => (
        <QuestProvider>
          <Outlet />
          <CelebrationOverlay />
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
    await screen.findByRole("button", { name: "Start focus timer" });
  }

  it("chimes, shows a toast and hands the time to the desktop app once", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    await renderToday();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const startedAt = Date.now();

    fireEvent.click(screen.getByRole("button", { name: "25m" }));
    fireEvent.click(screen.getByRole("button", { name: "Start focus timer" }));
    expect(scheduled.at(-1)).toEqual({
      at: startedAt + 25 * MIN,
      title: "25m sprint done",
      body: "Write the intro",
      silent: false,
    });

    await act(async () => {
      vi.advanceTimersByTime(25 * MIN - 1000);
    });
    expect(playSprintDoneChime).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(playSprintDoneChime).toHaveBeenCalledTimes(1);
    expect(screen.getByText("25m sprint done")).toBeInTheDocument();

    // Pausing and resuming after the target doesn't alert again.
    fireEvent.click(screen.getByRole("button", { name: "Pause focus timer" }));
    fireEvent.click(screen.getByRole("button", { name: "Start focus timer" }));
    await act(async () => {
      vi.advanceTimersByTime(30 * MIN);
    });
    expect(playSprintDoneChime).toHaveBeenCalledTimes(1);
  });

  it("moves the alert when paused and resumed, and cancels it on pause", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    await renderToday();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const startedAt = Date.now();

    fireEvent.click(screen.getByRole("button", { name: "25m" }));
    fireEvent.click(screen.getByRole("button", { name: "Start focus timer" }));
    await act(async () => {
      vi.advanceTimersByTime(10 * MIN);
    });
    const before = cancelled;
    fireEvent.click(screen.getByRole("button", { name: "Pause focus timer" }));
    expect(cancelled).toBeGreaterThan(before);

    await act(async () => {
      vi.advanceTimersByTime(5 * MIN);
    });
    fireEvent.click(screen.getByRole("button", { name: "Start focus timer" }));
    // 15 minutes of the sprint left, counted from the resume.
    expect(scheduled.at(-1)?.at).toBe(startedAt + 30 * MIN);
    await act(async () => {
      vi.advanceTimersByTime(15 * MIN);
    });
    expect(playSprintDoneChime).toHaveBeenCalledTimes(1);
  });

  it("leaves the sound to the Windows notification when the window is not focused", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    await renderToday();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    fireEvent.click(screen.getByRole("button", { name: "25m" }));
    fireEvent.click(screen.getByRole("button", { name: "Start focus timer" }));
    expect(scheduled).toHaveLength(1);
    await act(async () => {
      vi.advanceTimersByTime(25 * MIN);
    });
    expect(playSprintDoneChime).not.toHaveBeenCalled();
    expect(screen.getByText("25m sprint done")).toBeInTheDocument();
  });

  it("stays quiet in the window when the sprint is set to Open", async () => {
    await renderToday();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    fireEvent.click(screen.getByRole("button", { name: "Start focus timer" }));
    await act(async () => {
      vi.advanceTimersByTime(90 * MIN);
    });
    expect(scheduled).toEqual([]);
    expect(playSprintDoneChime).not.toHaveBeenCalled();
  });
});
