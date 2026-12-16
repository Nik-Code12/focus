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
import { FocusView, HomeView } from "@/components/quest-workspace";
import {
  addDaysISO,
  DEFAULT_DAY_START_HOUR,
  focusDayISO,
  initialQuests,
  type QuestData,
  type Task,
} from "@/lib/quest-model";
import { STORAGE_KEY } from "@/lib/store";

function task(
  id: string,
  title: string,
  scheduledDate: string | null,
  extra: Partial<Task> = {},
): Task {
  return { id, title, questId: "north-1", elapsedSeconds: 0, done: false, scheduledDate, ...extra };
}

/** Today has two open tasks; last night's closeout locked in `firstMove` as the First Move. */
function morningData(firstMove: string | null, extraTasks: Task[] = []): QuestData {
  const today = focusDayISO(Date.now(), DEFAULT_DAY_START_HOUR);
  const yesterday = addDaysISO(today, -1);
  return {
    version: 5,
    quests: initialQuests.map((q) => ({ ...q })),
    tasks: [
      task("fm", "Write the intro", today),
      task("other", "Answer the email", today),
      ...extraTasks,
    ],
    activeTimer: { taskId: null, startedAtTimestamp: null },
    weeklyFloorGoal: 20,
    dailyFloorGoal: 3,
    dailyReviews: {
      [yesterday]: {
        plus: [],
        minus: [],
        updatedAt: new Date().toISOString(),
        lockedAt: new Date().toISOString(),
        ...(firstMove ? { firstMoveTaskId: firstMove, firstMoveTitle: "Write the intro" } : {}),
      },
    },
  };
}

function renderAt(path: "/" | "/focus", data: QuestData) {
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
    createRoute({ getParentRoute: () => rootRoute, path: "/focus", component: FocusView }),
  ]);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  return router;
}

const pressSpace = (target: Element = document.body) =>
  fireEvent.keyDown(target, { key: " ", code: "Space" });

beforeEach(() => {
  window.localStorage.clear();
});

describe("First Move card on Today", () => {
  it("shows last night’s First Move and starts it, then goes away", async () => {
    renderAt("/", morningData("fm"));
    const card = await screen.findByRole("region", { name: "First move" });
    expect(card).toHaveTextContent("Write the intro");
    // The First Move is also in the Focus Pod, so Space starts it too.
    expect(within(card).getByText("Space")).toBeInTheDocument();

    fireEvent.click(
      within(card).getByRole("button", { name: "Start first move: Write the intro" }),
    );
    expect(await screen.findByRole("button", { name: "Pause focus timer" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "First move" })).not.toBeInTheDocument();
  });

  it("is not shown once work has started today", async () => {
    const today = focusDayISO(Date.now(), DEFAULT_DAY_START_HOUR);
    renderAt(
      "/",
      morningData("fm", [
        task("earlier", "Already worked on", today, {
          elapsedSeconds: 600,
          timeByDate: { [today]: 600 },
        }),
      ]),
    );
    await screen.findByRole("heading", { level: 3, name: "Write the intro" });
    expect(screen.queryByRole("region", { name: "First move" })).not.toBeInTheDocument();
  });

  it("is not shown without a locked First Move", async () => {
    renderAt("/", morningData(null));
    await screen.findByRole("heading", { level: 3, name: "Write the intro" });
    expect(screen.queryByRole("region", { name: "First move" })).not.toBeInTheDocument();
  });
});

describe("Space starts and pauses the timer", () => {
  it("toggles the Focus Pod on Today", async () => {
    renderAt("/", morningData("fm"));
    await screen.findByRole("button", { name: "Start focus timer" });

    pressSpace();
    expect(await screen.findByRole("button", { name: "Pause focus timer" })).toBeInTheDocument();
    pressSpace();
    expect(await screen.findByRole("button", { name: "Start focus timer" })).toBeInTheDocument();
  });

  it("works in full focus mode too", async () => {
    renderAt("/focus", morningData("fm"));
    await screen.findByRole("button", { name: "Start focus timer" });
    pressSpace();
    expect(await screen.findByRole("button", { name: "Pause focus timer" })).toBeInTheDocument();
  });

  it("is ignored while typing and while a dialog is open", async () => {
    renderAt("/", morningData("fm"));
    await screen.findByRole("button", { name: "Start focus timer" });

    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    pressSpace(input);

    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.append(dialog);
    pressSpace();

    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole("button", { name: "Start focus timer" })).toBeInTheDocument();
    input.remove();
    dialog.remove();
  });

  it("toggles the timer instead of re-clicking a button that only has mouse focus", async () => {
    renderAt("/", morningData("fm"));
    const pill = await screen.findByRole("button", { name: "25m" });
    fireEvent.mouseDown(pill);
    pill.focus();
    fireEvent.click(pill);
    await waitFor(() => expect(pill).toHaveAttribute("aria-pressed", "true"));

    pressSpace(pill);
    expect(await screen.findByRole("button", { name: "Pause focus timer" })).toBeInTheDocument();
    expect(pill).toHaveAttribute("aria-pressed", "true");
    expect(document.activeElement).not.toBe(pill);
  });

  it("leaves Space to a button reached with Tab", async () => {
    renderAt("/", morningData("fm"));
    const pill = await screen.findByRole("button", { name: "25m" });
    fireEvent.keyDown(document.body, { key: "Tab" });
    pill.focus();
    pressSpace(pill);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole("button", { name: "Start focus timer" })).toBeInTheDocument();
    expect(document.activeElement).toBe(pill);
  });
});
