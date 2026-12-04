import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";

import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, type PluginOption } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";

const MAX_DATA_BODY_BYTES = 10 * 1024 * 1024; // 10 MB

function localDateISO(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function handleDataApi(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const dataDir = path.resolve(process.cwd(), "data");
  const backupDir = path.join(dataDir, "backups");
  const dataFile = path.join(dataDir, "focus-data.json");

  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") {
    try {
      if (!fs.existsSync(dataFile)) {
        res.statusCode = 200;
        res.end(JSON.stringify({ exists: false, data: null }));
        return;
      }
      const raw = fs.readFileSync(dataFile, "utf-8");
      const parsed = JSON.parse(raw);
      res.statusCode = 200;
      res.end(JSON.stringify({ exists: true, data: parsed }));
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ ok: false, error: String(err) }));
    }
    return;
  }

  if (req.method === "POST") {
    let body = "";
    let bytes = 0;
    let aborted = false;

    req.on("data", (chunk: Buffer | string) => {
      if (aborted) return;
      bytes += typeof chunk === "string" ? Buffer.byteLength(chunk) : chunk.length;
      if (bytes > MAX_DATA_BODY_BYTES) {
        aborted = true;
        res.statusCode = 413;
        res.end(JSON.stringify({ ok: false, error: "Payload too large" }));
        req.destroy();
        return;
      }
      body += chunk.toString();
    });

    req.on("end", () => {
      if (aborted) return;
      try {
        const parsed = JSON.parse(body || "{}");
        const payload = parsed?.data && parsed.data.version ? parsed.data : parsed;
        if (
          !payload ||
          typeof payload !== "object" ||
          !Array.isArray(payload.tasks) ||
          !Array.isArray(payload.quests)
        ) {
          res.statusCode = 400;
          res.end(JSON.stringify({ ok: false, error: "Invalid Focus data payload" }));
          return;
        }

        fs.mkdirSync(backupDir, { recursive: true });
        const serialized = JSON.stringify(payload, null, 2);

        const tmpFile = `${dataFile}.tmp`;
        fs.writeFileSync(tmpFile, serialized, "utf-8");
        fs.renameSync(tmpFile, dataFile);

        const today = localDateISO();
        const backupFile = path.join(backupDir, `focus-backup-${today}.json`);
        const tmpBackup = `${backupFile}.tmp`;
        fs.writeFileSync(tmpBackup, serialized, "utf-8");
        fs.renameSync(tmpBackup, backupFile);

        res.statusCode = 200;
        res.end(
          JSON.stringify({
            ok: true,
            file: "data/focus-data.json",
            backup: `data/backups/focus-backup-${today}.json`,
          }),
        );
      } catch (err) {
        res.statusCode = 500;
        res.end(JSON.stringify({ ok: false, error: String(err) }));
      }
    });
    return;
  }

  next();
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
