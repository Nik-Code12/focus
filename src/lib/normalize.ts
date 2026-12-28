import { DEFAULT_DAY_START_HOUR, MAX_DAY_START_HOUR, focusDay, isISO, isTime } from "./dates";
import {
  DEFAULT_SETTINGS,
  EVERY_DAY,
  orbColors,
  type Block,
  type Data,
  type Day,
  type FixedEvent,
  type Milestone,
  type OrbColor,
  type Routine,
  type RoutineLog,
  type Settings,
  type Star,
  type Task,
  type Weekday,
} from "./model";

/**
 * Reads stored data of version 5 or 6 into version 6. Whatever is malformed is dropped or
 * replaced by a default; tasks, tracked time and North Stars always survive.
 */

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter(isObject) : []);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const amount = (v: unknown, max = Number.MAX_SAFE_INTEGER) =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(max, Math.floor(v)) : 0;
const id = (v: unknown) => (typeof v === "string" ? v : "");

/** Colours of version 5 and the orb each one became. */
const OLD_COLORS: Record<string, OrbColor> = {
  violet: "ember",
  teal: "sky",
  green: "meadow",
  rose: "iris",
  glacier: "dawn",
};

function color(v: unknown): OrbColor {
  if (orbColors.includes(v as OrbColor)) return v as OrbColor;
  return OLD_COLORS[String(v)] ?? "sky";
}

function milestone(v: unknown): Milestone | undefined {
  if (!isObject(v)) return undefined;
  const title = text(v["title"], 120);
  if (!title) return undefined;
  return {
    title,
    ...(isISO(v["by"]) ? { by: v["by"] } : {}),
    ...(isISO(v["reachedOn"]) ? { reachedOn: v["reachedOn"] } : {}),
  };
}

function star(v: Raw): Star | null {
  if (!id(v["id"])) return null;
  const why = text(v["why"], 140);
  const current = milestone(v["milestone"]);
  const reached = list(v["reached"])
    .map(milestone)
    .filter((m): m is Milestone => !!m);
  return {
    id: id(v["id"]),
    name: text(v["name"], 60),
    color: color(v["color"]),
    archived: Boolean(v["archived"]),
    ...(why ? { why } : {}),
    ...(current ? { milestone: current } : {}),
    ...(reached.length ? { reached } : {}),
  };
}

function amounts(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (isObject(v))
    for (const [date, n] of Object.entries(v)) if (isISO(date) && amount(n)) out[date] = amount(n);
  return out;
}

export const sum = (o: Record<string, number> | undefined) =>
  Object.values(o ?? {}).reduce((a, b) => a + b, 0);

function task(v: Raw): Task | null {
  if (!id(v["id"])) return null;
  const scheduledDate = isISO(v["scheduledDate"]) ? v["scheduledDate"] : null;
  const completedOn = isISO(v["completedOn"]) ? v["completedOn"] : undefined;
  const timeByDate = amounts(v["timeByDate"]);
  const longByDate = amounts(v["longByDate"]);
  const elapsed = amount(v["elapsedSeconds"]);
  // Very old tasks only stored a total: it belongs to the day they were done or planned for.
  const home = completedOn ?? scheduledDate;
  if (!Object.keys(timeByDate).length && elapsed && home) timeByDate[home] = elapsed;
  const note = text(v["note"], 300);
  const checklist = list(v["checklist"])
    .map((c) => ({ id: id(c["id"]), title: text(c["title"], 200), done: Boolean(c["done"]) }))
    .filter((c) => c.title);
  const estimate = amount(v["estimate"], 24 * 60);
  return {
    id: id(v["id"]),
    title: text(v["title"], 300),
    questId: id(v["questId"]),
    done: Boolean(v["done"]),
    ...(completedOn ? { completedOn } : {}),
    scheduledDate,
    elapsedSeconds: sum(timeByDate) || elapsed,
    ...(Object.keys(timeByDate).length ? { timeByDate } : {}),
    ...(Object.keys(longByDate).length ? { longByDate } : {}),
    ...(estimate ? { estimate } : {}),
    ...(note ? { note } : {}),
    ...(v["inbox"] ? { inbox: true } : {}),
    ...(checklist.length ? { checklist } : {}),
  };
}

function weekdays(v: unknown): Weekday[] {
  const days = Array.isArray(v) ? EVERY_DAY.filter((d) => v.includes(d)) : [];
  return days.length ? days : EVERY_DAY;
}

