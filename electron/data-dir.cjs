// Where Focus keeps its data, shared by the desktop app (electron/main.cjs) and the dev
// server (vite.config.ts) so both always read and write the same folder.
//
// Default: the "data" folder inside the app's own folder (Electron's userData), e.g.
// %APPDATA%\Focus\data on Windows. FOCUS_DATA_DIR overrides it (smoke tests use a scratch
// copy). Older versions kept the data in the repo's data/ folder; it is moved once.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Same as package.json "productName", so it is the folder Electron already uses for the app.
const APP_FOLDER = "Focus";
const DATA_FILE = "focus-data.json";
const SIDE_FILES = ["desktop-settings.json", "quick-capture-pending.json"];
const NOTE_FILE = "WHERE-IS-MY-DATA.txt";

function defaultDataDir({
  env = process.env,
  platform = process.platform,
  homedir = os.homedir(),
} = {}) {
  let base;
  if (platform === "win32") base = env.APPDATA || path.join(homedir, "AppData", "Roaming");
  else if (platform === "darwin") base = path.join(homedir, "Library", "Application Support");
  else base = env.XDG_CONFIG_HOME || path.join(homedir, ".config");
  return path.join(base, APP_FOLDER, "data");
}

function resolveDataDir(options = {}) {
  const env = options.env ?? process.env;
  if (env.FOCUS_DATA_DIR) return { dataDir: path.resolve(env.FOCUS_DATA_DIR), explicit: true };
  return { dataDir: defaultDataDir(options), explicit: false };
}

function localDateISO(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Copy through a temp file so the destination is either complete or absent.
function copyFileAtomic(src, dest) {
  const tmp = `${dest}.${process.pid}.tmp`;
  fs.copyFileSync(src, tmp);
  fs.renameSync(tmp, dest);
}

function copyIfMissing(src, dest) {
  if (fs.existsSync(src) && !fs.existsSync(dest)) copyFileAtomic(src, dest);
}

/**
 * Picks the data folder and, the first time, moves the data there from `legacyDir` (the
 * repo's old data/ folder): the side files and backups are copied, then the data file,
 * which is checked byte for byte. The old data file is then renamed to
 * focus-data.moved-<date>.json (kept as a safety copy, never read again) and a note is left
 * saying where the data went. Nothing is moved when FOCUS_DATA_DIR is set or the new folder
 * already has data. If the copy fails, the old folder keeps being used: never an empty start.
 * With `move: false` (the dev server, which may run beside the desktop app) nothing is
 * moved: the old folder is used until the desktop app has moved the data.
 *
 * When both folders hold data (say, another checkout of Focus moved its data first), the new
 * folder is used and `legacyLeftover` names the old file, which is left alone.
 *
 * @returns {{ dataDir: string, migrated: boolean, movedTo?: string, legacyKeptAs?: string,
 *   legacyLeftover?: string, error?: string }}
 */
function prepareDataDir({ legacyDir, env, platform, homedir, now = new Date(), move = true }) {
  const { dataDir, explicit } = resolveDataDir({ env, platform, homedir });
  if (explicit || !legacyDir || path.resolve(legacyDir) === path.resolve(dataDir)) {
    return { dataDir, migrated: false };
  }
  const legacyFile = path.join(legacyDir, DATA_FILE);
  const newFile = path.join(dataDir, DATA_FILE);
  if (!fs.existsSync(legacyFile)) return { dataDir, migrated: false };
  if (fs.existsSync(newFile)) return { dataDir, migrated: false, legacyLeftover: legacyFile };
  if (!move) return { dataDir: legacyDir, migrated: false };

  try {
    fs.mkdirSync(path.join(dataDir, "backups"), { recursive: true });
    for (const name of SIDE_FILES)
      copyIfMissing(path.join(legacyDir, name), path.join(dataDir, name));
    const legacyBackups = path.join(legacyDir, "backups");
    if (fs.existsSync(legacyBackups)) {
      for (const name of fs.readdirSync(legacyBackups)) {
        if (name.endsWith(".json")) {
          copyIfMissing(path.join(legacyBackups, name), path.join(dataDir, "backups", name));
        }
      }
    }
    // The data file goes last: once it exists in the new folder, the move is done.
    copyFileAtomic(legacyFile, newFile);
    if (!fs.readFileSync(newFile).equals(fs.readFileSync(legacyFile))) {
      fs.rmSync(newFile, { force: true });
      throw new Error("the copied data file does not match the original");
    }
  } catch (err) {
    return {
      dataDir: legacyDir,
      migrated: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  const result = { dataDir, migrated: true, movedTo: newFile };
  try {
    const keptAs = path.join(legacyDir, `focus-data.moved-${localDateISO(now)}.json`);
    fs.renameSync(legacyFile, keptAs);
    result.legacyKeptAs = keptAs;
    fs.writeFileSync(
      path.join(legacyDir, NOTE_FILE),
      `Focus now keeps its data in:\n${dataDir}\n\n` +
        `${path.basename(keptAs)} here is the old copy from before the move (${localDateISO(now)}). ` +
        "Focus no longer reads or writes this folder; you can delete it once you're happy.\n",
      "utf-8",
    );
  } catch {
    // The new folder already has the data and wins from now on; the old file is just stale.
  }
  return result;
}

module.exports = { prepareDataDir, resolveDataDir, defaultDataDir, APP_FOLDER };
