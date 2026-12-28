import { DEFAULT_DAY_START_HOUR } from "./dates";

/** The five orbs a North Star can have. */
export const orbColors = ["sky", "ember", "meadow", "iris", "dawn"] as const;
export type OrbColor = (typeof orbColors)[number];

/** The next finish line on the way to a North Star. One at a time. */
export type Milestone = { title: string; by?: string; reachedOn?: string };

/** A North Star: one of at most three long-term directions. */
export type Star = {
  id: string;
  name: string;
  color: OrbColor;
  archived: boolean;
  why?: string;
  milestone?: Milestone;
  reached?: Milestone[];
};

export type Task = {
  id: string;
  title: string;
  /** The North Star it belongs to; "" while it has none. */
  questId: string;
  done: boolean;
  completedOn?: string;
  /** The day it is planned for. null = waiting. */
  scheduledDate: string | null;
  elapsedSeconds: number;
  /** Tracked seconds per day. */
  timeByDate?: Record<string, number>;
  /** Unbroken 50-minute stretches per day. */
  longByDate?: Record<string, number>;
  /** Rough minutes. Only the day ribbon uses it, never the points. */
  estimate?: number;
  /** Where the work stopped when something else came up. */
  note?: string;
  /** Came in since the last evening session. */
  inbox?: boolean;
  /** Steps from earlier versions. Kept, not shown. */
  checklist?: { id: string; title: string; done: boolean }[];
};

/** 0 = Sunday, as in Date.getDay(). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** 1 = the minimum, 2 = the full goal. `minutes` is the time the full goal counts for. */
export type RoutineLog = { level: 1 | 2; minutes?: number };

/** A recurring task with two bars: a minimum too small to skip, and a goal. */
export type Routine = {
  id: string;
  title: string;
  questId: string;
  min: string;
  goal: string;
  /** How long the full goal takes; that time counts once the goal is reached. */
  goalMinutes: number;
  days: Weekday[];
  /** Days before this one never count as missed. */
  createdOn: string;
  /** Set when it is put to rest; its history stays. */
  archivedOn?: string;
  logsByDate: Record<string, RoutineLog>;
};

/** Something with a set time, such as an exam. Tasks flow around it. */
export type FixedEvent = {
  id: string;
  title: string;
  date: string;
  start: string;
  end: string;
  weekly?: boolean;
};

/** A stretch of tracked work, for the day ribbon. */
export type Block = { taskId: string; title: string; start: number; end: number };

export type Day = {
  /** Focus was open on this day. */
  opened?: boolean;
  /** The day's number 1. */
  firstId?: string;
  /** Planned as a day off: no minimums. */
  off?: boolean;
  /** When the evening session was finished (epoch ms). */
  eveningAt?: number;
  /** Answer to the evening question. */
  answer?: string;
  blocks?: Block[];
};

export type LightName = "morning" | "evening" | "night";

export type Settings = {
  sound: boolean;
  dayStartHour: number;
  /** When the evening session starts, "HH:MM". */
  eveningTime: string;
  light: "auto" | LightName;
  /** Used in the greeting; empty for none. */
  name: string;
};

export type Data = {
  version: 6;
  quests: Star[];
  tasks: Task[];
  routines: Routine[];
  events: FixedEvent[];
  days: Record<string, Day>;
  /** Only one task can run at a time. */
  activeTimer: { taskId: string | null; startedAtTimestamp: number | null };
  settings: Settings;
  /** The first day under the points rules. Earlier days only earn, they never lose. */
  startedOn: string;
  /** The first-run setup was finished or skipped. */
  setupDone: boolean;
};

export const MAX_STARS = 3;
export const MAX_ORDERS = 5;
export const DEFAULT_ESTIMATE = 45;
export const LONG_SESSION = 50 * 60;
export const EVERY_DAY: Weekday[] = [1, 2, 3, 4, 5, 6, 0];

export const DEFAULT_SETTINGS: Settings = {
  sound: true,
  dayStartHour: DEFAULT_DAY_START_HOUR,
  eveningTime: "21:30",
  light: "auto",
  name: "",
};

export function emptyData(today: string): Data {
  return {
    version: 6,
    quests: [],
    tasks: [],
    routines: [],
    events: [],
    days: {},
    activeTimer: { taskId: null, startedAtTimestamp: null },
    settings: DEFAULT_SETTINGS,
    startedOn: today,
    setupDone: false,
  };
}

/** Open tasks planned for `date`, in order. The first one is the current order. */
export const ordersOf = (data: Data, date: string) =>
  data.tasks.filter((t) => !t.done && t.scheduledDate === date);

/** The task to do now: the running one, else the first order of the day. */
export function currentTask(data: Data, today: string): Task | undefined {
  const running =
    data.activeTimer.startedAtTimestamp !== null
      ? data.tasks.find((t) => t.id === data.activeTimer.taskId && !t.done)
      : undefined;
  return running ?? ordersOf(data, today)[0];
}

/** The day's number 1: as planned the evening before, else whatever comes first. */
export function firstOf(data: Data, date: string): Task | undefined {
  const id = data.days[date]?.firstId;
  const planned = id ? data.tasks.find((t) => t.id === id) : undefined;
  return planned ?? ordersOf(data, date)[0];
}

export const activeStars = (data: Data) => data.quests.filter((q) => !q.archived);
export const starOf = (data: Data, id: string) => data.quests.find((q) => q.id === id);
