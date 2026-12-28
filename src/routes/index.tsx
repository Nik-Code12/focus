import { createFileRoute } from "@tanstack/react-router";
import { FocusApp } from "@/components/app";

const description = "Open it, know exactly what to do now, and do it.";
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Focus" },
      { name: "description", content: description },
      { property: "og:title", content: "Focus" },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: FocusApp,
});
