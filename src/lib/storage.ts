import { DEFAULT_DAY_START_HOUR, focusDay } from "./dates";
import { emptyData, type Data } from "./model";
import { normalize } from "./normalize";

const STORAGE_KEY = "focus-data-v6";
const PREVIOUS_KEY = "focus-data-v5";

export function loadLocal(now: number = Date.now()): Data {
  const fresh = emptyData(focusDay(now, DEFAULT_DAY_START_HOUR));
  if (typeof window === "undefined") return fresh;
  for (const key of [STORAGE_KEY, PREVIOUS_KEY]) {
    try {
      const raw = window.localStorage.getItem(key);
      const data = raw ? normalize(JSON.parse(raw), now) : null;
      if (data) return data;
    } catch {
      /* unreadable copy: try the next one */
    }
  }
  return fresh;
}

export function saveLocal(data: Data) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* storage full or blocked */
  }
}

/*
 * Rules that keep the data file safe:
 * 1. Nothing is written until the file has been read, or the server confirmed there is none.
 *    Until then the window may show an older local copy, which must never replace the file.
 * 2. At most one write is under way and only the newest state waits behind it, so an older
 *    state can never land last.
 */
let writesEnabled = false;
let writing = false;
let queued: string | null = null;
let onWrite: ((ok: boolean) => void) | null = null;

export function setWritesEnabled(enabled: boolean) {
  writesEnabled = enabled;
  if (!enabled) queued = null;
}

export function setWriteListener(listener: ((ok: boolean) => void) | null) {
  onWrite = listener;
}

async function flush() {
  if (writing || queued === null) return;
  const body = queued;
  queued = null;
  writing = true;
  let ok = false;
  try {
    const res = await window.fetch("/api/data", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    ok = res.ok;
  } catch {
    /* reported below */
  }
  writing = false;
  onWrite?.(ok);
  void flush();
}

export function saveDisk(data: Data) {
  if (!writesEnabled) return;
  queued = JSON.stringify(data);
  void flush();
}

export type DiskRead =
  /** `data` is null when there is no data file yet. */
  | { status: "ready"; data: Data | null }
  /** No disk here (web preview): the browser's storage is all there is. */
  | { status: "unavailable" }
  /** The file exists but could not be read: never write over it. */
  | { status: "error"; message: string };

export async function readDisk(now: number = Date.now()): Promise<DiskRead> {
  let res: Response;
  try {
    res = await window.fetch("/api/data", { headers: { Accept: "application/json" } });
  } catch {
    return { status: "unavailable" };
  }
  const json = (res.headers.get("content-type") ?? "").includes("application/json");
  if (res.status === 404 || (res.ok && !json)) return { status: "unavailable" };
  if (!res.ok) return { status: "error", message: `The data file could not be read.` };
  try {
    const body = (await res.json()) as { exists?: boolean; data?: unknown };
    if (body.exists === false) return { status: "ready", data: null };
    const data = normalize(body.data, now);
    if (data) return { status: "ready", data };
  } catch {
    /* falls through */
  }
  return { status: "error", message: "The data file is not valid Focus data." };
}

/** Suggestions Claude left for the evening plan; null when there are none. */
export async function readProposalFile(): Promise<unknown> {
  try {
    const res = await window.fetch("/api/proposal", { headers: { Accept: "application/json" } });
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) return null;
    return ((await res.json()) as { proposal?: unknown }).proposal ?? null;
  } catch {
    return null;
  }
}

export async function clearProposalFile() {
  try {
    await window.fetch("/api/proposal", { method: "DELETE" });
  } catch {
    /* it is offered again next time */
  }
}
