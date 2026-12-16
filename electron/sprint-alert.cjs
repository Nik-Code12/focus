// Fires one alert when the running sprint reaches its target. The main window schedules it
// while a sprint runs and cancels it when the timer pauses or the sprint changes. It lives
// in the main process because timers in a hidden (tray) window are throttled.

const MAX_LEAD_MS = 24 * 60 * 60 * 1000;
const MAX_TEXT = 160;

function cleanText(value) {
  return typeof value === "string" ? value.trim().slice(0, MAX_TEXT) : "";
}

/**
 * @param {{ fire: (alert: { title: string, body: string, silent: boolean }) => void,
 *           now?: () => number,
 *           setTimer?: (fn: () => void, ms: number) => unknown,
 *           clearTimer?: (handle: unknown) => void }} options
 */
function createSprintAlert({
  fire,
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let handle = null;

  function cancel() {
    if (handle !== null) clearTimer(handle);
    handle = null;
  }

  /** Replaces any scheduled alert. Ignores invalid payloads and times in the past or > 24h ahead. */
  function schedule(payload) {
    cancel();
    if (!payload || typeof payload !== "object") return false;
    const at = Number(payload.at);
    const title = cleanText(payload.title);
    if (!Number.isFinite(at) || !title) return false;
    const delay = at - now();
    if (delay <= 0 || delay > MAX_LEAD_MS) return false;
    const alert = { title, body: cleanText(payload.body), silent: payload.silent === true };
    handle = setTimer(() => {
      handle = null;
      fire(alert);
    }, delay);
    return true;
  }

  return { schedule, cancel, isScheduled: () => handle !== null };
}

module.exports = { createSprintAlert };
