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
// - Format copy: before data of an older version is replaced by a newer one, the old file is
//   kept as `backups/focus-version-<n>.json`.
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

function send(res, status, body) {
  res.statusCode = status;
  res.end(JSON.stringify(body));
}

function allowedOrigin(req, res) {
  const origin = req.headers.origin;
  if (!origin || sameOrigin(origin, req)) return true;
  send(res, 403, { ok: false, error: "Cross-origin writes are not allowed" });
  return false;
}

/** Reads a JSON body and passes it on; anything else is answered with an error. */
function readJson(req, res, use) {
  const contentType = String(req.headers["content-type"] || "").toLowerCase();
  if (!contentType.startsWith("application/json")) {
    send(res, 415, { ok: false, error: "Expected application/json" });
    return;
  }
  if (!allowedOrigin(req, res)) return;

  const chunks = [];
  let bytes = 0;
  let aborted = false;
  req.on("data", (chunk) => {
    if (aborted) return;
    chunks.push(Buffer.from(chunk));
    bytes += chunk.length;
    if (bytes > MAX_DATA_BODY_BYTES) {
      aborted = true;
      send(res, 413, { ok: false, error: "Payload too large" });
      req.destroy();
    }
  });
  req.on("end", () => {
    if (aborted) return;
    try {
      // Joined before decoding, so a letter split between two chunks stays whole.
      use(JSON.parse(Buffer.concat(chunks).toString("utf-8") || "{}"));
    } catch (err) {
      send(res, 500, { ok: false, error: String(err) });
    }
  });
}

/** Answers only allowed hosts and the methods in `methods`. */
function guard(isAllowedHost, methods) {
  return function handle(req, res) {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    if (isAllowedHost && !isAllowedHost(req.headers.host)) {
      send(res, 403, { ok: false, error: "Forbidden host" });
      return;
    }
    const method = Object.hasOwn(methods, req.method) ? methods[req.method] : null;
    if (method) method(req, res);
    else send(res, 405, { ok: false, error: "Method not allowed" });
  };
}

/**
 * @param {{ dataDir: string, isAllowedHost?: (host: string | undefined) => boolean }} options
 * @returns {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void}
 */
function createDataApi({ dataDir, isAllowedHost }) {
  const backupDir = path.join(dataDir, "backups");
  const dataFile = path.join(dataDir, "focus-data.json");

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
    // A new data format: keep the last file of the old one, whatever happens later.
    if (previous?.version !== nextPayload.version) {
      const kept = path.join(backupDir, `focus-version-${previous?.version ?? "old"}.json`);
      if (!fs.existsSync(kept)) copyFileAtomic(dataFile, kept);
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
    readJson(req, res, (parsed) => {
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
    });
  }

  return guard(isAllowedHost, { GET: (_req, res) => handleGet(res), POST: handlePost });
}

/**
 * `/api/proposal`: tasks an assistant such as Claude suggests for the evening plan. They wait in
 * their own file, apart from the user's data, and only become tasks when the user picks them.
 * GET returns `{ proposal }`, POST replaces it, DELETE clears it.
 *
 * @param {{ dataDir: string, isAllowedHost?: (host: string | undefined) => boolean }} options
 */
function createProposalApi({ dataDir, isAllowedHost }) {
  const file = path.join(dataDir, "proposal.json");
  return guard(isAllowedHost, {
    GET: (_req, res) => {
      let proposal = null;
      try {
        proposal = JSON.parse(fs.readFileSync(file, "utf-8"));
      } catch {
        /* none, or unreadable */
      }
      send(res, 200, { proposal });
    },
    POST: (req, res) =>
      readJson(req, res, (proposal) => {
        const valid =
          Array.isArray(proposal?.tasks) &&
          proposal.tasks.length > 0 &&
          proposal.tasks.every((t) => t && (typeof t.title === "string" || t.id));
        if (!valid) {
          send(res, 400, { ok: false, error: "Expected { tasks: [{ title or id, ... }] }" });
          return;
        }
        fs.mkdirSync(dataDir, { recursive: true });
        writeFileAtomic(file, JSON.stringify(proposal, null, 2));
        send(res, 200, { ok: true });
      }),
    DELETE: (req, res) => {
      if (!allowedOrigin(req, res)) return;
      fs.rmSync(file, { force: true });
      send(res, 200, { ok: true });
    },
  });
}

module.exports = { createDataApi, createProposalApi, isLargeShrink, countItems, localDateISO };
