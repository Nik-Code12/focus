import { useEffect, useRef, useState } from "react";
import type { LightName } from "@/lib/model";
import {
  canPaint,
  lightAt,
  lightPalettes,
  orbMode,
  orbPalettes,
  orbPicture,
  paint,
  type OrbName,
} from "@/lib/light";
import { useFocus } from "./focus-state";

const CHANGED = "focus-light";
const root = () => document.documentElement;
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const shownLight = () => (root().dataset["light"] ?? "morning") as LightName;
const sharpness = () => Math.min(1.5, window.devicePixelRatio || 1);

function showLight(light: LightName) {
  const html = root();
  html.classList.add("still");
  html.dataset["light"] = light;
  window.dispatchEvent(new Event(CHANGED));
  requestAnimationFrame(() => requestAnimationFrame(() => html.classList.remove("still")));
}

/** Follows the clock, or stays with the light that was picked. The change is one soft fade. */
export function useLight() {
  const { data, now, loaded } = useFocus();
  const picked = data.settings.light;
  const light = picked === "auto" ? lightAt(new Date(now).getHours()) : picked;
  useEffect(() => {
    if (!loaded) return;
    root().classList.toggle("flat", !canPaint());
    if (shownLight() === light) return;
    if (!document.startViewTransition || calm() || document.hidden) return showLight(light);
    const fade = document.startViewTransition(() => showLight(light));
    // A fade that gets skipped (window hidden, a second change) is fine.
    for (const step of [fade.ready, fade.finished, fade.updateCallbackDone]) step.catch(() => {});
  }, [light, loaded]);
}

/** The folds of light in the task card. They spread with `progress` and flood on a new `burst`. */
export function Fold({
  progress,
  running,
  burst,
}: {
  progress: number;
  running: boolean;
  burst: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef({ progress, running });
  live.current = { progress, running };
  const flood = useRef(0);
  const seen = useRef(burst);
  useEffect(() => {
    if (burst > seen.current) flood.current = 0.001;
    seen.current = burst;
  }, [burst]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !canPaint()) return;
    let shown = live.current.progress;
    let time = 0;
    let last = 0;
    let handle = 0;
    const draw = () =>
      paint(canvas, lightPalettes[shownLight()], {
        time,
        progress: shown,
        burst: flood.current,
        scale: sharpness(),
      });
    const frame = (ms: number) => {
      handle = requestAnimationFrame(frame);
      const { progress: aim, running: runs } = live.current;
      if (ms - last < (runs || flood.current ? 32 : 48)) return;
      const dt = Math.min(0.1, (ms - last) / 1000);
      last = ms;
      const still = calm();
      const moving = Math.abs(aim - shown) > 0.0005 || flood.current > 0;
      shown += (aim - shown) * (still ? 1 : 1 - Math.exp(-dt * 2.4));
      if (flood.current > 0) {
        flood.current += dt * 0.8;
        if (flood.current >= 1.6 || still) flood.current = 0;
      }
      if (!still) time += dt * (runs ? 1.9 : 0.8);
      if (moving || !still) draw();
    };
    draw();
    handle = requestAnimationFrame(frame);
    window.addEventListener("resize", draw);
    window.addEventListener(CHANGED, draw);
    return () => {
      cancelAnimationFrame(handle);
      window.removeEventListener("resize", draw);
      window.removeEventListener(CHANGED, draw);
    };
  }, []);
  return <canvas ref={ref} aria-hidden="true" />;
}

/** A small orb: a still picture of the star's colour. */
export function Orb({ name }: { name: OrbName }) {
  const [src, setSrc] = useState("");
  useEffect(() => setSrc(orbPicture(name)), [name]);
  return src ? <img className="orb" alt="" src={src} /> : <i className="orb" aria-hidden="true" />;
}

/** A large orb that slowly turns. */
export function LivingOrb({ name }: { name: OrbName }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !canPaint()) return;
    let last = 0;
    let time = 20;
    let handle = 0;
    const draw = () =>
      paint(canvas, orbPalettes[name], { time, mode: orbMode(name), scale: sharpness() });
    const frame = (ms: number) => {
      handle = requestAnimationFrame(frame);
      if (ms - last < 48) return;
      time += Math.min(0.1, (ms - last) / 1000) * 0.8;
      last = ms;
      if (!calm()) draw();
    };
    draw();
    handle = requestAnimationFrame(frame);
    window.addEventListener("resize", draw);
    return () => {
      cancelAnimationFrame(handle);
      window.removeEventListener("resize", draw);
    };
  }, [name]);
  return <canvas ref={ref} aria-hidden="true" />;
}
