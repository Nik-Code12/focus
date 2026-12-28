const {
  app,
  BrowserWindow,
  Menu,
  Notification,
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
const { createDataApi, createProposalApi, localDateISO } = require("./data-api.cjs");
const { createCaptureQueue } = require("./capture-queue.cjs");
const {
  CAPTURE_HEIGHT,
  CAPTURE_WIDTH,
  createCaptureWindowController,
} = require("./capture-window.cjs");
const { createSprintAlert } = require("./sprint-alert.cjs");
const { prepareDataDir } = require("./data-dir.cjs");
const { keepShortcuts } = require("./shortcuts.cjs");

const projectRoot = path.resolve(__dirname, "..");
const distDir = path.join(projectRoot, "dist");
const fallbackPublicDir = path.join(projectRoot, ".output", "public");
const iconPath = path.join(projectRoot, "public", "focus-icon.ico");
// Take the single-instance lock before touching the data folder, so a second launch never
// moves the data out from under the instance that is running.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
// The data lives in the app's own folder (%APPDATA%\Focus\data on Windows); FOCUS_DATA_DIR
// overrides it (smoke tests use a scratch copy). Data from older versions in the repo's data/
// folder is moved there once; if that fails, the old folder keeps being used.
const dataSetup = prepareDataDir({
  legacyDir: path.join(projectRoot, "data"),
  move: gotSingleInstanceLock,
});
const dataDir = dataSetup.dataDir;
if (dataSetup.migrated) console.log(`[focus] Moved data to ${dataSetup.movedTo}`);
if (dataSetup.error)
  console.error(`[focus] Could not move data (${dataSetup.error}); using ${dataDir}`);
if (dataSetup.legacyLeftover) {
  console.warn(
    `[focus] Using ${dataDir}; older data in ${dataSetup.legacyLeftover} was not moved.`,
  );
}
const dataFile = path.join(dataDir, "focus-data.json");
const desktopSettingsFile = path.join(dataDir, "desktop-settings.json");
const pendingCapturesFile = path.join(dataDir, "quick-capture-pending.json");
// A fixed port keeps the page origin (and with it localStorage) the same on every launch.
// FOCUS_PORT overrides it; if the port is taken, a random free port is used instead.
const PREFERRED_PORT = Number(process.env.FOCUS_PORT) || 47615;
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
  ".woff2": "font/woff2",
};

/** The page colour for the time of day, shown for the moment before the page is drawn. */
function startColor(hour = new Date().getHours()) {
  if (hour >= 5 && hour < 16) return "#f6f9fe";
  return hour >= 16 && hour < 21 ? "#12060b" : "#03031f";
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
        // The installed app starts by itself; from the project folder Electron needs the folder.
        args: app.isPackaged ? ["--background"] : [projectRoot, "--background"],
      });
    }
  } catch {
    /* ignore if OS rejects login item registration */
  }
}

function readFallbackQuickCaptureMeta() {
  try {
    if (!fs.existsSync(dataFile)) {
      return { northStars: [], todayFull: false };
    }
    const parsed = JSON.parse(fs.readFileSync(dataFile, "utf-8"));
    const northStars = Array.isArray(parsed?.quests)
      ? parsed.quests
          .filter((q) => q && !q.archived)
          .slice(0, 3)
          .map((q) => ({ id: q.id, name: q.name, color: q.color || "sky" }))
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

function listenOn(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off("listening", onListening);
      reject(err);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve(server.address().port);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, "127.0.0.1");
  });
}

async function startEmbeddedServer() {
  let port = 0;
  const allowedHosts = () => new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  // Only answer requests addressed to this server, which blocks DNS-rebinding pages.
  const isAllowedHost = (host) => allowedHosts().has(String(host || "").toLowerCase());
  const handleDataApi = createDataApi({ dataDir, isAllowedHost });
  const handleProposalApi = createProposalApi({ dataDir, isAllowedHost });

  const server = http.createServer((req, res) => {
    const reqUrl = req.url || "/";
    if (reqUrl.startsWith("/api/data")) {
      handleDataApi(req, res);
      return;
    }

    if (reqUrl.startsWith("/api/proposal")) {
      handleProposalApi(req, res);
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

  try {
    port = await listenOn(server, PREFERRED_PORT);
  } catch (err) {
    if (err && err.code !== "EADDRINUSE" && err.code !== "EACCES") throw err;
    // Port taken by another app: fall back to a random one. Disk data stays safe because the
    // renderer never writes before it has read the disk copy; only localStorage starts empty.
    port = await listenOn(server, 0);
  }
  return { server, port };
}

let mainWindow = null;
let captureWindow = null;
let tray = null;
let embeddedServer = null;
let isQuitting = false;
let desktopSettings = loadDesktopSettings();
let quickCaptureMeta = readFallbackQuickCaptureMeta();
const captureWindowCtrl = createCaptureWindowController();

// Quick captures wait in a pending file until the main window confirms it added them.
const captureQueue = createCaptureQueue({
  file: pendingCapturesFile,
  deliver: (capture) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("quick-capture:add", capture);
    }
  },
  report: (result) => {
    if (captureWindow && !captureWindow.isDestroyed()) {
      captureWindow.webContents.send("quick-capture:result", result);
    }
  },
});

// Two moments worth a Windows notification: 50 unbroken minutes and the evening session. When the
// main window is in front, the page itself says so.
let notification = null;
function notify({ title, body, silent }) {
  const focused = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused());
  if (focused || !Notification.isSupported()) return;
  notification = new Notification({ title, body, silent, icon: iconPath });
  notification.on("click", () => showMainWindow());
  notification.show();
}
const sprintAlert = createSprintAlert({ fire: notify });
const eveningAlert = createSprintAlert({ fire: notify });