function routine(v: Raw, today: string): Routine | null {
  const title = text(v["title"], 80);
  if (!id(v["id"]) || !title) return null;
  const goalMinutes = amount(v["goalMinutes"] ?? v["estimatedMinutes"], 600);
  const logsByDate: Record<string, RoutineLog> = {};
  if (isObject(v["logsByDate"]))
    for (const [date, log] of Object.entries(v["logsByDate"])) {
      if (!isISO(date) || !isObject(log)) continue;
      if (log["level"] === 1 || log["level"] === 2) {
        const minutes = amount(log["minutes"], 600);
        logsByDate[date] = { level: log["level"], ...(minutes ? { minutes } : {}) };
      } else if (log["done"]) {
        const minutes = Math.round(amount(log["seconds"]) / 60);
        logsByDate[date] = { level: 2, ...(minutes ? { minutes } : {}) };
      }
    }
  const old = isObject(v["schedule"]) ? v["schedule"] : null;
  const days = old
    ? old["type"] === "weekdays"
      ? weekdays([1, 2, 3, 4, 5])
      : weekdays(old["days"])
    : weekdays(v["days"]);
  const archivedOn = isISO(v["archivedOn"]) ? v["archivedOn"] : v["archived"] ? today : undefined;
  return {
    id: id(v["id"]),
    title,
    questId: id(v["questId"]),
    min: text(v["min"], 40) || "2 minutes",
    goal: text(v["goal"], 40) || (goalMinutes ? `${goalMinutes} minutes` : "The whole thing"),
    goalMinutes,
    days,
    createdOn: isISO(v["createdOn"]) ? v["createdOn"] : today,
    ...(archivedOn ? { archivedOn } : {}),
    logsByDate,
  };
}

function event(v: Raw): FixedEvent | null {
  const title = text(v["title"], 80);
  const { start, end, date } = v;
  if (!id(v["id"]) || !title || !isISO(date) || !isTime(start) || !isTime(end) || end <= start)
    return null;
  return { id: id(v["id"]), title, date, start, end, ...(v["weekly"] ? { weekly: true } : {}) };
}

function day(v: Raw): Day {
  const answer = text(v["answer"], 1000);
  const blocks = list(v["blocks"])
    .map((b) => ({
      taskId: id(b["taskId"]),
      title: text(b["title"], 300),
      start: amount(b["start"]),
      end: amount(b["end"]),
    }))
    .filter((b): b is Block => b.end > b.start && b.start > 0);
  const eveningAt = amount(v["eveningAt"]);
  return {
    ...(v["opened"] ? { opened: true } : {}),
    ...(id(v["firstId"]) ? { firstId: id(v["firstId"]) } : {}),
    ...(v["off"] ? { off: true } : {}),
    ...(eveningAt ? { eveningAt } : {}),
    ...(answer ? { answer } : {}),
    ...(blocks.length ? { blocks } : {}),
  };
}

function settings(v: unknown): Settings {
  const s = isObject(v) ? v : {};
  const hour = s["dayStartHour"];
  const light = s["light"];
  return {
    sound: s["sound"] === undefined ? DEFAULT_SETTINGS.sound : Boolean(s["sound"]),
    dayStartHour:
      typeof hour === "number" && Number.isFinite(hour)
        ? Math.min(MAX_DAY_START_HOUR, Math.max(0, Math.floor(hour)))
        : DEFAULT_DAY_START_HOUR,
    eveningTime: isTime(s["eveningTime"]) ? s["eveningTime"] : DEFAULT_SETTINGS.eveningTime,
    light: light === "morning" || light === "evening" || light === "night" ? light : "auto",
    name: text(s["name"], 40),
  };
}

/** null when `raw` is not Focus data at all. */
export function normalize(raw: unknown, now: number = Date.now()): Data | null {
  if (!isObject(raw) || !Array.isArray(raw["tasks"]) || !Array.isArray(raw["quests"])) return null;
  const prefs = settings(raw["settings"]);
  const today = focusDay(now, prefs.dayStartHour);
  const tasks = list(raw["tasks"])
    .map(task)
    .filter((t): t is Task => !!t);
  const timer = isObject(raw["activeTimer"]) ? raw["activeTimer"] : {};
  const active = tasks.find((t) => t.id === timer["taskId"] && !t.done);
  const startedAt = amount(timer["startedAtTimestamp"]);
  const days: Record<string, Day> = {};
  if (isObject(raw["days"]))
    for (const [date, d] of Object.entries(raw["days"]))
      if (isISO(date) && isObject(d)) days[date] = day(d);
  // Notes of version 5's evening closeouts become answers to the evening question.
  if (isObject(raw["dailyReviews"]))
    for (const [date, r] of Object.entries(raw["dailyReviews"])) {
      const note = isObject(r) ? text(r["note"], 1000) : "";
      if (isISO(date) && note) days[date] = { answer: note, ...days[date] };
    }
  return {
    version: 6,
    quests: list(raw["quests"])
      .map(star)
      .filter((q): q is Star => !!q),
    tasks,
    routines: list(raw["routines"])
      .map((r) => routine(r, today))
      .filter((r): r is Routine => !!r),
    events: list(raw["events"])
      .map(event)
      .filter((e): e is FixedEvent => !!e),
    days,
    activeTimer: {
      taskId: active && startedAt ? active.id : null,
      startedAtTimestamp: active && startedAt ? startedAt : null,
    },
    settings: prefs,
    startedOn: isISO(raw["startedOn"]) ? raw["startedOn"] : today,
    setupDone: Boolean(raw["setupDone"]),
  };
}
