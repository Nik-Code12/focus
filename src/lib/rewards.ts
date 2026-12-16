import type { QuestColor } from "@/lib/quest-model";

export type RewardEvent = {
  id: number;
  kind: "task" | "substep" | "day-won" | "locked" | "sprint";
  color: QuestColor;
  title?: string | undefined;
  subtitle?: string | undefined;
  x?: number | undefined;
  y?: number | undefined;
};

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    // Still allow sound if user explicitly enabled it; reduced-motion only affects motion.
  }
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!audioCtx) audioCtx = new Ctor();
    if (audioCtx.state === "suspended") {
      void audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  peakGain: number,
  type: OscillatorType = "sine",
) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(peakGain, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/** Crisp, calm two-note crystalline chime when completing a task. */
export function playTaskCompleteChime(enabled: boolean) {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, 523.25, 0, 0.24, 0.09, "sine"); // C5
    playTone(ctx, 783.99, 0.075, 0.36, 0.085, "triangle"); // G5
    playTone(ctx, 1046.5, 0.14, 0.42, 0.045, "sine"); // C6 overtone
  } catch {
    /* ignore audio restrictions */
  }
}

/** Soft glass tap when ticking a mini checklist step. */
export function playSubstepTick(enabled: boolean) {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, 880, 0, 0.07, 0.045, "sine");
  } catch {
    /* ignore */
  }
}

/** Serene ascending frosted chord when winning the day. */
export function playDayWonChord(enabled: boolean) {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, 523.25, 0, 0.45, 0.075, "sine"); // C5
    playTone(ctx, 659.25, 0.08, 0.5, 0.07, "sine"); // E5
    playTone(ctx, 783.99, 0.16, 0.55, 0.07, "triangle"); // G5
    playTone(ctx, 1046.5, 0.25, 0.65, 0.06, "sine"); // C6
  } catch {
    /* ignore */
  }
}

/** Two soft bell strikes when a sprint reaches its target. */
export function playSprintDoneChime(enabled: boolean) {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, 783.99, 0, 0.6, 0.07, "sine"); // G5
    playTone(ctx, 1174.66, 0.02, 0.45, 0.025, "sine"); // D6 overtone
    playTone(ctx, 783.99, 0.55, 0.8, 0.07, "sine"); // G5 again
    playTone(ctx, 1174.66, 0.57, 0.6, 0.025, "sine");
  } catch {
    /* ignore */
  }
}

/** Conclusive calm seal chime when locking in tomorrow. */
export function playTomorrowLockedChime(enabled: boolean) {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, 440, 0, 0.25, 0.07, "sine"); // A4
    playTone(ctx, 659.25, 0.09, 0.42, 0.08, "triangle"); // E5
  } catch {
    /* ignore */
  }
}
