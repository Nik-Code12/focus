import { QueryClient } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { QuestProvider } from "@/components/quest-state";
import { WorkspaceHeader } from "@/components/quest-workspace";
import { Route as ReviewRouteDef } from "@/routes/review";
import { routeTree } from "@/routeTree.gen";

describe("old addresses keep working", () => {
  it("redirects /overview to Review > History", async () => {
    const router = createRouter({
      routeTree,
      context: { queryClient: new QueryClient() },
      history: createMemoryHistory({ initialEntries: ["/overview"] }),
    });
    await router.load();
    expect(router.state.location.pathname).toBe("/review");
    expect(router.state.location.search).toEqual({ tab: "history" });
  });
});

describe("Review tabs in the address", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  // The real /review route (search validation + component) under a minimal root.
  function renderReview(path: string) {
    const rootRoute = createRootRoute({
      component: () => (
        <QuestProvider>
          <WorkspaceHeader />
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
      history: createMemoryHistory({ initialEntries: [path] }),
    });
    render(<RouterProvider router={router} />);
    return router;
  }

  it("opens the tab named in the address and records tab changes there", async () => {
    const router = renderReview("/review?tab=week");
    expect(await screen.findByRole("tab", { name: /Week/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("heading", { level: 1, name: "Weekly review" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /History/ }));
    await waitFor(() => expect(router.state.location.search).toEqual({ tab: "history" }));
    expect(await screen.findByRole("region", { name: "Focus totals" })).toBeInTheDocument();
  });

  it.each(["/review", "/review?tab=bogus"])("opens the closeout for %s", async (path) => {
    renderReview(path);
    expect(await screen.findByRole("tab", { name: "Closeout" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("heading", { level: 1, name: "Daily closeout" })).toBeInTheDocument();
  });
});
