import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { QuestProvider } from "@/components/quest-state";
import { buildHistoryTrend } from "@/lib/history-trend";
import {
  addDaysISO,
  DEFAULT_DAY_START_HOUR,
  focusDayISO,
  initialQuests,
  type DailyReviewEntry,
  type QuestData,
} from "@/lib/quest-model";
import { STORAGE_KEY } from "@/lib/store";
import { Route as ReviewRouteDef } from "@/routes/review";

function review(score: number | null, rating?: number): DailyReviewEntry {
  return {
    plus: [],
    minus: [],
    updatedAt: "2026-12-01T20:00:00.000Z",
    ...(rating === undefined ? {} : { rating }),
    ...(score === null
      ? {}
      : {
          snapshot: {
            plannedCount: 3,
            completedCount: 2,
            focusSeconds: 3600,
            floorSeconds: 3 * 3600,
            score,
            byNorthStar: {},
          },
        }),
  };
}

describe("buildHistoryTrend", () => {
  const end = "2026-12-16";

  it("places each closeout on its own calendar day and breaks the line at missing days", () => {
    const trend = buildHistoryTrend(
      {
        "2026-12-10": review(40, 5),
        "2026-12-11": review(60, 6),
        // 12th: no closeout
        "2026-12-13": review(80),
        "2026-12-14": review(70, 7),
        "2026-11-01": review(99, 9), // older than 30 days: not shown
      },
      end,
    );
    expect(trend.startISO).toBe("2026-11-17");
    expect(trend.points.map((p) => [p.dateISO, p.day])).toEqual([
      ["2026-12-10", 23],
      ["2026-12-11", 24],
      ["2026-12-13", 26],
      ["2026-12-14", 27],
    ]);
    expect(trend.scoreRuns.map((r) => r.map((p) => p.dateISO))).toEqual([
      ["2026-12-10", "2026-12-11"],
      ["2026-12-13", "2026-12-14"],
    ]);
    // The 13th has no rating, so the rating line breaks there too.
    expect(trend.ratingRuns.map((r) => r.map((p) => p.dateISO))).toEqual([
      ["2026-12-10", "2026-12-11"],
      ["2026-12-14"],
    ]);
  });

  it("does not draw a reflection saved without a scorecard as a score of 0", () => {
    const trend = buildHistoryTrend({ "2026-12-15": review(null, 8) }, end);
    expect(trend.points).toEqual([{ dateISO: "2026-12-15", day: 28, score: null, rating: 8 }]);
    expect(trend.scoreRuns).toEqual([]);
  });

  it("labels every 7th day back from the last one", () => {
    expect(buildHistoryTrend({}, end).ticks.map((t) => t.dateISO)).toEqual([
      "2026-11-18",
      "2026-11-25",
      "2026-12-02",
      "2026-12-09",
      "2026-12-16",
    ]);
  });
});

describe("History chart", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  function renderHistory(dailyReviews: Record<string, DailyReviewEntry>) {
    const data: QuestData = {
      version: 5,
      quests: initialQuests.map((q) => ({ ...q })),
      tasks: [],
      activeTimer: { taskId: null, startedAtTimestamp: null },
      weeklyFloorGoal: 20,
      dailyFloorGoal: 3,
      dailyReviews,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    const rootRoute = createRootRoute({
      component: () => (
        <QuestProvider>
          <Outlet />
        </QuestProvider>
      ),
    });
    const routeTree = rootRoute.addChildren([
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/review",
        validateSearch: ReviewRouteDef.options.validateSearch!,
        component: ReviewRouteDef.options.component!,
      }),
    ]);
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/review?tab=history"] }),
    });
    render(<RouterProvider router={router} />);
  }

  it("draws round HTML dots on a date axis, with one line per run of days", async () => {
    const today = focusDayISO(Date.now(), DEFAULT_DAY_START_HOUR);
    renderHistory({
      [addDaysISO(today, -5)]: review(40, 5),
      [addDaysISO(today, -4)]: review(60, 6),
      [addDaysISO(today, -2)]: review(80, 8),
      [addDaysISO(today, -1)]: review(70, 7),
    });
    const plot = await screen.findByRole("img", { name: /last 30 days: 4 scored closeouts/ });
    // Dots are HTML, not SVG circles, so the stretched SVG can't turn them into ovals.
    expect(plot.querySelectorAll("circle")).toHaveLength(0);
    expect(plot.querySelectorAll(".history-dot.is-score")).toHaveLength(4);
    expect(plot.querySelectorAll(".history-dot.is-rating")).toHaveLength(4);
    // The missing day splits each line in two.
    expect(plot.querySelectorAll("polyline.history-line-score")).toHaveLength(2);
    expect(plot.querySelectorAll("polyline.history-line-rating")).toHaveLength(2);
    // Later days sit further right.
    const lefts = [...plot.querySelectorAll<HTMLElement>(".history-dot.is-score")].map((d) =>
      parseFloat(d.style.left),
    );
    expect(lefts).toEqual([...lefts].sort((a, b) => a - b));
    expect(lefts[2]! - lefts[1]!).toBeCloseTo(2 * (lefts[1]! - lefts[0]!), 5);
    const axis = document.querySelector(".history-chart-axis");
    expect(axis?.lastElementChild).toHaveTextContent("Today");
    expect(axis?.children).toHaveLength(5);
  });

  it("says so when no closeout falls in the last 30 days", async () => {
    renderHistory({ "2020-01-01": review(50, 5) });
    expect(await screen.findByText("No closeouts in the last 30 days")).toBeInTheDocument();
  });
});
