import { StrictMode } from "react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CelebrationOverlay } from "@/components/CelebrationOverlay";
import { QuestProvider, useQuest } from "@/components/quest-state";
import { HomeView } from "@/components/quest-workspace";
import {
  addDaysISO,
  DEFAULT_DAY_START_HOUR,
  focusDayISO,
  initialQuests,
  type QuestData,
  type Task,
} from "@/lib/quest-model";
import {
  playDayWonChord,
  playSubstepTick,
  playTaskCompleteChime,
  playTomorrowLockedChime,
} from "@/lib/rewards";
import { actions, captureTaskUndo, STORAGE_KEY } from "@/lib/store";

vi.mock("@/lib/rewards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rewards")>()),
  playTaskCompleteChime: vi.fn(),
  playDayWonChord: vi.fn(),
  playSubstepTick: vi.fn(),
  playTomorrowLockedChime: vi.fn(),
}));

const DAY = "2026-12-15";
const NEXT = "2026-12-16";
const NOON = new Date(2026, 11, 15, 12, 0, 0).getTime();
const today = () => focusDayISO(Date.now(), DEFAULT_DAY_START_HOUR);

function task(
  id: string,
  title: string,
  scheduledDate: string | null = DAY,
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

const actionToast = () => {
  const el = screen.getAllByRole("status").find((s) => s.classList.contains("action-toast"));
  if (!el) throw new Error("no action toast");
  return el;
};
const noActionToast = () => document.querySelector(".action-toast") === null;

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(playTaskCompleteChime).mockClear();
  vi.mocked(playDayWonChord).mockClear();
  vi.mocked(playSubstepTick).mockClear();
  vi.mocked(playTomorrowLockedChime).mockClear();
});

describe("StrictMode side-effect safety (R4)", () => {
  function StrictHarness() {
    const q = useQuest();
    return (
      <div>
        <button type="button" onClick={() => q.toggleChecklistItem("a", "s1")}>
          tick step
        </button>
        <button type="button" onClick={() => q.complete("a")}>
          complete a
        </button>
        <button type="button" onClick={() => q.complete("b")}>
          complete b
        </button>
        <button type="button" onClick={() => q.lockTomorrow(q.todayISO, null)}>
          lock
        </button>
      </div>
    );
  }

  it("plays chimes once under React StrictMode", async () => {
    const t = today();
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(
        baseData([
          task("a", "First", t, { checklist: [{ id: "s1", title: "Step 1", done: false }] }),
          task("b", "Second", t),
        ]),
      ),
    );
    render(
      <StrictMode>
        <QuestProvider>
          <StrictHarness />
        </QuestProvider>
      </StrictMode>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "tick step" }));
    expect(playSubstepTick).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "complete a" }));
    expect(playTaskCompleteChime).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "complete b" }));
    expect(playDayWonChord).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "lock" }));
    expect(playTomorrowLockedChime).toHaveBeenCalledTimes(1);
  });
});

