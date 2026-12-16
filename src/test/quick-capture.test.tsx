import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuestProvider, useQuest } from "@/components/quest-state";
import type { QuickCapturePayload, QuickCaptureResult } from "@/lib/desktop-bridge";
import { DEFAULT_SETTINGS, focusDayISO, initialQuests, type QuestData } from "@/lib/quest-model";
import { STORAGE_KEY } from "@/lib/store";

const require = createRequire(import.meta.url);
const { createCaptureQueue } = require("../../electron/capture-queue.cjs") as {
  createCaptureQueue: (options: {
    file: string;
    deliver: (capture: unknown) => void;
    report: (result: unknown) => void;
    ackTimeoutMs?: number;
  }) => {
    submit: (raw: unknown) => boolean;
    ack: (result: unknown) => void;
    setReady: (ready: boolean) => void;
    pendingCount: () => number;
    dispose: () => void;
  };
};

// jsdom ships without type definitions; this is the small part the capture-window tests use.
type TestWindow = Window & typeof globalThis;
const { JSDOM } = require("jsdom") as {
  JSDOM: new (
    html: string,
    options: { runScripts: "dangerously"; beforeParse: (win: TestWindow) => void },
  ) => { window: TestWindow };
};

const ID = "0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0";

describe("capture queue (main process)", () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "focus-capture-"));
    file = path.join(dir, "quick-capture-pending.json");
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("keeps a capture made before the app is ready and delivers it once it is", () => {
    const deliver = vi.fn();
    const report = vi.fn();
    const queue = createCaptureQueue({ file, deliver, report });
    expect(
      queue.submit({ id: ID, title: " Buy stamps ", questId: "north-1", target: "today" }),
    ).toBe(true);
    expect(deliver).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith({ id: ID, status: "queued" });
    expect(JSON.parse(fs.readFileSync(file, "utf-8"))).toHaveLength(1);

    queue.setReady(true);
    expect(deliver).toHaveBeenCalledWith({
      id: ID,
      title: "Buy stamps",
      questId: "north-1",
      target: "today",
    });

    queue.ack({ id: ID, target: "today", questName: "North Star 1" });
    expect(report).toHaveBeenLastCalledWith({
      id: ID,
      status: "added",
      target: "today",
      questName: "North Star 1",
    });
    expect(queue.pendingCount()).toBe(0);
    expect(fs.existsSync(file)).toBe(false);
    queue.dispose();
  });

  it("survives a restart: pending captures are re-sent by the next queue", () => {
    const first = createCaptureQueue({ file, deliver: vi.fn(), report: vi.fn() });
    first.submit({ id: ID, title: "Call the landlord", questId: "", target: "backlog" });
    first.dispose();

    const deliver = vi.fn();
    const second = createCaptureQueue({ file, deliver, report: vi.fn() });
    second.setReady(true);
    expect(deliver).toHaveBeenCalledWith(
      expect.objectContaining({ id: ID, title: "Call the landlord" }),
    );
    second.dispose();
  });

  it('reports "queued" when the app does not confirm in time', async () => {
    const report = vi.fn();
    const queue = createCaptureQueue({ file, deliver: vi.fn(), report, ackTimeoutMs: 20 });
    queue.setReady(true);
    queue.submit({ id: ID, title: "Something", questId: "", target: "backlog" });
    await new Promise((r) => setTimeout(r, 60));
    expect(report).toHaveBeenCalledWith({ id: ID, status: "queued" });
    expect(queue.pendingCount()).toBe(1);
    queue.dispose();
  });

  it("rejects captures without a title or a valid id", () => {
    const queue = createCaptureQueue({ file, deliver: vi.fn(), report: vi.fn() });
    expect(queue.submit({ id: ID, title: "   " })).toBe(false);
    expect(queue.submit({ id: "x", title: "Fine title" })).toBe(false);
    expect(queue.submit({ title: "No id" })).toBe(false);
    expect(queue.pendingCount()).toBe(0);
    queue.dispose();
  });
});

