import { createFileRoute } from "@tanstack/react-router";
import { PlanView } from "@/components/quest-workspace";
export const Route = createFileRoute("/plan")({
  head: () => ({
    meta: [
      { title: "Weekly plan · Focus" },
      {
        name: "description",
        content: "Give meaningful work a place in your week with a clear weekly quest plan.",
      },
      { property: "og:title", content: "Weekly plan · Focus" },
      {
        property: "og:description",
        content: "Give meaningful work a place in your week with a clear weekly quest plan.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PlanView,
});
