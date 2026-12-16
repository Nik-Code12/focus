import type { IncomingMessage, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";

import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, type PluginOption } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";

type DataApiHandler = (req: IncomingMessage, res: ServerResponse) => void;

// Same `/api/data` handler as the Electron app (backups, request checks), shared from electron/.
const require = createRequire(import.meta.url);
const { createDataApi } = require("./electron/data-api.cjs") as {
  createDataApi: (options: { dataDir: string }) => DataApiHandler;
};
const { prepareDataDir } = require("./electron/data-dir.cjs") as {
  prepareDataDir: (options: { legacyDir: string; move: boolean }) => { dataDir: string };
};

function handleDataApi(req: IncomingMessage, res: ServerResponse) {
  // The same folder as the desktop app (FOCUS_DATA_DIR, else %APPDATA%\Focus\data). The dev
  // server never moves data out of the old data/ folder; until the app has, it uses that one.
  const { dataDir } = prepareDataDir({
    legacyDir: path.resolve(process.cwd(), "data"),
    move: false,
  });
  createDataApi({ dataDir })(req, res);
}

function focusLocalDiskPlugin(): PluginOption {
  return {
    name: "focus-local-disk-persistence",
    configureServer(server) {
      server.middlewares.use("/api/data", handleDataApi);
    },
    configurePreviewServer(server) {
      server.middlewares.use("/api/data", handleDataApi);
    },
  };
}

export default defineConfig(({ command }) => {
  const plugins: PluginOption[] = [
    tailwindcss(),
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    tanstackStart({
      server: { entry: "server" },
    }),
  ];

  if (command === "build") {
    plugins.push(nitro({ defaultPreset: "cloudflare-module" }));
  }

  plugins.push(viteReact(), focusLocalDiskPlugin());

  return {
    server: {
      host: "127.0.0.1",
      port: 8080,
    },
    resolve: {
      alias: {
        "@": path.resolve(process.cwd(), "src"),
      },
      dedupe: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "@tanstack/react-query",
        "@tanstack/query-core",
      ],
    },
    plugins,
  };
});
