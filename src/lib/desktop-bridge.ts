import type { QuestColor } from '@/lib/quest-model';

export type QuickCaptureNorthStar = {
  id: string;
  name: string;
  color: QuestColor;
};

export type QuickCapturePayload = {
  title: string;
  questId: string;
  target: 'backlog' | 'today';
};

export type DesktopSettings = {
  launchAtLogin: boolean;
  trayEnabled: boolean;
  hotkey: string;
};

export type FocusDesktopAPI = {
  isElectron: boolean;
  platform: string;
  onQuickCapture?: (cb: (payload: QuickCapturePayload) => void) => () => void;
  syncQuickCaptureMeta?: (meta: { northStars: QuickCaptureNorthStar[]; todayFull: boolean }) => void;
  openQuickCapture?: () => void;
  getDesktopSettings?: () => Promise<DesktopSettings>;
  setDesktopSettings?: (patch: Partial<Pick<DesktopSettings, 'launchAtLogin' | 'trayEnabled'>>) => Promise<DesktopSettings>;
};

declare global {
  interface Window {
    focusDesktop?: FocusDesktopAPI;
  }
}

export function getFocusDesktop(): FocusDesktopAPI | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.focusDesktop;
}