describe("capture window", () => {
  const html = fs.readFileSync(
    path.resolve(__dirname, "../../electron/quick-capture.html"),
    "utf-8",
  );

  function openWindow() {
    const calls = { submit: [] as Array<Record<string, unknown>>, close: 0 };
    let onInit: (meta: unknown) => void = () => {};
    let onResult: (result: unknown) => void = () => {};
    const dom = new JSDOM(html, {
      runScripts: "dangerously",
      beforeParse(win) {
        Object.assign(win, {
          quickCapture: {
            onInit: (cb: typeof onInit) => {
              onInit = cb;
              return () => {};
            },
            onResult: (cb: typeof onResult) => {
              onResult = cb;
              return () => {};
            },
            submit: (payload: Record<string, unknown>) => calls.submit.push(payload),
            close: () => {
              calls.close += 1;
            },
          },
        });
      },
    });
    const doc = dom.window.document;
    onInit({
      northStars: [
        { id: "n1", name: "North Star 1", color: "violet" },
        { id: "n2", name: "North Star 2", color: "teal" },
      ],
      todayFull: false,
    });
    const input = doc.getElementById("idea-input") as HTMLInputElement;
    const key = (k: string, init: KeyboardEventInit = {}) => {
      const event = new dom.window.KeyboardEvent("keydown", {
        key: k,
        bubbles: true,
        cancelable: true,
        ...init,
      });
      input.dispatchEvent(event);
      return event;
    };
    const selectedStar = () => doc.querySelector(".star-btn.selected")?.textContent ?? "";
    return { dom, doc, input, key, selectedStar, calls, result: (r: unknown) => onResult(r) };
  }

  it("treats a plain digit in the empty box as text, and Alt+digit as the North Star pick", () => {
    const w = openWindow();
    expect(w.selectedStar()).toContain("North Star 1");
    expect(w.key("2").defaultPrevented).toBe(false);
    expect(w.selectedStar()).toContain("North Star 1");
    expect(w.key("2", { altKey: true }).defaultPrevented).toBe(true);
    expect(w.selectedStar()).toContain("North Star 2");
    w.dom.window.close();
  });

  it("confirms where the capture went, then closes", async () => {
    const w = openWindow();
    w.input.value = "3 slides for Monday";
    w.input.dispatchEvent(new w.dom.window.Event("input", { bubbles: true }));
    (w.doc.getElementById("capture-form") as HTMLFormElement).requestSubmit();

    expect(w.calls.submit).toHaveLength(1);
    const sent = w.calls.submit[0]!;
    expect(sent).toMatchObject({ title: "3 slides for Monday", questId: "n1", target: "backlog" });
    expect(typeof sent["id"]).toBe("string");
    const status = w.doc.getElementById("status-bar")!;
    expect(status.textContent).toBe("Saving…");

    w.result({ id: sent["id"], status: "added", target: "backlog", questName: "North Star 1" });
    expect(status.textContent).toBe("✓ Added to Backlog · North Star 1");
    expect(status.hidden).toBe(false);
    expect(w.calls.close).toBe(0);
    await new Promise((r) => setTimeout(r, 1000));
    expect(w.calls.close).toBe(1);
    w.dom.window.close();
  });

  it("says so when the capture is only queued", () => {
    const w = openWindow();
    w.input.value = "Renew library card";
    (w.doc.getElementById("capture-form") as HTMLFormElement).requestSubmit();
    w.result({ id: w.calls.submit[0]!["id"], status: "queued" });
    expect(w.doc.getElementById("status-bar")!.textContent).toMatch(
      /will be added as soon as Focus/,
    );
    // Delivered a moment later while the window is still open: the message turns into "Added"
    w.result({ id: w.calls.submit[0]!["id"], status: "added", target: "backlog", questName: "" });
    expect(w.doc.getElementById("status-bar")!.textContent).toBe("✓ Added to Backlog");
    w.dom.window.close();
  });
});

describe("main window handling of a capture", () => {
  let deliver: ((payload: QuickCapturePayload) => QuickCaptureResult | undefined) | null = null;

  beforeEach(() => {
    window.localStorage.clear();
    deliver = null;
    window.focusDesktop = {
      isElectron: true,
      platform: "win32",
      onQuickCapture: (cb) => {
        deliver = cb;
        return () => {
          deliver = null;
        };
      },
    };
  });

  afterEach(() => {
    delete window.focusDesktop;
  });

  it("adds the capture once, even if it is delivered twice, and reports where it went", async () => {
    const today = focusDayISO(Date.now(), DEFAULT_SETTINGS.dayStartHour);
    const data: QuestData = {
      version: 5,
      quests: initialQuests.map((q) => ({ ...q })),
      tasks: [],
      activeTimer: { taskId: null, startedAtTimestamp: null },
      weeklyFloorGoal: 20,
      dailyFloorGoal: 3,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    let titles: string[] = [];
    function Probe() {
      titles = useQuest().tasks.map((t) => t.title);
      return null;
    }
    render(
      <QuestProvider>
        <Probe />
      </QuestProvider>,
    );
    await waitFor(() => expect(deliver).not.toBeNull());

    const payload = {
      id: ID,
      title: "Book the dentist",
      questId: initialQuests[1]!.id,
      target: "today" as const,
    };
    let first: QuickCaptureResult | undefined;
    act(() => {
      first = deliver!(payload);
    });
    expect(first).toEqual({ id: ID, target: "today", questName: initialQuests[1]!.name });
    await waitFor(() => expect(titles).toEqual(["Book the dentist"]));

    let second: QuickCaptureResult | undefined;
    act(() => {
      second = deliver!(payload);
    });
    expect(second).toEqual(first);
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY)!) as QuestData;
    expect(stored.tasks.filter((t) => t.id === ID)).toHaveLength(1);
    expect(stored.tasks[0]?.scheduledDate).toBe(today);
  });
});
