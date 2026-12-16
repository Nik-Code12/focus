import { createFileRoute } from "@tanstack/react-router";
import { HomeView } from "@/components/quest-workspace";
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Today · Focus" },
      {
        name: "description",
        content:
          "Your North Star tasks, daily progress, and a calm space to focus on the next meaningful thing.",
      },
      { property: "og:title", content: "Today · Focus" },
      {
        property: "og:description",
        content:
          "Your North Star tasks, daily progress, and a calm space to focus on the next meaningful thing.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HomeView,
});
