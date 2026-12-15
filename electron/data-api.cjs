// Shared `/api/data` handler for the Electron loopback server and the Vite dev server.
//
// Safety rules:
// - Atomic writes: data is written to a temp file and renamed over the real one.
// - Start-of-day backup: before the first write of each day, the existing data file is
//   copied to `backups/focus-backup-YYYY-MM-DD.json` and never overwritten that day, so a
//   bad write can always be undone back to how the day started.
// - Safety copy: when a write would drop a large share of tasks, routines, reviews or
//   every North Star (erase, import, deleting a North Star, a bad startup), the existing
//   file is first copied to `backups/focus-safety-<timestamp>.json`. Writes are never blocked.
// - Request checks: POST must be `application/json` from the same origin, and the Electron
//   server only answers its own Host, so other web pages cannot read or overwrite the data.

const fs = require("node:fs");
const path = require("node:path");

const MAX_DATA_BODY_BYTES = 10 * 1024 * 1024; // 10 MB

function pad(n) {
  return String(n).padStart(2, "0");
}

function localDateISO(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function localStamp(d = new Date()) {
  return `${localDateISO(d)}T${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function writeFileAtomic(file, text) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text, "utf-8");
  fs.renameSync(tmp, file);
}

function copyFileAtomic(from, to) {
  const tmp = `${to}.tmp`;
  fs.copyFileSync(from, tmp);
  fs.renameSync(tmp, to);
}

function countItems(data) {
  const reviews =
    data && data.dailyReviews && typeof data.dailyReviews === "object"
      ? Object.keys(data.dailyReviews).length
      : 0;
  return {
    tasks: Array.isArray(data?.tasks) ? data.tasks.length : 0,
    quests: Array.isArray(data?.quests) ? data.quests.length : 0,
    routines: Array.isArray(data?.routines) ? data.routines.length : 0,
    reviews,
  };
}

/** True when `next` loses every North Star or more than half of a sizeable collection. */
function isLargeShrink(prev, next) {
  if (prev.quests > 0 && next.quests === 0) return true;
  for (const key of ["tasks", "routines", "reviews"]) {
    if (prev[key] >= 4 && next[key] < prev[key] / 2) return true;
  }
  return false;
}

function sameOrigin(origin, req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * @param {{ dataDir: string, isAllowedHost?: (host: string | undefined) => boolean }} options
 * @returns {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void}
 */
function createDataApi({ dataDir, isAllowedHost }) {
  const backupDir = path.join(dataDir, "backups");
  const dataFile = path.join(dataDir, "focus-data.json");

  function send(res, status, body) {
    res.statusCode = status;
    res.end(JSON.stringify(body));
  }

  function backupBeforeWrite(nextPayload) {
    if (!fs.existsSync(dataFile)) return;
    fs.mkdirSync(backupDir, { recursive: true });

    const dayBackup = path.join(backupDir, `focus-backup-${localDateISO()}.json`);
    if (!fs.existsSync(dayBackup)) copyFileAtomic(dataFile, dayBackup);

    let previous;
    try {
      previous = JSON.parse(fs.readFileSync(dataFile, "utf-8"));
    } catch {
      // Unreadable current file: keep a copy before replacing it.
      copyFileAtomic(dataFile, path.join(backupDir, `focus-safety-${localStamp()}.json`));
      return;
    }
    if (isLargeShrink(countItems(previous), countItems(nextPayload))) {
      copyFileAtomic(dataFile, path.join(backupDir, `focus-safety-${localStamp()}.json`));
    }
  }

  function handleGet(res) {
    try {
      if (!fs.existsSync(dataFile)) {
        send(res, 200, { exists: false, data: null });
        return;
      }
      const parsed = JSON.parse(fs.readFileSync(dataFile, "utf-8"));
      send(res, 200, { exists: true, data: parsed });
    } catch (err) {
      send(res, 500, { ok: false, error: String(err) });
    }
  }

  function handlePost(req, res) {
    const contentType = String(req.headers["content-type"] || "").toLowerCase();
    if (!contentType.startsWith("application/json")) {
      send(res, 415, { ok: false, error: "Expected application/json" });
      return;
    }
    const origin = req.headers.origin;
    if (origin && !sameOrigin(origin, req)) {
      send(res, 403, { ok: false, error: "Cross-origin writes are not allowed" });
      return;
    }

    let body = "";
    let bytes = 0;
    let aborted = false;

    req.on("data", (chunk) => {
      if (aborted) return;
      bytes += typeof chunk === "string" ? Buffer.byteLength(chunk) : chunk.length;
      if (bytes > MAX_DATA_BODY_BYTES) {
        aborted = true;
        send(res, 413, { ok: false, error: "Payload too large" });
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
          send(res, 400, { ok: false, error: "Invalid Focus data payload" });
          return;
        }

        fs.mkdirSync(dataDir, { recursive: true });
        backupBeforeWrite(payload);
        writeFileAtomic(dataFile, JSON.stringify(payload, null, 2));
        send(res, 200, { ok: true });
      } catch (err) {
        send(res, 500, { ok: false, error: String(err) });
      }
    });
  }

  return function handleDataApi(req, res) {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");

    if (isAllowedHost && !isAllowedHost(req.headers.host)) {
      send(res, 403, { ok: false, error: "Forbidden host" });
      return;
    }
    if (req.method === "GET") {
      handleGet(res);
      return;
    }
    if (req.method === "POST") {
      handlePost(req, res);
      return;
    }
    send(res, 405, { ok: false, error: "Method not allowed" });
  };
}

module.exports = { createDataApi, isLargeShrink, countItems, localDateISO };