describe("paused Focus Pod when moving a Today task off Today (R5)", () => {
  it("promotes the next open Today task, or clears the pod when none are left", () => {
    const two = baseData([task("a", "A", DAY), task("b", "B", DAY)], {
      activeTimer: { taskId: "a", startedAtTimestamp: null },
    });
    const movedOne = actions.moveTaskToDate(two, "a", NEXT, DAY, false);
    expect(movedOne.activeTimer).toEqual({ taskId: "b", startedAtTimestamp: null });

    const movedLast = actions.moveTaskToDate(movedOne, "b", null, DAY, false);
    expect(movedLast.activeTimer).toEqual({ taskId: null, startedAtTimestamp: null });
  });

  it("clears the paused pod across every move path off Today", () => {
    const only = () =>
      baseData([task("a", "A", DAY), task("later", "Later", NEXT)], {
        activeTimer: { taskId: "a", startedAtTimestamp: null },
      });
    const paths: Array<[string, QuestData]> = [
      ["moveTaskToDate", actions.moveTaskToDate(only(), "a", NEXT, DAY, false)],
      ["moveTaskToTarget", actions.moveTaskToTarget(only(), "a", "later", "before", DAY, false)],
      ["shiftTaskWeek", actions.shiftTaskWeek(only(), "a", 7, DAY)],
      ["carryOverUnfinished", actions.carryOverUnfinished(only(), "a", NEXT, DAY)],
      ["updateTask", actions.updateTask(only(), "a", { scheduledDate: NEXT }, NOON)],
    ];
    for (const [label, next] of paths) {
      expect(next.activeTimer.taskId, label).toBeNull();
    }
  });

  it("keeps a running timer alone when its task is moved off Today", () => {
    const running = baseData([task("a", "A", DAY)], {
      activeTimer: { taskId: "a", startedAtTimestamp: NOON },
    });
    const moved = actions.moveTaskToDate(running, "a", NEXT, DAY, false);
    expect(moved.activeTimer).toEqual({ taskId: "a", startedAtTimestamp: NOON });
  });

  it("puts the task back in the paused pod on Undo", () => {
    const only = baseData([task("a", "A", DAY)], {
      activeTimer: { taskId: "a", startedAtTimestamp: null },
    });
    const moved = actions.moveTaskToDate(only, "a", NEXT, DAY, false);
    expect(moved.activeTimer.taskId).toBeNull();
    const undo = captureTaskUndo(only, moved, "a")!;
    const restored = actions.undoTaskChange(moved, undo);
    expect(restored.activeTimer).toEqual({ taskId: "a", startedAtTimestamp: null });
  });
});

describe("edit-popover date moves and Space on the Next toast (R8 & R9)", () => {
  function PlainHarness() {
    const q = useQuest();
    return (
      <div>
        {q.tasks.map((t) => (
          <section key={t.id} aria-label={t.title}>
            <span>{t.scheduledDate ?? "backlog"}</span>
            <span>{q.activeId === t.id && q.running ? "running" : "idle"}</span>
            <button
              type="button"
              onClick={() => q.updateTask(t.id, { scheduledDate: addDaysISO(q.todayISO, 1) })}
            >
              edit date {t.title}
            </button>
            <button type="button" onClick={() => q.updateTask(t.id, { title: `${t.title}!` })}>
              edit title {t.title}
            </button>
            <button type="button" onClick={() => q.complete(t.id)}>
              complete {t.title}
            </button>
          </section>
        ))}
        <CelebrationOverlay />
      </div>
    );
  }

  it("offers Undo when updateTask changes a task date, and stays quiet on title edits", async () => {
    const t = today();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(baseData([task("a", "Alpha", t)])));
    render(
      <QuestProvider>
        <PlainHarness />
      </QuestProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "edit title Alpha" }));
    expect(noActionToast()).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "edit date Alpha!" }));
    expect(actionToast()).toHaveTextContent("Moved to Tomorrow");
    fireEvent.click(within(actionToast()).getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("region", { name: "Alpha!" })).toHaveTextContent(t);
  });

  it("starts the next task with Space when the Next toast is up without FocusPod mounted", async () => {
    const t = today();
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(
        baseData([task("a", "First", t), task("b", "Second", t)], {
          activeTimer: { taskId: "a", startedAtTimestamp: null },
        }),
      ),
    );
    render(
      <QuestProvider>
        <PlainHarness />
      </QuestProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "complete First" }));
    expect(actionToast()).toHaveTextContent("Next: Second");
    fireEvent.keyDown(document.body, { key: " ", code: "Space" });
    expect(screen.getByRole("region", { name: "Second" })).toHaveTextContent("running");
    expect(noActionToast()).toBe(true);
  });

  it("does not double-toggle Space when FocusPod IS mounted on Today, and dismisses the Next toast", async () => {
    const t = today();
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(
        baseData([task("a", "First", t), task("b", "Second", t)], {
          activeTimer: { taskId: "a", startedAtTimestamp: null },
        }),
      ),
    );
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

    const completeButtons = await screen.findAllByRole("button", { name: "Complete First" });
    fireEvent.click(completeButtons[0]!);
    expect(actionToast()).toHaveTextContent("Next: Second");

    fireEvent.keyDown(document.body, { key: " ", code: "Space" });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Pause focus timer" })).toBeInTheDocument(),
    );
    await waitFor(() => expect(noActionToast()).toBe(true));
  });
});
