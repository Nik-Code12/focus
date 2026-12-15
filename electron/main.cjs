const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  globalShortcut,
  ipcMain,
  nativeImage,
  screen,
  shell,
} = require("electron");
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
const desktopSettingsFile = path.join(dataDir, "desktop-settings.json");
const MAX_DATA_BODY_BYTES = 10 * 1024 * 1024; // 10 MB
const QUICK_CAPTURE_HOTKEY = "CommandOrControl+Shift+Space";
const QUICK_CAPTURE_LABEL = "Ctrl+Shift+Space";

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

function loadDesktopSettings() {
  const defaults = {
    launchAtLogin: false,
    trayEnabled: true,
    hotkey: QUICK_CAPTURE_LABEL,
  };
  try {
    if (!fs.existsSync(desktopSettingsFile)) return defaults;
    const raw = JSON.parse(fs.readFileSync(desktopSettingsFile, "utf-8"));
    return {
      launchAtLogin: Boolean(raw?.launchAtLogin),
      trayEnabled: raw?.trayEnabled === undefined ? true : Boolean(raw.trayEnabled),
      hotkey: QUICK_CAPTURE_LABEL,
    };
  } catch {
    return defaults;
  }
}

function saveDesktopSettings(next) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(
      desktopSettingsFile,
      JSON.stringify({ launchAtLogin: next.launchAtLogin, trayEnabled: next.trayEnabled }, null, 2),
      "utf-8",
    );
  } catch {
    /* ignore disk errors */
  }
}

function applyLoginItem(openAtLogin) {
  try {
    if (process.platform === "win32" || process.platform === "darwin") {
      app.setLoginItemSettings({
        openAtLogin: Boolean(openAtLogin),
        path: process.execPath,
        args: [projectRoot, "--background"],
      });
    }
  } catch {
    /* ignore if OS rejects login item registration */
  }
}

