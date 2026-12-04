const { app, BrowserWindow, shell } = require("electron");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const distDir = path.join(projectRoot, "dist");
const fallbackPublicDir = path.join(projectRoot, ".output", "public");
const iconPath = path.join(projectRoot, "public", "focus-icon.ico");
const dataDir = path.join(projectRoot, "data");
const backupDir = path.join(dataDir, "backups");
const dataFile = path.join(dataDir, "focus-data.json");
const MAX_DATA_BODY_BYTES = 10 * 1024 * 1024; // 10 MB

if (process.platform === "win32") {
  app.setAppUserModelId("com.focus.desktop");
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
};

function localDateISO(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function handleDataApi(req, res) {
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

    req.on("data", (chunk) => {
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

  res.statusCode = 405;
  res.end(JSON.stringify({ ok: false, error: "Method not allowed" }));
}

function resolveStaticFile(urlPath) {
  const cleanPath = decodeURIComponent(urlPath.split("?")[0] || "/");
  const relativePath = cleanPath === "/" ? "index.html" : cleanPath.replace(/^\/+/, "");
  const roots = [distDir, fallbackPublicDir];

  for (const root of roots) {
    const candidate = path.resolve(root, relativePath);
    if (!candidate.startsWith(path.resolve(root))) continue;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }

  // SPA fallback to dist/index.html for routes (/plan, /focus, /quests)
  const indexHtml = path.join(distDir, "index.html");
  if (fs.existsSync(indexHtml)) return indexHtml;
  return null;
}

function startEmbeddedServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = req.url || "/";
      if (reqUrl.startsWith("/api/data")) {
        handleDataApi(req, res);
        return;
      }

      const filePath = resolveStaticFile(reqUrl);
      if (!filePath) {
        res.statusCode = 404;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.end("Focus production bundle not found. Run `npm run build` first.");
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      res.statusCode = 200;
      res.setHeader("Content-Type", MIME_TYPES[ext] || "application/octet-stream");
      fs.createReadStream(filePath).pipe(res);
    });

    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({ server, port: address.port });
    });
  });
}

let mainWindow = null;
let embeddedServer = null;

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    const { server, port } = await startEmbeddedServer();
    embeddedServer = server;

    mainWindow = new BrowserWindow({
      width: 1360,
      height: 880,
      minWidth: 520,
      minHeight: 560,
      title: "Focus",
      icon: iconPath,
      backgroundColor: "#f1f4f9",
      autoHideMenuBar: true,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    mainWindow.setMenuBarVisibility(false);

    mainWindow.once("ready-to-show", () => {
      mainWindow.show();
    });

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith("http://") || url.startsWith("https://")) {
        shell.openExternal(url);
      }
      return { action: "deny" };
    });

    await mainWindow.loadURL(`http://127.0.0.1:${port}/`);

    if (process.env.FOCUS_SMOKE_TEST === "1") {
      setTimeout(() => {
        app.quit();
      }, 1500);
    }
  });

  app.on("window-all-closed", () => {
    if (embeddedServer) {
      embeddedServer.close();
    }
    app.quit();
  });
}
