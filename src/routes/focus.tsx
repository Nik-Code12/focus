import { createFileRoute } from "@tanstack/react-router";
import { FocusView } from "@/components/quest-workspace";
export const Route = createFileRoute("/focus")({
  head: () => ({
    meta: [
      { title: "Focus timer · Focus" },
      {
        name: "description",
        content: "A single task, a live stopwatch, and a quiet space for your full attention.",
      },
      { property: "og:title", content: "Focus timer · Focus" },
      {
        property: "og:description",
        content: "A single task, a live stopwatch, and a quiet space for your full attention.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: FocusView,
});
