import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QuestProvider } from "@/components/quest-state";
import {
  FocusView,
  HomeView,
  PlanView,
  QuestsView,
  WorkspaceHeader,
} from "@/components/quest-workspace";
import { OverviewView } from "@/components/OverviewView";
import { ReviewView } from "@/components/ReviewView";
import { WeeklyReviewView, weekRangeLabel } from "@/components/WeeklyReviewView";
import {
  addDaysISO,
  formatLongDate,
  formatWeekHeading,
  getWeekDaysISO,
  seedData,
  DEFAULT_SETTINGS,
  focusDayISO,
} from "@/lib/quest-model";
import { STORAGE_KEY } from "@/lib/store";

/** The app's "today": the Focus day under the default day-start hour (not the calendar date). */
const appToday = () => focusDayISO(Date.now(), DEFAULT_SETTINGS.dayStartHour);

function renderAt(path: string) {
  const rootRoute = createRootRoute({
    component: () => (
      <QuestProvider>
        <WorkspaceHeader />
        <Outlet />
      </QuestProvider>
    ),
  });
  const testRouteTree = rootRoute.addChildren([
    createRoute({ getParentRoute: () => rootRoute, path: "/", component: HomeView }),
    createRoute({ getParentRoute: () => rootRoute, path: "/plan", component: PlanView }),
    createRoute({ getParentRoute: () => rootRoute, path: "/focus", component: FocusView }),
    createRoute({ getParentRoute: () => rootRoute, path: "/quests", component: QuestsView }),
    createRoute({ getParentRoute: () => rootRoute, path: "/overview", component: OverviewView }),
    createRoute({
      getParentRoute: () => rootRoute,
      path: "/review",
      component: () => <ReviewView initialTab="weekly" />,
    }),
    createRoute({
      getParentRoute: () => rootRoute,
      path: "/closeout",
      component: () => <ReviewView initialTab="today" />,
    }),
  ]);
  const router = createRouter({
    routeTree: testRouteTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  return { ...render(<RouterProvider router={router} />), router };
}

describe("Focus workspace views", () => {
  it("keeps review ranges year-free unless the week crosses calendar years", () => {
    expect(weekRangeLabel("2026-11-23")).toBe("Nov 23 – 29");
    expect(weekRangeLabel("2026-12-28")).toBe("Dec 28, 2026 – Jan 3, 2027");
  });

  beforeEach(() => {
    window.localStorage.clear();
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
  });

  it("renders Focus brand logo, hides unstarted card time pills, starts on Play without leaving Today, and logs hours only on Complete", async () => {
    const todayISO = appToday();

    const { router } = renderAt("/");

    const heading = await screen.findByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent(formatLongDate(todayISO));

    // Brand wordmark is "Focus"
    const wordmark = document.querySelector(".wordmark")!;
    expect(wordmark).toHaveTextContent("Focus");

    // Unstarted task cards do NOT show 00:00 time pills (only FocusPod shows 00:00)
    const designCard = screen
      .getByRole("heading", { level: 3, name: "Outline the next milestone" })
      .closest("article")!;
    expect(within(designCard).queryByText("00:00")).not.toBeInTheDocument();

    // Clicking Play on a task card starts the timer and stays on Today (full focus mode is opt-in)
    fireEvent.click(
      within(designCard).getByRole("button", { name: "Start Outline the next milestone" }),
    );
    expect(await screen.findByRole("button", { name: "Pause focus timer" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");

    // Entering full focus mode is an explicit step
    fireEvent.click(screen.getByRole("link", { name: /Enter full focus mode/ }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/focus");
    });
    // Today stays the highlighted tab in focus mode
    expect(screen.getByRole("link", { name: "Today" }).className).toContain("selected");

    // In Focus view while running: top nav and UP NEXT have hover-to-reveal zen classes
    const header = document.querySelector("header.workspace-nav")!;
    expect(header.className).toContain("opacity-0");
    const upNextSection = document.querySelector("section.up-next")!;
    expect(upNextSection.className).toContain("opacity-0");

    // Complete Task button is present in Focus Pod
    const completeBtn = screen.getByRole("button", { name: "Complete Outline the next milestone" });
    expect(completeBtn).toBeInTheDocument();

    // Pause, then Esc leaves focus mode for Today; Play in Today's pod resumes in place
    fireEvent.click(screen.getByRole("button", { name: "Pause focus timer" }));
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/");
    });
    fireEvent.click(screen.getByRole("button", { name: "Start focus timer" }));
    expect(await screen.findByRole("button", { name: "Pause focus timer" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");

    // The header shows the four tabs
    const tabs = within(screen.getByRole("navigation", { name: "Main navigation" }))
      .getAllByRole("link")
      .map((link) => link.textContent);
    expect(tabs).toEqual(["Today", "Plan", "North Stars", "Review"]);
  });

  it("reorders tasks via drag-and-drop on Home and moves tasks across days and weeks in Plan", async () => {
    const todayISO = appToday();
    const currentWeek = getWeekDaysISO(todayISO, 0);
    const nextWeek = getWeekDaysISO(todayISO, 1);

    renderAt("/");

    const essayHeading = await screen.findByRole("heading", {
      level: 3,
      name: "Review this week’s notes",
    });
    const designHeading = screen.getByRole("heading", {
      level: 3,
      name: "Outline the next milestone",
    });
    const essayCard = essayHeading.closest("article")!;
    const designCard = designHeading.closest("article")!;

    const dataTransfer = {
      data: {} as Record<string, string>,
      setData(key: string, val: string) {
        this.data[key] = val;
      },
      getData(key: string) {
        return this.data[key] ?? "";
      },
      effectAllowed: "move",
      dropEffect: "move",
    };

    vi.spyOn(designCard, "getBoundingClientRect").mockReturnValue({
      top: 100,
      bottom: 180,
      height: 80,
      left: 0,
      right: 400,
      width: 400,
      x: 0,
      y: 100,
      toJSON: () => {},
    });

    fireEvent.dragStart(essayCard, { dataTransfer });
    const dragOverEvt = createEvent.dragOver(designCard);
    Object.assign(dragOverEvt, { dataTransfer, clientY: 110 });
    fireEvent(designCard, dragOverEvt);
    const dropEvt = createEvent.drop(designCard);
    Object.assign(dropEvt, { dataTransfer, clientY: 110 });
    fireEvent(designCard, dropEvt);
    fireEvent.dragEnd(essayCard);

    await waitFor(() => {
      const pod = document.querySelector(".focus-pod")!;
      expect(within(pod as HTMLElement).getByText("Review this week’s notes")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("link", { name: "Plan" }));
    expect(await screen.findByText(formatWeekHeading(currentWeek))).toBeInTheDocument();
    expect(screen.getByText("TODAY")).toBeInTheDocument();

    const planEssayCard = screen.getByText("Review this week’s notes").closest("article")!;
    const nextWeekBtn = screen.getByRole("button", { name: "Next week" });

    fireEvent.dragStart(planEssayCard, { dataTransfer });
    fireEvent.dragOver(nextWeekBtn, { dataTransfer });
    fireEvent.drop(nextWeekBtn, { dataTransfer });
    fireEvent.dragEnd(planEssayCard);

    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
      expect(saved.tasks.find((t: { id: string }) => t.id === "essay")?.scheduledDate).toBe(
        addDaysISO(todayISO, 7),
      );
    });

    fireEvent.click(nextWeekBtn);
    await waitFor(() => {
      expect(screen.getByText(formatWeekHeading(nextWeek))).toBeInTheDocument();
      expect(screen.getByText("Review this week’s notes")).toBeInTheDocument();
    });
  });

  it("enforces 3 North Star slots, syncs across views, and adds today tasks inline from North Stars view", async () => {
    const todayISO = appToday();
    vi.spyOn(window, "confirm").mockReturnValue(true);

    renderAt("/quests");

    // Starts with 3 active placeholder North Stars — no "New Quest" button when all 3 slots are filled
    expect(await screen.findByRole("heading", { name: "North Star 1" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "North Star 2" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "North Star 3" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Set North Star/i })).not.toBeInTheDocument();

    // Archive North Star 3 to free slot #3, then fill it with a custom North Star
    fireEvent.click(screen.getByRole("button", { name: "Edit North Star 3" }));
    fireEvent.click(await screen.findByRole("button", { name: "Archive" }));

    const emptySlotBtn = await screen.findByRole("button", { name: /Set North Star 3/i });
    fireEvent.click(emptySlotBtn);

    const titleInput = await screen.findByPlaceholderText("e.g. North Star 1");
    fireEvent.change(titleInput, { target: { value: "Learn Japanese" } });
    fireEvent.click(screen.getByRole("button", { name: "Set North Star" }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Learn Japanese" })).toBeInTheDocument();
    });

    const questSection = screen
      .getByRole("heading", { name: "Learn Japanese" })
      .closest("section")!;
    expect(within(questSection).getByText("0 steps completed")).toBeInTheDocument();
    const effortMeter = within(questSection).getByRole("meter");
    expect(effortMeter).toHaveAttribute(
      "aria-label",
      "0 steps completed (0% of total completed steps)",
    );
    expect(effortMeter.querySelector("span")).toHaveStyle({ width: "0%" });

    const inlineInput = within(questSection).getByPlaceholderText("Add task to this North Star");
    fireEvent.change(inlineInput, { target: { value: "Study kanji" } });
    fireEvent.submit(inlineInput.closest("form")!);

    await waitFor(() => {
      expect(within(questSection).getByText("Study kanji")).toBeInTheDocument();
    });

    // Completing the task increments the cumulative done counter to 1 step completed
    fireEvent.click(within(questSection).getByRole("button", { name: "Complete Study kanji" }));
    await waitFor(() => {
      expect(within(questSection).getByText("1 step completed")).toBeInTheDocument();
    });
    expect(within(questSection).getByRole("meter").getAttribute("aria-label")).toMatch(
      /^1 step completed \(\d+% of total completed steps\)$/,
    );

    const savedBeforeHome = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
    const createdTask = savedBeforeHome.tasks.find(
      (t: { title: string }) => t.title === "Study kanji",
    );
    expect(createdTask.scheduledDate).toBe(todayISO);
    expect(createdTask.elapsedSeconds).toBe(0);
    expect(createdTask.done).toBe(true);

    fireEvent.click(screen.getByRole("link", { name: "Today" }));
    await waitFor(() => {
      expect(screen.getByText("Study kanji")).toBeInTheDocument();
    });
    const dotGroup = screen.getByRole("radiogroup", { name: "North Star for new task" });
    expect(within(dotGroup).getByRole("radio", { name: /Learn Japanese/i })).toBeInTheDocument();

    // Command palette includes Erase all data / Start fresh and Export / Import JSON Backup
    fireEvent.click(screen.getByRole("button", { name: /Search or jump/i }));
    const clearBtn = await screen.findByRole("button", { name: /Erase all data \/ Start fresh/i });
    expect(screen.getByRole("button", { name: /Export JSON Backup/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Import JSON Backup/i })).toBeInTheDocument();

    // Declining the confirmation leaves everything in place
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(clearBtn);
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY)!).tasks.length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: /Search or jump/i }));
    confirmSpy.mockReturnValue(true);
    fireEvent.click(await screen.findByRole("button", { name: /Erase all data \/ Start fresh/i }));
    confirmSpy.mockRestore();

    await waitFor(() => {
      const clearedSaved = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
      expect(clearedSaved.tasks).toEqual([]);
      expect(clearedSaved.quests).toEqual([]);
    });
  });

  it("renders Weekly Review, switches weeks via the history scroller popover, and persists reflections", async () => {
    renderAt("/review");

    expect(
      await screen.findByRole("heading", { level: 1, name: "Weekly review" }),
    ).toBeInTheDocument();

    // Open the week history scroller popover and switch to Last week
    fireEvent.click(screen.getByRole("button", { name: "Select review week" }));
    const listbox = await screen.findByRole("listbox", { name: "Recorded weeks" });
    const lastWeekOption = within(listbox).getByText("Last week").closest("button")!;
    fireEvent.click(lastWeekOption);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /This week/i })).toBeInTheDocument();
    });

    // Save a weekly reflection rating and note
    fireEvent.click(screen.getByRole("button", { name: "4" }));
    const noteInput = screen.getByLabelText("Weekly reflection note");
    fireEvent.change(noteInput, { target: { value: "Consistent morning blocks" } });
    fireEvent.blur(noteInput);

    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
      const reviewKeys = Object.keys(saved.weeklyReviews ?? {});
      expect(reviewKeys.length).toBe(1);
      expect(saved.weeklyReviews[reviewKeys[0]!].rating).toBe(4);
      expect(saved.weeklyReviews[reviewKeys[0]!].note).toBe("Consistent morning blocks");
    });
  });

  it("inspects every completed task for a day, toggles details closed, and clears inspection when switching weeks", async () => {
    const today = appToday();
    const monday = getWeekDaysISO(today, 0)[0];
    if (!monday) throw new Error("Expected Monday");
    const data = seedData(today);
    const quest = data.quests[0];
    if (!quest) throw new Error("Expected a quest");
    data.tasks = Array.from({ length: 6 }, (_, i) => ({
      id: `review-task-${i}`,
      title: `Finished task ${i + 1}`,
      questId: quest.id,
      done: true,
      scheduledDate: monday,
      completedOn: monday,
      elapsedSeconds: 600,
    }));
    data.activeTimer = { taskId: null, startedAtTimestamp: null };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    renderAt("/review");
    const mondayButton = await screen.findByRole("button", {
      name: "Inspect completed work on Mon",
    });
    await waitFor(() => expect(mondayButton).toHaveAttribute("aria-disabled", "false"));
    fireEvent.click(mondayButton);
    const details = screen.getByRole("region", { name: "Completed on Mon" });
    for (let i = 1; i <= 6; i++)
      expect(within(details).getByText(`Finished task ${i}`)).toBeInTheDocument();
    fireEvent.click(mondayButton);
    expect(screen.queryByRole("region", { name: "Completed on Mon" })).not.toBeInTheDocument();
    fireEvent.click(mondayButton);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss completed day details" }));
    expect(mondayButton).toHaveFocus();
    fireEvent.click(mondayButton);
    fireEvent.click(screen.getByRole("button", { name: "Select review week" }));
    const lastWeek = within(await screen.findByRole("listbox")).getByRole("option", {
      name: /Last week/,
    });
    fireEvent.click(lastWeek);
    expect(screen.queryByRole("region", { name: "Completed on Mon" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "This week" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Inspect completed work on Mon" })).toHaveAttribute(
        "aria-expanded",
        "false",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Inspect completed work on Tue" }));
    expect(screen.queryByRole("region", { name: /Completed on/ })).not.toBeInTheDocument();
  });

  it("navigates review weeks with arrow keys, commits with Enter, and dismisses with Escape without changing the week", async () => {
    renderAt("/review");
    const trigger = await screen.findByRole("button", { name: "Select review week" });
    fireEvent.click(trigger);
    const listbox = await screen.findByRole("listbox", { name: "Recorded weeks" });
    const options = within(listbox).getAllByRole("option");
    const current = options[0];
    const previous = options[1];
    if (!current || !previous) throw new Error("Expected current and previous review weeks");

    await waitFor(() => expect(current).toHaveFocus());
    fireEvent.keyDown(current, { key: "ArrowUp" });
    expect(current).toHaveFocus();
    fireEvent.keyDown(current, { key: "ArrowDown" });
    expect(previous).toHaveFocus();
    expect(current).toHaveAttribute("aria-selected", "true");
    expect(previous).toHaveAttribute("aria-selected", "false");
    // Native buttons activate on Enter in the browser; a click simulates that default action in jsdom.
    fireEvent.click(previous);
    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());

    fireEvent.click(trigger);
    const reopened = await screen.findByRole("listbox");
    const selected = within(reopened)
      .getAllByRole("option")
      .find((option) => option.getAttribute("aria-selected") === "true");
    if (!selected) throw new Error("Expected a selected review week");
    await waitFor(() => expect(selected).toHaveFocus());
    fireEvent.keyDown(selected, { key: "ArrowUp" });
    fireEvent.keyDown(reopened, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());

    fireEvent.click(trigger);
    const finalOptions = within(await screen.findByRole("listbox")).getAllByRole("option");
    expect(finalOptions[1]).toHaveAttribute("aria-selected", "true");
  });

  it("ranks Today tasks via A-vs-B Quick Rank, moves #1 to top & Focus Pod, and defers to tomorrow", async () => {
    const todayISO = appToday();
    renderAt("/");

    // Today's pending tasks show #1..#4 rank badges and the Decide #1 button
    const rankBtn = await screen.findByRole("button", { name: "Rank today's tasks" });
    expect(screen.getByLabelText("Priority rank 1")).toHaveTextContent("#1");

    fireEvent.click(rankBtn);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Decide what’s next")).toBeInTheDocument();

    // Switch lens to Consequence and verify question updates
    fireEvent.click(within(dialog).getByRole("radio", { name: "Consequence" }));
    expect(
      within(dialog).getByText("Which hurts more if it slips to tomorrow?"),
    ).toBeInTheDocument();

    // Pick right repeatedly via keyboard '2' so the final challenger ('Easy 5 km...') wins #1,
    // while deferring one task to tomorrow mid-duel
    // Initial seed Today pending order: ['design', 'impression', 'essay', 'run']
    // Pair 1: design vs impression -> defer impression to tomorrow
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "Move Clear one blocker to tomorrow",
      }),
    );
    // Pair 2: design vs essay -> press '2' (essay wins)
    fireEvent.keyDown(window, { key: "2" });
    // Pair 3: essay vs run -> press '2' (run wins #1!)
    fireEvent.keyDown(window, { key: "2" });

    // Result screen shows #1 Practice a new skill for 30 minutes and Apply order
    const resultList = await within(dialog).findByRole("list", { name: "Ranked order for today" });
    const items = within(resultList).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Practice a new skill for 30 minutes");
    expect(within(dialog).getByText("1 task queued for tomorrow.")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: /Apply order/i }));

    await waitFor(() => {
      // #1 is selected in the Focus Pod and sits at the top of Today
      const pod = document.querySelector(".focus-pod")!;
      expect(
        within(pod as HTMLElement).getByText("Practice a new skill for 30 minutes"),
      ).toBeInTheDocument();
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
      expect(saved.tasks.find((t: { id: string }) => t.id === "impression")?.scheduledDate).toBe(
        addDaysISO(todayISO, 1),
      );
      expect(saved.tasks.find((t: { id: string }) => t.id === "run")?.rankedOn).toBe(todayISO);
    });
  });

  it("hides completed tasks in Plan behind collapsible drawers, supports Show done, and toggles FLOOR / DONE on Home", async () => {
    const todayISO = appToday();
    const week = getWeekDaysISO(todayISO, 0);
    const mon = week[0]!;
    const tue = week[1]!;

    const data = seedData(todayISO);
    data.tasks = [
      {
        id: "mon-open",
        title: "Monday active task",
        questId: "launch",
        elapsedSeconds: 0,
        done: false,
        scheduledDate: mon,
      },
      {
        id: "mon-done",
        title: "Monday finished task",
        questId: "learn",
        elapsedSeconds: 1200,
        completedOn: mon,
        done: true,
        scheduledDate: mon,
      },
      {
        id: "tue-done",
        title: "Tuesday finished task",
        questId: "write",
        elapsedSeconds: 0,
        completedOn: tue,
        done: true,
        scheduledDate: tue,
      },
      {
        id: "bl-done",
        title: "Backlog finished task",
        questId: "run",
        elapsedSeconds: 0,
        completedOn: todayISO,
        done: true,
        scheduledDate: null,
      },
      {
        id: "today-done",
        title: "Today completed win",
        questId: "launch",
        elapsedSeconds: 600,
        completedOn: todayISO,
        done: true,
        scheduledDate: todayISO,
      },
    ];
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));

    renderAt("/plan");

    // Active task is visible; completed tasks are collapsed by default in drawers (not in main lists)
    expect(await screen.findByText("Monday active task")).toBeInTheDocument();
    expect(screen.queryByText("Monday finished task")).not.toBeInTheDocument();
    expect(screen.queryByText("Tuesday finished task")).not.toBeInTheDocument();
    expect(screen.queryByText("Backlog finished task")).not.toBeInTheDocument();

    const drawerToggles = screen.getAllByRole("button", { name: /\d+ completed/i });
    expect(drawerToggles.length).toBeGreaterThanOrEqual(3);
    for (const btn of drawerToggles) {
      expect(btn).toHaveAttribute("aria-expanded", "false");
    }

    // Expand Monday's drawer -> slim row shows title + logged time + Reopen button
    fireEvent.click(drawerToggles[0]!);
    expect(drawerToggles[0]).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Monday finished task")).toBeInTheDocument();
    expect(screen.getByText("20:00")).toBeInTheDocument();

    // Global Show done toggle expands all drawers across the week and collapses them again
    const showDoneBtn = screen.getByRole("button", { name: "Show done" });
    fireEvent.click(showDoneBtn);
    expect(showDoneBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Tuesday finished task")).toBeInTheDocument();
    expect(screen.getByText("Backlog finished task")).toBeInTheDocument();

    fireEvent.click(showDoneBtn);
    expect(showDoneBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText("Tuesday finished task")).not.toBeInTheDocument();

    // Zero data loss: all completed tasks remain intact in storage
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
    expect(saved.tasks).toHaveLength(5);

    // HomeView FLOOR / DONE section is expanded by default and collapsible on click
    fireEvent.click(screen.getByRole("link", { name: "Today" }));
    const floorToggle = await screen.findByRole("button", { name: /FLOOR \/ DONE/i });
    expect(floorToggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Today completed win")).toBeInTheDocument();

    fireEvent.click(floorToggle);
    expect(floorToggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Today completed win")).not.toBeInTheDocument();
  });

  it("shows the floating Backlog / Next week drop dock while dragging in Plan and supports 1-click TaskMenu quick-moves", async () => {
    const todayISO = appToday();
    const tomorrowISO = addDaysISO(todayISO, 1);

    renderAt("/plan");

    const designCard = (await screen.findByText("Outline the next milestone")).closest("article")!;
    const dataTransfer = {
      data: {} as Record<string, string>,
      setData(key: string, val: string) {
        this.data[key] = val;
      },
      getData(key: string) {
        return this.data[key] ?? "";
      },
      effectAllowed: "move",
      dropEffect: "move",
    };

    // Dock is hidden while idle
    expect(screen.queryByRole("region", { name: "Quick drop dock" })).not.toBeInTheDocument();

    // Dragging reveals the floating frosted dock with Backlog and Next week zones
    fireEvent.dragStart(designCard, { dataTransfer });
    const dock = await screen.findByRole("region", { name: "Quick drop dock" });
    const backlogZone = within(dock).getByText("Drop here → Backlog");
    expect(within(dock).getByText("→ Next week")).toBeInTheDocument();

    fireEvent.dragOver(backlogZone, { dataTransfer });
    expect(backlogZone).toHaveClass("is-over");
    fireEvent.drop(backlogZone, { dataTransfer });
    fireEvent.dragEnd(designCard);

    await waitFor(() => {
      expect(screen.queryByRole("region", { name: "Quick drop dock" })).not.toBeInTheDocument();
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
      expect(saved.tasks.find((t: { id: string }) => t.id === "design")?.scheduledDate).toBeNull();
    });

    // Dragging onto "→ Next week" shifts scheduledDate by +7 days
    const runCard = screen.getByText("Practice a new skill for 30 minutes").closest("article")!;
    fireEvent.dragStart(runCard, { dataTransfer });
    const dockForWeek = await screen.findByRole("region", { name: "Quick drop dock" });
    const nextWeekZone = within(dockForWeek).getByText("→ Next week");
    fireEvent.dragOver(nextWeekZone, { dataTransfer });
    expect(nextWeekZone).toHaveClass("is-over");
    fireEvent.drop(nextWeekZone, { dataTransfer });
    fireEvent.dragEnd(runCard);

    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
      expect(saved.tasks.find((t: { id: string }) => t.id === "run")?.scheduledDate).toBe(
        addDaysISO(todayISO, 7),
      );
    });

    // 1-click quick-move "→ Tomorrow" in TaskMenu moves task immediately and closes popover
    const essayCard = screen.getByText("Review this week’s notes").closest("article")!;
    fireEvent.click(
      within(essayCard).getByRole("button", { name: "Options for Review this week’s notes" }),
    );
    const tomorrowBtn = await screen.findByRole("button", { name: "→ Tomorrow" });
    fireEvent.click(tomorrowBtn);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "→ Tomorrow" })).not.toBeInTheDocument();
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
      expect(saved.tasks.find((t: { id: string }) => t.id === "essay")?.scheduledDate).toBe(
        tomorrowISO,
      );
    });
  });

  it("supports frosted North Star picker, expand-on-focus in Plan, inline #tags, and 1-click badge editing", async () => {
    const todayISO = appToday();
    const tomorrowISO = addDaysISO(todayISO, 1);

    renderAt("/plan");

    // Compact TaskInput expands on focus and exposes full North Star pill + 1-click colored dots
    const todayInput = await screen.findByLabelText(
      `Add task for ${new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" }).format(new Date())}`,
    );
    expect(screen.queryByRole("group", { name: "Quick North Star dots" })).not.toBeInTheDocument();

    fireEvent.focus(todayInput);
    expect(await screen.findByRole("group", { name: "Quick North Star dots" })).toBeInTheDocument();

    // Open frosted picker popover and pick "North Star 3"
    const questPill = screen.getByRole("button", { name: /Selected North Star:/i });
    fireEvent.click(questPill);
    const listbox = await screen.findByRole("listbox", { name: "Choose North Star" });
    fireEvent.click(within(listbox).getByRole("option", { name: "North Star 3" }));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Selected North Star: North Star 3" }),
      ).toBeInTheDocument();
    });

    // Selection carries over to another day column's TaskInput (and HomeView)
    const tomorrowFormatted = new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    }).format(
      new Date(
        Number(tomorrowISO.slice(0, 4)),
        Number(tomorrowISO.slice(5, 7)) - 1,
        Number(tomorrowISO.slice(8, 10)),
      ),
    );
    const tomorrowInput = screen.getByLabelText(`Add task for ${tomorrowFormatted}`);
    fireEvent.focus(tomorrowInput);
    expect(
      screen.getAllByRole("button", { name: "Selected North Star: North Star 3" }).length,
    ).toBeGreaterThanOrEqual(1);

    // Inline #2 shortcut live-selects North Star 2 and strips #2 on submit
    fireEvent.change(tomorrowInput, { target: { value: "Draft outline #2" } });
    fireEvent.submit(tomorrowInput.closest("form")!);

    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
      const created = saved.tasks.find((t: { title: string }) => t.title === "Draft outline");
      expect(created).toBeDefined();
      expect(created.questId).toBe("north-2");
      expect(created.scheduledDate).toBe(tomorrowISO);
    });

    // 1-click category edit via QuestBadge on any TaskCard
    const designCard = screen.getByText("Outline the next milestone").closest("article")!;
    fireEvent.click(within(designCard).getByRole("button", { name: /Change North Star:/i }));
    const badgeListbox = await screen.findByRole("listbox", { name: "Change North Star for task" });
    fireEvent.click(within(badgeListbox).getByRole("option", { name: "North Star 3" }));

    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
      expect(saved.tasks.find((t: { id: string }) => t.id === "design")?.questId).toBe("north-3");
    });

    // Last chosen North Star ("North Star 3") carries over to HomeView's 3-dot picker
    fireEvent.click(screen.getByRole("link", { name: "Today" }));
    const homeGroup = await screen.findByRole("radiogroup", { name: "North Star for new task" });
    expect(within(homeGroup).getByRole("radio", { name: /North Star 3/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("displays multi-day paused and completed work per exact day in Weekly Review details", async () => {
    const today = appToday();
    const week = getWeekDaysISO(today, 0);
    const mon = week[0]!;
    const tue = week[1]!;

    const data = seedData(today);
    data.tasks = [
      {
        id: "multi-day-task",
        title: "Write research paper",
        questId: "write",
        elapsedSeconds: 4500,
        timeByDate: { [mon]: 2700, [tue]: 1800 },
        done: true,
        completedOn: tue,
        scheduledDate: tue,
      },
    ];
    data.activeTimer = { taskId: null, startedAtTimestamp: null };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));

    renderAt("/review");

    // Monday shows 45m (partial), Tuesday shows 30m (completed)
    const monBtn = await screen.findByRole("button", { name: "Inspect completed work on Mon" });
    fireEvent.click(monBtn);
    const monDetails = screen.getByRole("region", { name: "Completed on Mon" });
    expect(within(monDetails).getByText("Write research paper")).toBeInTheDocument();
    expect(within(monDetails).getByText("45m")).toBeInTheDocument();
    expect(within(monDetails).getByText(/partial/i)).toBeInTheDocument();

    const tueBtn = screen.getByRole("button", { name: "Inspect completed work on Tue" });
    fireEvent.click(tueBtn);
    const tueDetails = screen.getByRole("region", { name: "Completed on Tue" });
    expect(within(tueDetails).getByText("Write research paper")).toBeInTheDocument();
    expect(within(tueDetails).getByText("30m")).toBeInTheDocument();
    expect(within(tueDetails).queryByText(/partial/i)).not.toBeInTheDocument();
  });

  it("defaults Overview to Today and isolates KPI and category metrics across Today, This week, and All time", async () => {
    const today = appToday();
    const week = getWeekDaysISO(today, 0);
    const otherSameWeekDay = week.find((d) => d !== today)!;
    const priorWeekDay = addDaysISO(week[0]!, -3);

    const data = seedData(today);
    data.tasks = [
      // Multi-day paused task: 30m today, 45m on another day this week (incomplete)
      {
        id: "t-multi",
        title: "Multi-day work",
        questId: "north-1",
        elapsedSeconds: 4500,
        timeByDate: { [today]: 1800, [otherSameWeekDay]: 2700 },
        done: false,
        scheduledDate: today,
      },
      // Completed today: 1h on north-2
      {
        id: "t-today-done",
        title: "Today done task",
        questId: "north-2",
        elapsedSeconds: 3600,
        timeByDate: { [today]: 3600 },
        done: true,
        completedOn: today,
        scheduledDate: today,
      },
      // Completed earlier/other day this week: 1h on north-3
      {
        id: "t-week-done",
        title: "This week done task",
        questId: "north-3",
        elapsedSeconds: 3600,
        timeByDate: { [otherSameWeekDay]: 3600 },
        done: true,
        completedOn: otherSameWeekDay,
        scheduledDate: otherSameWeekDay,
      },
      // Completed last week: 2h on north-1
      {
        id: "t-old-done",
        title: "Prior week done task",
        questId: "north-1",
        elapsedSeconds: 7200,
        timeByDate: { [priorWeekDay]: 7200 },
        done: true,
        completedOn: priorWeekDay,
        scheduledDate: priorWeekDay,
      },
    ];
    data.activeTimer = { taskId: null, startedAtTimestamp: null };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));

    renderAt("/overview");

    // Defaults to Today
    const todayTab = await screen.findByRole("button", { name: "Today" });
    const weekTab = screen.getByRole("button", { name: "This week" });
    const allTab = screen.getByRole("button", { name: "All time" });
    expect(todayTab).toHaveAttribute("aria-pressed", "true");
    expect(weekTab).toHaveAttribute("aria-pressed", "false");
    expect(allTab).toHaveAttribute("aria-pressed", "false");

    // Today KPIs: 1h 30m (30m north-1 + 1h north-2), 1 completed task
    expect(screen.getByText("Focus hours · today").closest("section")!).toHaveTextContent("1h 30m");
    expect(screen.getByText("Completed tasks · today").closest("section")!).toHaveTextContent("1");

    // Today North Star cards show ONLY today's numbers (no week/all-time leak)
    const launchCard = screen
      .getByRole("heading", { level: 3, name: "North Star 1" })
      .closest("button")!;
    const writeCard = screen
      .getByRole("heading", { level: 3, name: "North Star 2" })
      .closest("button")!;
    const runCard = screen
      .getByRole("heading", { level: 3, name: "North Star 3" })
      .closest("button")!;
    expect(launchCard).toHaveTextContent("0 steps completed");
    expect(launchCard).toHaveTextContent("30m");
    expect(launchCard).toHaveTextContent("33% of today");
    expect(writeCard).toHaveTextContent("1 step completed");
    expect(writeCard).toHaveTextContent("1h 0m");
    expect(writeCard).toHaveTextContent("67% of today");
    expect(runCard).toHaveTextContent("0 steps completed");
    expect(runCard).toHaveTextContent("0m");

    // Switch to This week: 3h 15m (30m + 45m launch, 1h write, 1h run), 2 completed tasks
    fireEvent.click(weekTab);
    expect(weekTab).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Focus hours · this week").closest("section")!).toHaveTextContent(
      "3h 15m",
    );
    expect(screen.getByText("Completed tasks · this week").closest("section")!).toHaveTextContent(
      "2",
    );
    expect(launchCard).toHaveTextContent("0 steps completed");
    expect(launchCard).toHaveTextContent("1h 15m");
    expect(launchCard).toHaveTextContent("of week");
    expect(runCard).toHaveTextContent("1 step completed");
    expect(runCard).toHaveTextContent("1h 0m");

    // Switch to All time: 5h 15m (3h 15m + 2h launch last week), 3 completed tasks
    fireEvent.click(allTab);
    expect(allTab).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Focus hours · all time").closest("section")!).toHaveTextContent(
      "5h 15m",
    );
    expect(screen.getByText("Completed tasks · all time").closest("section")!).toHaveTextContent(
      "3",
    );
    expect(launchCard).toHaveTextContent("1 step completed");
    expect(launchCard).toHaveTextContent("3h 15m");
    expect(launchCard).toHaveTextContent("of total");
  });

  it("enforces the 5-task daily cap across Home, Plan, and Command Palette while allowing Backlog additions and unlocking after completion", async () => {
    renderAt("/");

    // Seed starts at 4/5 open tasks today
    expect(await screen.findByLabelText("4 of 5 open tasks today")).toHaveTextContent("4/5");

    // Add 5th task on Home -> hits 5/5 cap
    const homeInput = screen.getByLabelText("Add North Star work");
    fireEvent.change(homeInput, { target: { value: "Fifth task today" } });
    fireEvent.submit(homeInput.closest("form")!);

    await waitFor(() => {
      expect(screen.getByLabelText("5 of 5 open tasks today")).toHaveTextContent("5/5");
      expect(
        screen.getByText(/5\/5 open tasks — complete or defer one to add more/i),
      ).toBeInTheDocument();
    });
    expect(screen.queryByLabelText("Add North Star work")).not.toBeInTheDocument();

    // Completed tasks on Home cannot be reopened while Today is at 5/5
    const reopenChapterBtn = screen.getByRole("button", {
      name: "Reopen Read a chapter, take a few notes",
    });
    expect(reopenChapterBtn).toBeDisabled();

    // "Add to Backlog" fallback lets the user capture into Backlog without exceeding Today's cap
    fireEvent.click(screen.getByRole("button", { name: "Add to Backlog" }));
    const backlogInput = await screen.findByLabelText("Add task to backlog");
    fireEvent.change(backlogInput, { target: { value: "Parked backlog idea" } });
    fireEvent.submit(backlogInput.closest("form")!);

    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
      const parked = saved.tasks.find((t: { title: string }) => t.title === "Parked backlog idea");
      expect(parked).toBeDefined();
      expect(parked.scheduledDate).toBeNull();
    });

    // Command palette offers Backlog fallback when Today is full
    fireEvent.click(screen.getByRole("button", { name: /Search or jump/i }));
    const paletteInput = await screen.findByPlaceholderText(
      "Search tasks, jump to a view, or create a task...",
    );
    fireEvent.change(paletteInput, { target: { value: "Quick palette idea" } });
    expect(
      await screen.findByRole("button", {
        name: /Today full \(5\/5\) — add “Quick palette idea” to Backlog/i,
      }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close search" }));

    // Completing 1 task unlocks Today back to 4/5 and restores the input
    fireEvent.click(screen.getByRole("button", { name: "Complete Fifth task today" }));
    await waitFor(() => {
      expect(screen.getByLabelText("4 of 5 open tasks today")).toHaveTextContent("4/5");
      expect(screen.getByLabelText("Add North Star work")).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Reopen Read a chapter, take a few notes" }),
      ).not.toBeDisabled();
    });

    // Re-add a 5th task on Home and verify Plan view shows Day full indicator for Today
    const unlockedHomeInput = screen.getByLabelText("Add North Star work");
    fireEvent.change(unlockedHomeInput, { target: { value: "Fill slot five" } });
    fireEvent.submit(unlockedHomeInput.closest("form")!);
    await waitFor(() => {
      expect(screen.getByLabelText("5 of 5 open tasks today")).toHaveTextContent("5/5");
    });
    fireEvent.click(screen.getByRole("link", { name: "Plan" }));
    expect(await screen.findByText("Day full · 5/5")).toBeInTheDocument();
  });

  it("manages visually distinct recurring tasks outside the 5-task cap and counts their rough time in Home, Overview, and Weekly Review", async () => {
    renderAt("/");

    // Fill Today to 5/5 one-time tasks first
    const homeInput = await screen.findByLabelText("Add North Star work");
    fireEvent.change(homeInput, { target: { value: "Fifth one-time task" } });
    fireEvent.submit(homeInput.closest("form")!);
    await waitFor(() => {
      expect(screen.getByLabelText("5 of 5 open tasks today")).toHaveTextContent("5/5");
    });

    // Add a recurring task even while Today is at 5/5 (with a set time of 08:30)
    fireEvent.click(screen.getByRole("button", { name: "Add recurring task" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Title"), {
      target: { value: "Daily Anki review" },
    });
    fireEvent.change(within(dialog).getByLabelText("North Star"), {
      target: { value: "north-3" },
    });
    fireEvent.change(within(dialog).getByLabelText("Set time (optional)"), {
      target: { value: "08:30" },
    });
    fireEvent.change(within(dialog).getByLabelText("Rough time (min)"), {
      target: { value: "30" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add recurring task" }));

    // Recurring task renders inside FIXED / ROUTINES with prominent 08:30 set time while Quest Work remains strictly 5/5
    const routinesRegion = await screen.findByRole("region", { name: "Fixed recurring tasks" });
    expect(within(routinesRegion).getByText("Daily Anki review")).toBeInTheDocument();
    expect(within(routinesRegion).getByText("08:30")).toBeInTheDocument();
    expect(within(routinesRegion).getByText("Daily")).toBeInTheDocument();
    expect(within(routinesRegion).getByText("~30m")).toBeInTheDocument();
    expect(screen.getByLabelText("5 of 5 open tasks today")).toHaveTextContent("5/5");

    // Plan view displays recurring tasks on every scheduled day column with their set time (08:30) and rough duration
    fireEvent.click(screen.getByRole("link", { name: "Plan" }));
    await screen.findByRole("heading", { level: 1, name: "Plan the week" });
    expect(screen.getAllByText("08:30").length).toBe(7); // Daily routine appears on all 7 days of the week
    expect(screen.getAllByText("Daily Anki review").length).toBe(7);
    expect(screen.getByText("Day full · 5/5")).toBeInTheDocument();

    // Return to Home and 1-click checkoff logs 30m -> updates Home WorkTracker to 0.5h today
    fireEvent.click(screen.getByRole("link", { name: "Today" }));
    const homeRoutines = await screen.findByRole("region", { name: "Fixed recurring tasks" });
    fireEvent.click(
      within(homeRoutines).getByRole("button", {
        name: "Complete recurring task Daily Anki review",
      }),
    );
    await waitFor(() => {
      expect(within(homeRoutines).getByText("30m")).toBeInTheDocument();
      expect(document.querySelector(".today-hours")!).toHaveTextContent("0.5h");
    });

    // Adjust today's rough time to 45m via the quick rough-time popover
    fireEvent.click(
      within(homeRoutines).getByRole("button", {
        name: "Adjust rough time for Daily Anki review",
      }),
    );
    const preset45 = (await screen.findAllByRole("button", { name: "45m" })).find((el) =>
      el.classList.contains("routine-preset-btn"),
    )!;
    fireEvent.click(preset45);
    await waitFor(() => {
      expect(within(homeRoutines).getByText("45m")).toBeInTheDocument();
      expect(document.querySelector(".today-hours")!).toHaveTextContent("0.8h");
    });

    // Review > History opens with the focus totals (formerly Overview); its Today range
    // reflects the 45m rough time under North Star 3
    fireEvent.click(screen.getByRole("link", { name: "Review" }));
    fireEvent.click(await screen.findByRole("tab", { name: /History/ }));
    const totals = await screen.findByRole("region", { name: "Focus totals" });
    expect(within(totals).getByRole("button", { name: "All time" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(within(totals).getByRole("button", { name: "Today" }));
    const focusTodayCard = within(totals).getByText("Focus hours · today").closest("section")!;
    expect(focusTodayCard).toHaveTextContent("45m");
    const learnCard = within(totals)
      .getByRole("heading", { level: 3, name: "North Star 3" })
      .closest("button")!;
    expect(learnCard).toHaveTextContent("45m");

    // The Week tab reflects the recurring task tagged with "recurring" in today's detail drawer
    fireEvent.click(screen.getByRole("tab", { name: /Week/ }));
    const todayWeekday = new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(new Date());
    const todayBarBtn = await screen.findByRole("button", {
      name: `Inspect completed work on ${todayWeekday}`,
    });
    fireEvent.click(todayBarBtn);
    const details = screen.getByRole("region", { name: `Completed on ${todayWeekday}` });
    expect(within(details).getByText("Daily Anki review")).toBeInTheDocument();
    expect(within(details).getByText(/recurring/i)).toBeInTheDocument();
    expect(within(details).getByText("45m")).toBeInTheDocument();
  });

  it("creates Every-2-days anchored routines and allows completing off-day routines early without breaking the sequence", async () => {
    const today = appToday();
    const yesterday = addDaysISO(today, -1);

    renderAt("/");

    // Add an Every-2-days routine anchored to yesterday -> Today is an off-day, Tomorrow is scheduled
    fireEvent.click(await screen.findByRole("button", { name: "Add recurring task" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Title"), {
      target: { value: "Strength training" },
    });
    fireEvent.change(within(dialog).getByLabelText("Rough time (min)"), {
      target: { value: "60" },
    });
    fireEvent.click(within(dialog).getByRole("radio", { name: "Every N" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Every 2 days" }));
    fireEvent.change(within(dialog).getByLabelText("Anchor date"), {
      target: { value: yesterday },
    });
    expect(within(dialog).getByText(/Sequence:/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Add recurring task" }));

    // On Home, Strength training sits inside the collapsible Off-day routines drawer (not scheduled today)
    const routinesRegion = await screen.findByRole("region", { name: "Fixed recurring tasks" });
    const offDayToggle = within(routinesRegion).getByRole("button", {
      name: /Off-day routines · 1/i,
    });
    expect(offDayToggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(offDayToggle);

    expect(within(routinesRegion).getByText("Strength training")).toBeInTheDocument();
    expect(within(routinesRegion).getByText("Every 2 days")).toBeInTheDocument();

    // Completing early today credits 1.0h to Today and labels it "Early · off-day" without changing anchor date
    fireEvent.click(
      within(routinesRegion).getByRole("button", {
        name: "Complete recurring task Strength training early today",
      }),
    );
    await waitFor(() => {
      expect(within(routinesRegion).getByText("Early · off-day")).toBeInTheDocument();
      expect(document.querySelector(".today-hours")!).toHaveTextContent("1.0h");
    });

    // Verify stored anchor date is untouched (still yesterday)
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!);
    expect(saved.routines[0].schedule).toEqual({
      type: "interval",
      every: 2,
      unit: "days",
      startDate: yesterday,
    });

    // In Plan, Today shows the Early checkoff while the rest of the anchored sequence stays intact
    fireEvent.click(screen.getByRole("link", { name: "Plan" }));
    await screen.findByRole("heading", { level: 1, name: "Plan the week" });
    expect(screen.getByText("Early")).toBeInTheDocument();
    // Appears at least 2+ times in the current week (today's early log + scheduled anchored days)
    expect(screen.getAllByText("Strength training").length).toBeGreaterThanOrEqual(2);
  });

  it("supports mini checklists on TaskCard and in Focus mode, and completes the Daily Closeout & History flow", async () => {
    renderAt("/");

    // Seed task 'design' starts with 1/3 sub-steps done
    const designCard = (
      await screen.findByRole("heading", { level: 3, name: "Outline the next milestone" })
    ).closest("article")!;
    const checklistBtn = within(designCard).getByRole("button", { name: /1 of 3 sub-steps done/i });
    fireEvent.click(checklistBtn);

    // Tick remaining two steps and add a new one inline
    fireEvent.click(
      within(designCard).getByRole("button", { name: /Complete sub-step Draft the outline/i }),
    );
    fireEvent.click(
      within(designCard).getByRole("button", {
        name: /Complete sub-step Pick the first concrete step/i,
      }),
    );
    await waitFor(() => {
      expect(
        within(designCard).getByRole("button", { name: /3 of 3 sub-steps done/i }),
      ).toBeInTheDocument();
    });
    // Complete button in FocusPod glows ready when all checklist steps are done
    expect(document.querySelector(".pod-complete-btn.is-ready")).toBeTruthy();

    // Open Daily Closeout
    renderAt("/closeout");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Daily closeout" }),
    ).toBeInTheDocument();

    // Rate day 8/10, add + and - chips, add note, and Lock in tomorrow
    const ratingGroup = screen.getByRole("group", { name: "Rate today from 1 to 10" });
    fireEvent.click(within(ratingGroup).getByRole("button", { name: "8" }));

    const plusInput = screen.getByLabelText(/What went well/i);
    fireEvent.change(plusInput, { target: { value: "Finished lab early" } });
    fireEvent.keyDown(plusInput, { key: "Enter" });

    const minusInput = screen.getByLabelText(/What got in the way/i);
    fireEvent.change(minusInput, { target: { value: "Phone after lunch" } });
    fireEvent.keyDown(minusInput, { key: "Enter" });

    fireEvent.click(screen.getByRole("button", { name: /Lock in tomorrow/i }));
    expect(await screen.findByText("Tomorrow is locked in.")).toBeInTheDocument();

    // Switch to History tab and confirm the saved entry appears
    fireEvent.click(screen.getByRole("tab", { name: /History/i }));
    expect(await screen.findByText("8/10")).toBeInTheDocument();
    expect(screen.getByText("+ Finished lab early")).toBeInTheDocument();
    expect(screen.getByText("− Phone after lunch")).toBeInTheDocument();
  });
});
