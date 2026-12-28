import { addDays, focusDay, splitByDay } from "./dates";
import {
  LONG_SESSION,
  MAX_ORDERS,
  MAX_STARS,
  activeStars,
  currentTask,
  firstOf,
  ordersOf,
  type Block,
  type Data,
  type Day,
  type FixedEvent,
  type Routine,
  type Settings,
  type Star,
  type Task,
} from "./model";

/** Pure changes: every action takes the data and returns the new data, or the same object. */

const dayOf = (data: Data, now: number) => focusDay(now, data.settings.dayStartHour);

function patchDay(data: Data, date: string, patch: Partial<Day>): Data {
  return { ...data, days: { ...data.days, [date]: { ...data.days[date], ...patch } } };
}

function patchTask(data: Data, id: string, change: (t: Task) => Task): Data {
  return { ...data, tasks: data.tasks.map((t) => (t.id === id ? change(t) : t)) };
}

const add = (map: Record<string, number> | undefined, key: string, n: number) =>
  n > 0 ? { ...map, [key]: (map?.[key] ?? 0) + n } : { ...map };

/** Pauses up to this long keep a stretch in one piece on the day ribbon. */
const JOIN_GAP = 5 * 60_000;

function addBlock(data: Data, date: string, block: Block): Data {
  const blocks = data.days[date]?.blocks ?? [];
  const last = blocks[blocks.length - 1];
  if (last && last.taskId === block.taskId && block.start - last.end <= JOIN_GAP) {
    const joined = { ...last, end: Math.max(last.end, block.end) };
    return patchDay(data, date, { blocks: [...blocks.slice(0, -1), joined] });
  }
  return patchDay(data, date, { blocks: [...blocks, block] });
}

/** Adds a stretch of work to a task: time and unbroken 50 minutes per day, and the ribbon. */
function track(data: Data, id: string, start: number, end: number, unbroken: boolean): Data {
  const task = data.tasks.find((t) => t.id === id);
  if (!task) return data;
  const hour = data.settings.dayStartHour;
  let time = task.timeByDate;
  let long = task.longByDate;
  let next = data;
  const parts = splitByDay(start, end, hour);
  for (const p of parts) {
    time = add(time, p.date, p.seconds);
    next = addBlock(next, p.date, { taskId: id, title: task.title, start: p.start, end: p.end });
  }
  if (unbroken) {
    const step = LONG_SESSION * 1000;
    for (let at = start + step; at <= end; at += step) long = add(long, focusDay(at, hour), 1);
  }
  const seconds = parts.reduce((a, p) => a + p.seconds, 0);
  if (!seconds) return data;
  return patchTask(next, id, (t) => ({
    ...t,
    elapsedSeconds: t.elapsedSeconds + seconds,
    ...(time ? { timeByDate: time } : {}),
    ...(long && Object.keys(long).length ? { longByDate: long } : {}),
  }));
}

/** Stops the timer and books its time. */
function pause(data: Data, now: number): Data {
  const { taskId, startedAtTimestamp } = data.activeTimer;
  if (!taskId || startedAtTimestamp === null) return data;
  const stopped = { ...data, activeTimer: { taskId: null, startedAtTimestamp: null } };
  return track(stopped, taskId, startedAtTimestamp, now, true);
}

/** The number 1 is settled once work on the day begins, so a later swap doesn't change it. */
function settleFirst(data: Data, date: string): Data {
  if (data.days[date]?.firstId) return data;
  const first = firstOf(data, date);
  return first ? patchDay(data, date, { firstId: first.id }) : data;
}

/** The orders of `date` in the sequence of `ids`, everything else untouched. */
function sequence(tasks: Task[], ids: string[]): Task[] {
  const chosen = ids
    .map((id) => tasks.find((t) => t.id === id))
    .filter((t): t is Task => t !== undefined);
  return [...chosen, ...tasks.filter((t) => !ids.includes(t.id))];
}