const fromMainWindow = (event) =>
  Boolean(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
const fromCaptureWindow = (event) =>
  Boolean(
    captureWindow && !captureWindow.isDestroyed() && event.sender === captureWindow.webContents,
  );

function showMainWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createCaptureWindow() {
  if (captureWindow && !captureWindow.isDestroyed()) return captureWindow;
  captureWindow = new BrowserWindow({
    // The capture bar (540 x 142) plus the margins in quick-capture.html that hold its shadow.
    width: CAPTURE_WIDTH,
    height: CAPTURE_HEIGHT,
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
    captureWindowCtrl.onBlur(captureWindow);
  });

  captureWindow.loadFile(path.join(__dirname, "quick-capture.html"));
  return captureWindow;
}

function toggleQuickCapture() {
  const win = createCaptureWindow();
  if (win.isVisible()) {
    captureWindowCtrl.hide(win);
    return;
  }

  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);

  const showNow = () => {
    captureWindowCtrl.show(win, display.workArea, () => {
      win.webContents.send("quick-capture:init", quickCaptureMeta);
    });
  };

  if (win.webContents.isLoading()) {
    win.webContents.once("did-finish-load", showNow);
  } else {
    showNow();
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
    captureWindowCtrl.hide(captureWindow);
  });

  // The capture window stays open to show where the item went, then closes itself.
  ipcMain.on("quick-capture:submit", (event, payload) => {
    if (fromCaptureWindow(event)) captureQueue.submit(payload);
  });

  ipcMain.on("quick-capture:ack", (event, result) => {
    if (fromMainWindow(event)) captureQueue.ack(result);
  });

  ipcMain.on("quick-capture:ready", (event) => {
    if (fromMainWindow(event)) captureQueue.setReady(true);
  });

  ipcMain.on("data-folder:open", (event) => {
    if (fromMainWindow(event)) void shell.openPath(dataDir);
  });

  ipcMain.on("sprint-alert:schedule", (event, payload) => {
    if (fromMainWindow(event)) sprintAlert.schedule(payload);
  });

  ipcMain.on("sprint-alert:cancel", (event) => {
    if (fromMainWindow(event)) sprintAlert.cancel();
  });

  ipcMain.on("evening-alert:schedule", (event, payload) => {
    if (fromMainWindow(event)) eveningAlert.schedule(payload);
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

    // Test runs with their own data folder leave the user's icons alone.
    if (process.platform === "win32" && app.isPackaged && !process.env.FOCUS_DATA_DIR) {
      try {
        keepShortcuts({
          shell,
          exe: process.execPath,
          icon: path.join(process.resourcesPath, "public", "focus-icon.ico"),
          appId: "com.focus.desktop",
          startMenu: path.join(app.getPath("appData"), "Microsoft/Windows/Start Menu/Programs"),
          desktop: app.getPath("desktop"),
        });
      } catch (err) {
        console.error(`[focus] Could not create shortcuts: ${err}`);
      }
    }

    mainWindow = new BrowserWindow({
      width: 1360,
      height: 880,
      minWidth: 520,
      minHeight: 560,
      title: "Focus",
      icon: iconPath,
      backgroundColor: startColor(),
      autoHideMenuBar: true,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    mainWindow.setMenuBarVisibility(false);

    // A (re)loading page isn't listening for captures until it reports ready again.
    mainWindow.webContents.on("did-start-loading", () => captureQueue.setReady(false));
    mainWindow.webContents.on("render-process-gone", () => captureQueue.setReady(false));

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
    captureWindowCtrl.dispose();
    captureQueue.dispose();
    sprintAlert.cancel();
    eveningAlert.cancel();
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
