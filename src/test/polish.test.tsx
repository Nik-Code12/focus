import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuestProvider } from "@/components/quest-state";
import { HomeView, WorkspaceHeader } from "@/components/quest-workspace";
import {
  DEFAULT_DAY_START_HOUR,
  focusDayISO,
  initialQuests,
  type QuestData,
} from "@/lib/quest-model";
import { STORAGE_KEY } from "@/lib/store";

function renderToday() {
  const today = focusDayISO(Date.now(), DEFAULT_DAY_START_HOUR);
  const data: QuestData = {
    version: 5,
    quests: initialQuests.map((q) => ({ ...q })),
    tasks: [
      {
        id: "a",
        title: "Write the intro",
        questId: "north-1",
        elapsedSeconds: 0,
        done: false,
        scheduledDate: today,
      },
    ],
    activeTimer: { taskId: null, startedAtTimestamp: null },
    weeklyFloorGoal: 20,
    dailyFloorGoal: 3,
  };
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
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
    createRoute({
      getParentRoute: () => rootRoute,
      path: "/review",
      component: () => <p>Review</p>,
    }),
  ]);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("evening closeout nudge", () => {
  const at = (hour: number, minute = 0) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 16, hour, minute));
  };

  it.each([
    [18, 30],
    [23, 59],
    [1, 30],
    [3, 59],
  ])("shows at %i:%i, before the new day starts at 4:00", async (hour, minute) => {
    at(hour, minute);
    renderToday();
    expect(await screen.findByRole("button", { name: /Close out your day/ })).toBeInTheDocument();
  });

  it.each([
    [4, 0],
    [12, 0],
    [17, 59],
  ])("stays hidden at %i:%i", async (hour, minute) => {
    at(hour, minute);
    renderToday();
    await screen.findByRole("heading", { level: 3, name: "Write the intro" });
    expect(screen.queryByRole("button", { name: /Close out your day/ })).not.toBeInTheDocument();
  });
});

describe("header", () => {
  it("shows Ctrl K on Windows and has no decorative avatar", async () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
    renderToday();
    expect(await screen.findByText("Ctrl K")).toBeInTheDocument();
    expect(document.querySelector(".profile-avatar")).toBeNull();
    expect(document.querySelector(".workspace-footer")).toBeNull();
  });

  it("shows ⌘ K on a Mac", async () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    renderToday();
    expect(await screen.findByText("⌘ K")).toBeInTheDocument();
  });
});
