import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuestProvider } from "@/components/quest-state";
import { HomeView, WorkspaceHeader } from "@/components/quest-workspace";
import { DEFAULT_SETTINGS, focusDayISO, initialQuests, type QuestData } from "@/lib/quest-model";
import { saveDiskData, setDiskWritesEnabled, syncWithDiskOnStartup } from "@/lib/store";

/** The app's "today": the Focus day under the default day-start hour (not the calendar date). */
const appToday = () => focusDayISO(Date.now(), DEFAULT_SETTINGS.dayStartHour);

type FakeResponse = {
  ok: boolean;
  status: number;
  headers: { get: (name: string) => string | null };
  json: () => Promise<unknown>;
};

function jsonResponse(
  status: number,
  body: unknown,
  contentType = "application/json",
): FakeResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (name.toLowerCase() === "content-type" ? contentType : null) },
    json: async () => body,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function diskData(todayISO: string): QuestData {
  return {
    version: 5,
    quests: initialQuests.map((q) => ({ ...q })),
    tasks: [
      {
        id: "disk-1",
        title: "Task that only exists on disk",
        questId: "north-1",
        elapsedSeconds: 0,
        done: false,
        scheduledDate: todayISO,
      },
    ],
    activeTimer: { taskId: null, startedAtTimestamp: null },
    weeklyFloorGoal: 20,
    dailyFloorGoal: 3,
  };
}

const originalFetch = window.fetch;

function installFetch(handler: (url: string, init?: RequestInit) => Promise<FakeResponse>) {
  const mock = vi.fn(handler);
  window.fetch = mock as unknown as typeof window.fetch;
  return mock;
}

function postBodies(mock: ReturnType<typeof installFetch>): QuestData[] {
  return mock.mock.calls
    .filter(([, init]) => init?.method === "POST")
    .map(([, init]) => JSON.parse(String(init?.body)) as QuestData);
}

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

async function addTodayTask(title: string) {
  const input = await screen.findByRole("textbox", { name: "Add North Star work" });
  fireEvent.change(input, { target: { value: title } });
  fireEvent.submit(input.closest("form")!);
}

beforeEach(() => {
  window.localStorage.clear();
  setDiskWritesEnabled(false);
});

afterEach(() => {
  window.fetch = originalFetch;
  setDiskWritesEnabled(false);
});

describe("syncWithDiskOnStartup", () => {
  const today = appToday();

  it("classifies the disk read so only a real read unlocks writes", async () => {
    installFetch(async () => jsonResponse(404, {}));
    expect((await syncWithDiskOnStartup(today)).status).toBe("unavailable");

    installFetch(async () => jsonResponse(200, "<html>", "text/html"));
    expect((await syncWithDiskOnStartup(today)).status).toBe("unavailable");

    installFetch(async () => {
      throw new TypeError("network");
    });
    expect((await syncWithDiskOnStartup(today)).status).toBe("unavailable");

    installFetch(async () => jsonResponse(500, { ok: false }));
    expect((await syncWithDiskOnStartup(today)).status).toBe("error");

    installFetch(async () => jsonResponse(200, { exists: true, data: { nope: true } }));
    expect((await syncWithDiskOnStartup(today)).status).toBe("error");

    installFetch(async () => jsonResponse(200, { exists: false, data: null }));
    expect(await syncWithDiskOnStartup(today)).toEqual({ status: "ready", data: null });

    installFetch(async () => jsonResponse(200, { exists: true, data: diskData(today) }));
    const ready = await syncWithDiskOnStartup(today);
    expect(ready.status).toBe("ready");
    expect(ready.status === "ready" && ready.data?.tasks[0]?.id).toBe("disk-1");
  });
});

describe("saveDiskData", () => {
  const today = appToday();

  it("writes nothing while disk writes are disabled", () => {
    const mock = installFetch(async () => jsonResponse(200, { ok: true }));
    saveDiskData(diskData(today));
    expect(mock).not.toHaveBeenCalled();
  });

  it("keeps one write in flight and sends only the newest snapshot after it", async () => {
    const first = deferred<FakeResponse>();
    const mock = installFetch(() =>
      mock.mock.calls.length === 1
        ? first.promise
        : Promise.resolve(jsonResponse(200, { ok: true })),
    );
    setDiskWritesEnabled(true);

    const a = diskData(today);
    const b = { ...a, weeklyFloorGoal: 21 };
    const c = { ...a, weeklyFloorGoal: 22 };
    saveDiskData(a);
    saveDiskData(b);
    saveDiskData(c);
    expect(mock).toHaveBeenCalledTimes(1);

    first.resolve(jsonResponse(200, { ok: true }));
    await waitFor(() => expect(mock).toHaveBeenCalledTimes(2));
    expect(postBodies(mock).map((d) => d.weeklyFloorGoal)).toEqual([20, 22]);
  });
});

describe("QuestProvider disk hydration", () => {
  const today = appToday();

  it("replays changes made before the disk copy loads instead of dropping either side", async () => {
    const get = deferred<FakeResponse>();
    const mock = installFetch((_url, init) =>
      init?.method === "POST" ? Promise.resolve(jsonResponse(200, { ok: true })) : get.promise,
    );
    renderHome();

    // A change made while the window still shows demo data must not reach the disk...
    await addTodayTask("Captured before load");
    expect((await screen.findAllByText("Captured before load")).length).toBeGreaterThan(0);
    expect(postBodies(mock)).toHaveLength(0);

    // ...and once the disk copy arrives, both the disk data and the change survive.
    get.resolve(jsonResponse(200, { exists: true, data: diskData(today) }));
    expect((await screen.findAllByText("Task that only exists on disk")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Captured before load").length).toBeGreaterThan(0);
    expect(screen.queryByText("Outline the next milestone")).not.toBeInTheDocument();

    await waitFor(() => expect(postBodies(mock)).toHaveLength(1));
    const titles = postBodies(mock)[0]!.tasks.map((t) => t.title);
    expect(titles).toEqual(
      expect.arrayContaining(["Task that only exists on disk", "Captured before load"]),
    );
    expect(titles).not.toContain("Outline the next milestone");
  });

  it("blocks disk writes and shows a banner when the data file cannot be read, then recovers on retry", async () => {
    let failing = true;
    const mock = installFetch((_url, init) => {
      if (init?.method === "POST") return Promise.resolve(jsonResponse(200, { ok: true }));
      return Promise.resolve(
        failing
          ? jsonResponse(500, { ok: false })
          : jsonResponse(200, { exists: true, data: diskData(today) }),
      );
    });
    renderHome();

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn’t load your data file/i);
    await addTodayTask("Made while disk is broken");
    expect((await screen.findAllByText("Made while disk is broken")).length).toBeGreaterThan(0);
    expect(postBodies(mock)).toHaveLength(0);

    failing = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect((await screen.findAllByText("Task that only exists on disk")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Made while disk is broken").length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    await waitFor(() => expect(postBodies(mock)).toHaveLength(1));
  });

  it("writes the current state to disk on a fresh install with no data file", async () => {
    const mock = installFetch((_url, init) =>
      Promise.resolve(
        init?.method === "POST"
          ? jsonResponse(200, { ok: true })
          : jsonResponse(200, { exists: false, data: null }),
      ),
    );
    renderHome();
    await waitFor(() => expect(postBodies(mock)).toHaveLength(1));
    expect(postBodies(mock)[0]!.quests).toHaveLength(3);
  });
});