function readFallbackQuickCaptureMeta() {
  try {
    if (!fs.existsSync(dataFile)) {
      return {
        northStars: [
          { id: "north-1", name: "North Star 1", color: "violet" },
          { id: "north-2", name: "North Star 2", color: "teal" },
          { id: "north-3", name: "North Star 3", color: "green" },
        ],
        todayFull: false,
      };
    }
    const parsed = JSON.parse(fs.readFileSync(dataFile, "utf-8"));
    const northStars = Array.isArray(parsed?.quests)
      ? parsed.quests
          .filter((q) => q && !q.archived)
          .slice(0, 3)
          .map((q) => ({ id: q.id, name: q.name, color: q.color || "glacier" }))
      : [];
    const today = localDateISO();
    const todayOpen = Array.isArray(parsed?.tasks)
      ? parsed.tasks.filter((t) => t && !t.done && t.scheduledDate === today).length
      : 0;
    return { northStars, todayFull: todayOpen >= 5 };
  } catch {
    return { northStars: [], todayFull: false };
  }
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
let captureWindow = null;
let tray = null;
let embeddedServer = null;
let isQuitting = false;
let desktopSettings = loadDesktopSettings();
let quickCaptureMeta = readFallbackQuickCaptureMeta();

function showMainWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createCaptureWindow() {
  if (captureWindow && !captureWindow.isDestroyed()) return captureWindow;
  captureWindow = new BrowserWindow({
    width: 560,
    height: 162,
    frame: false,
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "quick-capture-preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  captureWindow.on("blur", () => {
    if (captureWindow && !captureWindow.isDestroyed()) {
      captureWindow.hide();
    }
  });

  captureWindow.loadFile(path.join(__dirname, "quick-capture.html"));
  return captureWindow;
}

function toggleQuickCapture() {
  const win = createCaptureWindow();
  if (win.isVisible()) {
    win.hide();
    return;
  }

  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  const { x, y, width, height } = display.workArea;
  const winBounds = win.getBounds();
  const targetX = Math.round(x + (width - winBounds.width) / 2);
  const targetY = Math.round(y + Math.max(64, height * 0.22));
  win.setPosition(targetX, targetY, false);

  const sendInit = () => {
    win.webContents.send("quick-capture:init", quickCaptureMeta);
    win.show();
    win.focus();
  };

  if (win.webContents.isLoading()) {
    win.webContents.once("did-finish-load", sendInit);
  } else {
    sendInit();
  }
}

function rebuildTrayMenu() {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    { label: "Open Focus", click: () => showMainWindow() },
    { label: `Quick capture (${QUICK_CAPTURE_LABEL})`, click: () => toggleQuickCapture() },
    { type: "separator" },
    {
      label: "Start in background at login",
      type: "checkbox",
      checked: desktopSettings.launchAtLogin,
      click: (item) => {
        desktopSettings = { ...desktopSettings, launchAtLogin: item.checked };
        saveDesktopSettings(desktopSettings);
        applyLoginItem(desktopSettings.launchAtLogin);
        rebuildTrayMenu();
      },
    },
    { type: "separator" },
    {
      label: "Quit Focus",
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function setupTray() {
  if (tray) return;
  try {
    const img = nativeImage.createFromPath(iconPath);
    tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img);
    tray.setToolTip(`Focus · ${QUICK_CAPTURE_LABEL} to capture`);
    tray.on("click", () => showMainWindow());
    rebuildTrayMenu();
  } catch {
    tray = null;
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    showMainWindow();
  });

  ipcMain.on("quick-capture:sync-meta", (_event, meta) => {
    if (meta && Array.isArray(meta.northStars)) {
      quickCaptureMeta = {
        northStars: meta.northStars.slice(0, 3),
        todayFull: Boolean(meta.todayFull),
      };
    }
  });

  ipcMain.on("quick-capture:open", () => {
    toggleQuickCapture();
  });

  ipcMain.on("quick-capture:close", () => {
    if (captureWindow && !captureWindow.isDestroyed()) {
      captureWindow.hide();
    }
  });

  ipcMain.on("quick-capture:submit", (_event, payload) => {
    if (mainWindow && !mainWindow.isDestroyed() && payload?.title) {
      mainWindow.webContents.send("quick-capture:add", payload);
    }
    if (captureWindow && !captureWindow.isDestroyed()) {
      captureWindow.hide();
    }
  });

  ipcMain.handle("desktop-settings:get", () => desktopSettings);
  ipcMain.handle("desktop-settings:set", (_event, patch) => {
    if (patch && typeof patch === "object") {
      if (typeof patch.launchAtLogin === "boolean") {
        desktopSettings = { ...desktopSettings, launchAtLogin: patch.launchAtLogin };
        applyLoginItem(desktopSettings.launchAtLogin);
      }
      if (typeof patch.trayEnabled === "boolean") {
        desktopSettings = { ...desktopSettings, trayEnabled: patch.trayEnabled };
      }
      saveDesktopSettings(desktopSettings);
      rebuildTrayMenu();
    }
    return desktopSettings;
  });

  app.whenReady().then(async () => {
    const startHidden = process.argv.includes("--background");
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
      if (!startHidden) {
        mainWindow.show();
      }
    });

    mainWindow.on("close", (event) => {
      if (!isQuitting && desktopSettings.trayEnabled && process.env.FOCUS_SMOKE_TEST !== "1") {
        event.preventDefault();
        mainWindow.hide();
      }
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
        isQuitting = true;
        app.quit();
      }, 1500);
    } else {
      setupTray();
      createCaptureWindow();
      try {
        globalShortcut.register(QUICK_CAPTURE_HOTKEY, () => {
          toggleQuickCapture();
        });
      } catch {
        /* ignore shortcut collision */
      }
    }
  });

  app.on("before-quit", () => {
    isQuitting = true;
  });

  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    if (embeddedServer) {
      embeddedServer.close();
    }
  });

  app.on("window-all-closed", () => {
    if (isQuitting || !desktopSettings.trayEnabled) {
      if (embeddedServer) {
        embeddedServer.close();
      }
      app.quit();
    }
  });
}
