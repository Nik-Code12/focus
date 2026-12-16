// Positioning and focus-safety logic for the Electron quick-capture window.
//
// Why this lives in its own module:
// - Across monitors with different DPI scaling on Windows, calling `setPosition` after
//   `getBounds` can carry stale scaled dimensions and resize the capture bar wrongly.
//   Always applying explicit fixed bounds (`setBounds`) prevents scaling drift.
// - Windows restricts foreground focus stealing after a global shortcut, which can emit a
//   spurious `blur` right as the window shows (closing it immediately) or leave the window
//   unfocused until a brief retry.
//
// Shared by electron/main.cjs and tests; it has no Electron dependency.

const CAPTURE_WIDTH = 580;
const CAPTURE_HEIGHT = 186;
const BLUR_GRACE_MS = 300;
const FOCUS_RETRY_MS = 60;

/** Compute fixed-size bounds centered horizontally in the target display's work area. */
function computeCaptureBounds(workArea) {
  const x = Math.round(workArea.x + Math.max(0, (workArea.width - CAPTURE_WIDTH) / 2));
  const maxY = Math.max(workArea.y, workArea.y + workArea.height - CAPTURE_HEIGHT);
  const desiredY = Math.round(workArea.y + Math.max(64, workArea.height * 0.22));
  const y = Math.min(desiredY, maxY);
  return { x, y, width: CAPTURE_WIDTH, height: CAPTURE_HEIGHT };
}

/**
 * Coordinates showing, focusing and blur-hiding the quick-capture window.
 *
 * @param {{ blurGraceMs?: number, focusRetryMs?: number, now?: () => number,
 *           setTimer?: (fn: () => void, ms: number) => unknown,
 *           clearTimer?: (handle: unknown) => void }} [options]
 */
function createCaptureWindowController({
  blurGraceMs = BLUR_GRACE_MS,
  focusRetryMs = FOCUS_RETRY_MS,
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  let shownAt = 0;
  let retryHandle = null;

  function cancelRetry() {
    if (retryHandle !== null) clearTimer(retryHandle);
    retryHandle = null;
  }

  return {
    show(win, workArea, onBeforeShow) {
      if (!win || win.isDestroyed()) return;
      cancelRetry();
      win.setBounds(computeCaptureBounds(workArea), false);
      if (typeof onBeforeShow === "function") onBeforeShow();
      shownAt = now();
      win.show();
      win.focus();
      win.webContents.focus();
      if (!win.isFocused()) {
        retryHandle = setTimer(() => {
          retryHandle = null;
          if (!win || win.isDestroyed() || !win.isVisible() || win.isFocused()) return;
          win.focus();
          win.webContents.focus();
        }, focusRetryMs);
      }
    },

    hide(win) {
      cancelRetry();
      if (win && !win.isDestroyed()) win.hide();
    },

    onBlur(win) {
      if (!win || win.isDestroyed() || !win.isVisible()) return;
      if (now() - shownAt < blurGraceMs) return;
      cancelRetry();
      win.hide();
    },

    dispose() {
      cancelRetry();
    },
  };
}

module.exports = {
  CAPTURE_WIDTH,
  CAPTURE_HEIGHT,
  BLUR_GRACE_MS,
  FOCUS_RETRY_MS,
  computeCaptureBounds,
  createCaptureWindowController,
};
