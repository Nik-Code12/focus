import { createFileRoute } from "@tanstack/react-router";
import { QuestsView } from "@/components/quest-workspace";
export const Route = createFileRoute("/quests")({
  head: () => ({
    meta: [
      { title: "North Stars · Focus" },
      {
        name: "description",
        content: "Your three North Stars and every task moving them forward.",
      },
      { property: "og:title", content: "North Stars · Focus" },
      {
        property: "og:description",
        content: "Your three North Stars and every task moving them forward.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: QuestsView,
});
