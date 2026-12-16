import { createFileRoute } from "@tanstack/react-router";
import {
  REVIEW_TAB_PARAMS,
  ReviewView,
  reviewTabFromParam,
  type ReviewTabParam,
} from "@/components/ReviewView";

/** `?tab=closeout|week|history` picks the open tab, so links and redirects land on the right one. */
type ReviewSearch = { tab?: ReviewTabParam };

export const Route = createFileRoute("/review")({
  head: () => ({
    meta: [
      { title: "Review & Closeout · Focus" },
      {
        name: "description",
        content:
          "Close out today in 90 seconds, browse your review history, and track weekly progress across your North Stars.",
      },
      { property: "og:title", content: "Review & Closeout · Focus" },
      {
        property: "og:description",
        content:
          "Close out today in 90 seconds, browse your review history, and track weekly progress across your North Stars.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): ReviewSearch => {
    const tab = reviewTabFromParam(search["tab"]);
    return tab ? { tab: REVIEW_TAB_PARAMS[tab] } : {};
  },
  component: ReviewRoute,
});

function ReviewRoute() {
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <ReviewView
      tab={reviewTabFromParam(tab) ?? "today"}
      onTabChange={(next) =>
        void navigate({ search: { tab: REVIEW_TAB_PARAMS[next] }, replace: true })
      }
    />
  );
}
