import type { QuestColor } from "@/lib/quest-model";

export type QuickCaptureNorthStar = {
  id: string;
  name: string;
  color: QuestColor;
};

export type QuickCapturePayload = {
  /** Unique per capture; also used as the new task's id so a re-delivery is never added twice. */
  id?: string;
  title: string;
  questId: string;
  target: "backlog" | "today";
};

/** Where a quick capture ended up; sent back to the capture window as confirmation. */
export type QuickCaptureResult = {
  id: string;
  target: "backlog" | "today";
  questName: string;
};

/** A notification for when the running sprint reaches its target (epoch ms `at`). */
export type SprintAlert = {
  at: number;
  title: string;
  body: string;
  silent: boolean;
};

export type DesktopSettings = {
  launchAtLogin: boolean;
  trayEnabled: boolean;
  hotkey: string;
};

export type FocusDesktopAPI = {
  isElectron: boolean;
  platform: string;
  onQuickCapture?: (
    cb: (payload: QuickCapturePayload) => QuickCaptureResult | undefined,
  ) => () => void;
  syncQuickCaptureMeta?: (meta: {
    northStars: QuickCaptureNorthStar[];
    todayFull: boolean;
  }) => void;
  openQuickCapture?: () => void;
  /** Opens the folder holding focus-data.json and its backups in the file manager. */
  openDataFolder?: () => void;
  scheduleSprintAlert?: (alert: SprintAlert) => void;
  cancelSprintAlert?: () => void;
  getDesktopSettings?: () => Promise<DesktopSettings>;
  setDesktopSettings?: (
    patch: Partial<Pick<DesktopSettings, "launchAtLogin" | "trayEnabled">>,
  ) => Promise<DesktopSettings>;
};

declare global {
  interface Window {
    focusDesktop?: FocusDesktopAPI;
  }
}

export function getFocusDesktop(): FocusDesktopAPI | undefined {
  if (typeof window === "undefined") return undefined;
  return window.focusDesktop;
}
