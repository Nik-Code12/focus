// Delivery of quick captures from the capture window to the main Focus window.
//
// A capture is written to a small pending file first, then sent to the main window. It leaves
// the pending file only when the main window confirms (acks) it was added. Captures that arrive
// while the main window isn't ready yet (still loading, reloading) are re-sent once it reports
// ready, so nothing typed into quick capture is lost. The main window adds each capture id at
// most once, so re-sending is safe.
//
// Shared by electron/main.cjs and the tests; it has no Electron dependency.
const fs = require("node:fs");
const path = require("node:path");

const MAX_TITLE_LENGTH = 500;
const MAX_PENDING = 200;

/** Validate a capture coming from the capture window; returns a clean capture or null. */
function cleanCapture(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = typeof raw.title === "string" ? raw.title.trim().slice(0, MAX_TITLE_LENGTH) : "";
  const id = typeof raw.id === "string" && /^[A-Za-z0-9-]{8,64}$/.test(raw.id) ? raw.id : "";
  if (!title || !id) return null;
  return {
    id,
    title,
    questId: typeof raw.questId === "string" ? raw.questId.slice(0, 100) : "",
    target: raw.target === "today" ? "today" : "backlog",
  };
}

/**
 * @param {object} options
 * @param {string} options.file  Path of the pending-captures JSON file.
 * @param {(capture: object) => void} options.deliver  Send one capture to the main window.
 * @param {(result: object) => void} options.report  Tell the capture window what happened:
 *   `{ id, status: 'added', target, questName }` or `{ id, status: 'queued' }`.
 * @param {number} [options.ackTimeoutMs]  How long to wait for the main window's ack.
 */
function createCaptureQueue({ file, deliver, report, ackTimeoutMs = 3000 }) {
  let pending = load();
  let ready = false;
  const timers = new Map();

  function load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
      return Array.isArray(parsed) ? parsed.map(cleanCapture).filter(Boolean) : [];
    } catch {
      return [];
    }
  }

  function persist() {
    try {
      if (pending.length === 0) {
        fs.rmSync(file, { force: true });
        return;
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(pending, null, 2), "utf-8");
      fs.renameSync(tmp, file);
    } catch {
      /* keep the in-memory copy; the next change retries the write */
    }
  }

  function flush() {
    if (!ready) return;
    for (const capture of pending) deliver(capture);
  }

  function clearTimer(id) {
    const timer = timers.get(id);
    if (timer) clearTimeout(timer);
    timers.delete(id);
  }

  return {
    /** A capture was submitted. Returns false if it was invalid. */
    submit(raw) {
      const capture = cleanCapture(raw);
      if (!capture) return false;
      if (!pending.some((p) => p.id === capture.id)) {
        pending = [...pending, capture].slice(-MAX_PENDING);
        persist();
      }
      if (!ready) {
        report({ id: capture.id, status: "queued" });
        return true;
      }
      deliver(capture);
      clearTimer(capture.id);
      timers.set(
        capture.id,
        setTimeout(() => {
          timers.delete(capture.id);
          if (pending.some((p) => p.id === capture.id))
            report({ id: capture.id, status: "queued" });
        }, ackTimeoutMs),
      );
      return true;
    },

    /** The main window added (or already had) this capture. */
    ack(result) {
      const id = result && typeof result.id === "string" ? result.id : "";
      if (!id) return;
      clearTimer(id);
      const before = pending.length;
      pending = pending.filter((p) => p.id !== id);
      if (pending.length !== before) persist();
      report({
        id,
        status: "added",
        target: result.target === "today" ? "today" : "backlog",
        questName: typeof result.questName === "string" ? result.questName.slice(0, 100) : "",
      });
    },

    /** The main window is listening (again): deliver everything still pending. */
    setReady(isReady) {
      ready = Boolean(isReady);
      flush();
    },

    pendingCount: () => pending.length,

    dispose() {
      for (const id of [...timers.keys()]) clearTimer(id);
    },
  };
}

module.exports = { createCaptureQueue, cleanCapture };
