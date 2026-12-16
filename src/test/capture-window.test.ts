import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const { CAPTURE_HEIGHT, CAPTURE_WIDTH, computeCaptureBounds, createCaptureWindowController } =
  require("../../electron/capture-window.cjs") as {
    CAPTURE_WIDTH: number;
    CAPTURE_HEIGHT: number;
    computeCaptureBounds: (workArea: { x: number; y: number; width: number; height: number }) => {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    createCaptureWindowController: (options?: {
      blurGraceMs?: number;
      focusRetryMs?: number;
      now?: () => number;
      setTimer?: (fn: () => void, ms: number) => unknown;
      clearTimer?: (handle: unknown) => void;
    }) => {
      show: (
        win: FakeWindow,
        workArea: { x: number; y: number; width: number; height: number },
        onBeforeShow?: () => void,
      ) => void;
      hide: (win: FakeWindow) => void;
      onBlur: (win: FakeWindow) => void;
      dispose: () => void;
    };
  };

type FakeWindow = {
  isDestroyed: () => boolean;
  isVisible: () => boolean;
  isFocused: () => boolean;
  setBounds: (
    bounds: { x: number; y: number; width: number; height: number },
    animate?: boolean,
  ) => void;
  show: () => void;
  hide: () => void;
  focus: () => void;
  webContents: { focus: () => void };
};

function makeFakeWindow({ focused = true } = {}) {
  let visible = false;
  let isFocused = focused;
  const calls: string[] = [];
  const boundsLog: Array<{ x: number; y: number; width: number; height: number }> = [];
  const win: FakeWindow = {
    isDestroyed: () => false,
    isVisible: () => visible,
    isFocused: () => isFocused,
    setBounds: (bounds) => {
      boundsLog.push(bounds);
      calls.push("setBounds");
    },
    show: () => {
      visible = true;
      calls.push("show");
    },
    hide: () => {
      visible = false;
      calls.push("hide");
    },
    focus: () => {
      calls.push("focus");
    },
    webContents: {
      focus: () => {
        calls.push("webContents.focus");
      },
    },
  };
  return {
    win,
    calls,
    boundsLog,
    setFocused: (v: boolean) => {
      isFocused = v;
    },
  };
}

describe("computeCaptureBounds", () => {
  it("centers horizontally with fixed dimensions on any monitor workArea", () => {
    expect(computeCaptureBounds({ x: 1920, y: 0, width: 2560, height: 1400 })).toEqual({
      x: 1920 + Math.round((2560 - CAPTURE_WIDTH) / 2),
      y: Math.round(1400 * 0.22),
      width: CAPTURE_WIDTH,
      height: CAPTURE_HEIGHT,
    });
  });

  it("keeps at least 64px top offset and clamps inside narrow or short work areas", () => {
    const b = computeCaptureBounds({ x: -1280, y: 40, width: 500, height: 220 });
    expect(b.width).toBe(CAPTURE_WIDTH);
    expect(b.height).toBe(CAPTURE_HEIGHT);
    expect(b.x).toBe(-1280);
    // Desired y = 40 + 64 = 104, clamped to maxY = 40 + 220 - 186 = 74 so it fits inside workArea
    expect(b.y).toBe(74);

    const tiny = computeCaptureBounds({ x: 0, y: 40, width: 500, height: 150 });
    expect(tiny.y).toBe(40);
  });
});

describe("createCaptureWindowController", () => {
  it("uses setBounds, focuses window and webContents, and ignores blur within the grace window", () => {
    let clock = 1_000;
    const ctrl = createCaptureWindowController({ blurGraceMs: 300, now: () => clock });
    const { win, calls, boundsLog } = makeFakeWindow({ focused: true });

    const beforeShow = vi.fn();
    ctrl.show(win, { x: 0, y: 0, width: 1920, height: 1040 }, beforeShow);

    expect(beforeShow).toHaveBeenCalledTimes(1);
    expect(boundsLog).toEqual([computeCaptureBounds({ x: 0, y: 0, width: 1920, height: 1040 })]);
    expect(calls).toEqual(["setBounds", "show", "focus", "webContents.focus"]);

    // Blur right after show (focus fight on Windows) is ignored
    clock = 1_150;
    ctrl.onBlur(win);
    expect(win.isVisible()).toBe(true);

    // Real blur after the grace period hides the window
    clock = 1_350;
    ctrl.onBlur(win);
    expect(win.isVisible()).toBe(false);
  });

  it("retries focus once when Windows denies initial focus, and cancels retry if hidden first", () => {
    const clock = 5_000;
    let scheduled: (() => void) | null = null;
    const clearTimer = vi.fn(() => {
      scheduled = null;
    });
    const ctrl = createCaptureWindowController({
      blurGraceMs: 300,
      focusRetryMs: 60,
      now: () => clock,
      setTimer: (fn) => {
        scheduled = fn;
        return 1;
      },
      clearTimer,
    });

    const { win, calls } = makeFakeWindow({ focused: false });
    ctrl.show(win, { x: 0, y: 0, width: 1920, height: 1040 });
    expect(scheduled).not.toBeNull();

    // Retry fires while visible and unfocused
    scheduled!();
    expect(calls).toEqual([
      "setBounds",
      "show",
      "focus",
      "webContents.focus",
      "focus",
      "webContents.focus",
    ]);

    // Showing again and immediately hiding cancels the pending retry
    ctrl.show(win, { x: 0, y: 0, width: 1920, height: 1040 });
    expect(scheduled).not.toBeNull();
    ctrl.hide(win);
    expect(clearTimer).toHaveBeenCalled();
    expect(win.isVisible()).toBe(false);
  });
});