export type NewTask = {
  id: string;
  title: string;
  questId: string;
  estimate?: number | undefined;
};

const makeTask = (t: NewTask, scheduledDate: string | null, inbox = false): Task => ({
  id: t.id,
  title: t.title.trim().slice(0, 300),
  questId: t.questId,
  done: false,
  scheduledDate,
  elapsedSeconds: 0,
  ...(t.estimate ? { estimate: t.estimate } : {}),
  ...(inbox ? { inbox: true } : {}),
});

/**
 * The data with the running session booked as if it stopped now. For live readouts only: the
 * points and totals move while the timer runs.
 */
export const withRunning = (data: Data, now: number): Data => pause(data, now);

export const actions = {
  /**
   * The start of a Focus day. Tasks left over from earlier days come along until today is full,
   * the rest waits. After an evening session only the plan counts, so leftovers wait.
   */
  beginDay(data: Data, today: string): Data {
    let next = data.days[today]?.opened ? data : patchDay(data, today, { opened: true });
    const left = data.tasks.filter(
      (t) => !t.done && t.scheduledDate !== null && t.scheduledDate < today,
    );
    if (!left.length) return next;
    // A day that was opened keeps its number 1 for the points, even if nobody started it.
    for (const date of new Set(left.map((t) => t.scheduledDate!)))
      if (next.days[date]?.opened) next = settleFirst(next, date);
    let room = MAX_ORDERS - ordersOf(data, today).length;
    const planned = Boolean(data.days[addDays(today, -1)]?.eveningAt);
    const moved = new Map<string, string | null>();
    for (const t of left) {
      const running = data.activeTimer.taskId === t.id;
      moved.set(t.id, running || (!planned && room-- > 0) ? today : null);
    }
    next = {
      ...next,
      tasks: next.tasks.map((t) =>
        moved.has(t.id) ? { ...t, scheduledDate: moved.get(t.id) ?? null } : t,
      ),
    };
    return next;
  },

  toggle(data: Data, now: number): Data {
    if (data.activeTimer.startedAtTimestamp !== null) return pause(data, now);
    const today = dayOf(data, now);
    const task = currentTask(data, today);
    if (!task) return data;
    return {
      ...settleFirst(data, today),
      activeTimer: { taskId: task.id, startedAtTimestamp: now },
    };
  },

  /** Books only `seconds` of the running session, for a timer that was forgotten. */
  stopAfter(data: Data, seconds: number): Data {
    const started = data.activeTimer.startedAtTimestamp;
    return started === null ? data : pause(data, started + seconds * 1000);
  },

  /** Finishes a task. `minutes` is the honest guess when the timer was not used. */
  finish(data: Data, id: string, now: number, minutes = 0): Data {
    const task = data.tasks.find((t) => t.id === id);
    if (!task || task.done) return data;
    const today = dayOf(data, now);
    let next = settleFirst(data, today);
    if (next.activeTimer.taskId === id) next = pause(next, now);
    if (minutes > 0) next = track(next, id, now - minutes * 60_000, now, false);
    return patchTask(next, id, ({ note: _note, inbox: _inbox, ...t }) => ({
      ...t,
      done: true,
      completedOn: today,
      scheduledDate: t.scheduledDate ?? today,
    }));
  },

  /** Puts an order first. The running task pauses. */
  doFirst(data: Data, id: string, now: number): Data {
    const today = dayOf(data, now);
    const next = settleFirst(pause(data, now), today);
    const ids = ordersOf(next, today).map((t) => t.id);
    if (!ids.includes(id)) return data;
    return { ...next, tasks: sequence(next.tasks, [id, ...ids.filter((x) => x !== id)]) };
  },

  /** Something more important came up: it goes first, with a note on where the work stopped. */
  switchTo(data: Data, task: NewTask, now: number, note = ""): Data {
    if (!task.title.trim()) return data;
    const today = dayOf(data, now);
    const current = currentTask(data, today);
    let next = settleFirst(pause(data, now), today);
    if (current && note.trim())
      next = patchTask(next, current.id, (t) => ({ ...t, note: note.trim().slice(0, 300) }));
    const orders = ordersOf(next, today);
    // The day holds five orders, so the last one makes room and waits.
    const last = orders.length >= MAX_ORDERS ? orders[orders.length - 1] : undefined;
    if (last) next = patchTask(next, last.id, (t) => ({ ...t, scheduledDate: null, inbox: true }));
    return { ...next, tasks: [makeTask(task, today, true), ...next.tasks] };
  },

  /** Something came up that can wait until the evening. */
  keepForTonight(data: Data, task: NewTask): Data {
    if (!task.title.trim() || data.tasks.some((t) => t.id === task.id)) return data;
    return { ...data, tasks: [...data.tasks, makeTask(task, null, true)] };
  },

  /** Adds a task to a day, or to the waiting list when that day is full. */
  addTask(data: Data, task: NewTask, date: string | null): Data {
    if (!task.title.trim() || data.tasks.some((t) => t.id === task.id)) return data;
    const fits = date !== null && ordersOf(data, date).length < MAX_ORDERS;
    return { ...data, tasks: [...data.tasks, makeTask(task, fits ? date : null, !fits)] };
  },

  editTask(
    data: Data,
    id: string,
    patch: { title: string; questId: string; estimate?: number | undefined },
  ): Data {
    const title = patch.title.trim().slice(0, 300);
    if (!title) return data;
    return patchTask(data, id, ({ estimate: _estimate, ...t }) => ({
      ...t,
      title,
      questId: patch.questId,
      ...(patch.estimate ? { estimate: patch.estimate } : {}),
    }));
  },

  deleteTask(data: Data, id: string): Data {
    const running = data.activeTimer.taskId === id;
    return {
      ...data,
      tasks: data.tasks.filter((t) => t.id !== id),
      ...(running ? { activeTimer: { taskId: null, startedAtTimestamp: null } } : {}),
    };
  },

  /**
   * Sets the orders of a day. Open orders of that day that are not in `ids` go back to waiting.
   * The first one becomes the number 1, unless work on that day has already begun.
   */
  plan(data: Data, date: string, ids: string[], now: number): Data {
    const open = ids.filter((id) => data.tasks.some((t) => t.id === id && !t.done));
    const chosen = open.slice(0, MAX_ORDERS);
    const running = data.activeTimer.taskId;
    const today = dayOf(data, now);
    const tasks = data.tasks.map((t) => {
      if (chosen.includes(t.id)) {
        const { inbox: _inbox, ...rest } = t;
        return { ...rest, scheduledDate: date };
      }
      if (!t.done && t.scheduledDate === date && t.id !== running)
        return { ...t, scheduledDate: null };
      return t;
    });
    // Moving today's number 1 to tomorrow doesn't make it disappear from today's points.
    const before = date > today ? settleFirst(data, today) : data;
    let next: Data = { ...before, tasks: sequence(tasks, chosen) };
    const worked = Boolean(next.days[date]?.blocks?.length);
    if (chosen[0] && (date > today || !worked))
      next = patchDay(next, date, { firstId: chosen[0], off: false });
    return next;
  },

  /** Closes the day: the timer stops and everything new has been looked at. */
  finishEvening(data: Data, date: string, now: number, answer: string): Data {
    const next = patchDay(pause(data, now), date, {
      eveningAt: now,
      ...(answer.trim() ? { answer: answer.trim().slice(0, 1000) } : {}),
    });
    return {
      ...next,
      tasks: next.tasks.map((t) => {
        if (!t.inbox) return t;
        const { inbox: _inbox, ...rest } = t;
        return rest;
      }),
    };
  },

  setDayOff(data: Data, date: string, off: boolean): Data {
    return patchDay(data, date, { off });
  },

  /** Ticks a routine's bar. Pressing the reached bar again takes it back one step. */
  setRoutine(data: Data, id: string, date: string, level: 1 | 2): Data {
    return {
      ...data,
      routines: data.routines.map((r) => {
        if (r.id !== id) return r;
        const { [date]: log, ...others } = r.logsByDate;
        const next = log?.level === level ? level - 1 : level;
        if (next === 0) return { ...r, logsByDate: others };
        const entry =
          next === 2
            ? { level: 2 as const, ...(r.goalMinutes ? { minutes: r.goalMinutes } : {}) }
            : { level: 1 as const };
        return { ...r, logsByDate: { ...others, [date]: entry } };
      }),
    };
  },

  /**
   * Adds or changes a routine. When its days change, the old one is put to rest and a new one
   * starts today, so past days keep the points they had.
   */
  saveRoutine(
    data: Data,
    routine: Pick<Routine, "id" | "title" | "questId" | "min" | "goal" | "goalMinutes" | "days">,
    today: string,
    newId: string,
  ): Data {
    const old = data.routines.find((r) => r.id === routine.id);
    if (!old)
      return {
        ...data,
        routines: [...data.routines, { ...routine, createdOn: today, logsByDate: {} }],
      };
    const sameDays = old.days.join() === routine.days.join();
    if ((sameDays && !old.archivedOn) || old.createdOn === today) {
      const { archivedOn: _archived, ...rest } = old;
      const saved = { ...rest, ...routine };
      return { ...data, routines: data.routines.map((r) => (r.id === old.id ? saved : r)) };
    }
    const { [today]: log, ...past } = old.logsByDate;
    const rested = { ...old, archivedOn: old.archivedOn ?? today, logsByDate: past };
    const fresh: Routine = {
      ...routine,
      id: newId,
      createdOn: today,
      logsByDate: log ? { [today]: log } : {},
    };
    return {
      ...data,
      routines: data.routines.flatMap((r) => (r.id === old.id ? [rested, fresh] : [r])),
    };
  },

  restRoutine(data: Data, id: string, today: string): Data {
    return {
      ...data,
      routines: data.routines.map((r) => (r.id === id ? { ...r, archivedOn: today } : r)),
    };
  },

  saveStar(data: Data, star: Omit<Star, "archived" | "reached">): Data {
    if (!star.name.trim()) return data;
    const old = data.quests.find((q) => q.id === star.id);
    if (!old && activeStars(data).length >= MAX_STARS) return data;
    const saved: Star = {
      ...star,
      archived: false,
      ...(old?.reached ? { reached: old.reached } : {}),
    };
    return {
      ...data,
      quests: old
        ? data.quests.map((q) => (q.id === star.id ? saved : q))
        : [...data.quests, saved],
    };
  },

  reachMilestone(data: Data, id: string, today: string): Data {
    return {
      ...data,
      quests: data.quests.map((q) => {
        if (q.id !== id || !q.milestone) return q;
        const { milestone, ...rest } = q;
        return { ...rest, reached: [...(q.reached ?? []), { ...milestone, reachedOn: today }] };
      }),
    };
  },

  restStar(data: Data, id: string): Data {
    return {
      ...data,
      quests: data.quests.map((q) => (q.id === id ? { ...q, archived: true } : q)),
    };
  },

  saveEvent(data: Data, event: FixedEvent): Data {
    const known = data.events.some((e) => e.id === event.id);
    return {
      ...data,
      events: known
        ? data.events.map((e) => (e.id === event.id ? event : e))
        : [...data.events, event],
    };
  },

  deleteEvent(data: Data, id: string): Data {
    return { ...data, events: data.events.filter((e) => e.id !== id) };
  },

  setSettings(data: Data, patch: Partial<Settings>): Data {
    return { ...data, settings: { ...data.settings, ...patch } };
  },

  finishSetup(data: Data): Data {
    return { ...data, setupDone: true };
  },
};
