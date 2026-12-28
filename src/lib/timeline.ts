import { clockLabel, minuteOfDay, parseISO, timeToMinutes } from "./dates";
import { DEFAULT_ESTIMATE, ordersOf, type Data, type FixedEvent } from "./model";

export const EVENING_LENGTH = 30;

export type Piece = {
  key: string;
  kind: "past" | "order" | "event" | "evening";
  title: string;
  /** Minutes since midnight. */
  start: number;
  end: number;
  taskId?: string;
  /** The task to do now. */
  current?: boolean;
};

export const eventsOn = (data: Data, date: string): FixedEvent[] =>
  data.events
    .filter(
      (e) =>
        e.date === date ||
        (e.weekly && date > e.date && parseISO(date).getDay() === parseISO(e.date).getDay()),
    )
    .sort((a, b) => a.start.localeCompare(b.start));

/** What the page says about time: the event that is on, or the next one today. */
export function nextEvent(data: Data, date: string, minute: number) {
  const all = eventsOn(data, date).map((e) => ({
    title: e.title,
    start: timeToMinutes(e.start),
    end: timeToMinutes(e.end),
  }));
  const on = all.find((e) => e.start <= minute && e.end > minute);
  if (on) return { on: true, ...on };
  const next = all.find((e) => e.start > minute);
  return next ? { on: false, ...next } : undefined;
}

/**
 * The day as a ribbon. Tracked work and fixed events stay where they are; open orders flow into
 * the free gaps from now on, so nothing is ever overdue.
 */
export function timeline(
  data: Data,
  date: string,
  now: number,
): { pieces: Piece[]; from: number; to: number; minute: number } {
  const minute = minuteOfDay(now, date);
  const evening = timeToMinutes(data.settings.eveningTime);
  const events: Piece[] = eventsOn(data, date).map((e) => ({
    key: `event-${e.id}`,
    kind: "event",
    title: e.title,
    start: timeToMinutes(e.start),
    end: timeToMinutes(e.end),
  }));
  const past: Piece[] = (data.days[date]?.blocks ?? []).map((b, i) => ({
    key: `past-${i}`,
    kind: "past",
    title: b.title,
    start: minuteOfDay(b.start, date),
    end: Math.max(minuteOfDay(b.start, date) + 2, minuteOfDay(b.end, date)),
  }));

  const orders: Piece[] = [];
  const ahead = events.filter((e) => e.end > minute);
  const running = data.activeTimer.startedAtTimestamp !== null ? data.activeTimer.taskId : null;
  const open = ordersOf(data, date);
  const queue = [...open.filter((t) => t.id === running), ...open.filter((t) => t.id !== running)];
  let t = minute;
  queue.forEach((task, i) => {
    let left = Math.max((task.estimate ?? DEFAULT_ESTIMATE) - task.elapsedSeconds / 60, 10);
    let part = 0;
    while (left > 0.5 && t < evening) {
      const event = ahead.find((e) => e.end > t);
      const gap = Math.max(0, (event ? Math.min(event.start, evening) : evening) - t);
      // Short tasks stay in one piece; slivers of time are left free.
      if (gap < left && (gap < 10 || left <= 30)) {
        if (!event || event.start >= evening) break;
        t = event.end;
        continue;
      }
      const length = Math.min(left, gap);
      orders.push({
        key: `order-${task.id}-${part}`,
        kind: "order",
        title: task.title,
        start: t,
        end: t + length,
        taskId: task.id,
        current: i === 0 && part === 0,
      });
      part += 1;
      t += length;
      left -= length;
    }
  });

  const pieces: Piece[] = [
    ...past,
    ...orders,
    ...events,
    {
      key: "evening",
      kind: "evening" as const,
      title: "Evening session",
      start: evening,
      end: evening + EVENING_LENGTH,
    },
  ].sort((a, b) => a.start - b.start);
  const from = Math.floor(Math.min(8 * 60, minute, ...pieces.map((p) => p.start)) / 60) * 60;
  const to = Math.max(minute, ...pieces.map((p) => p.end)) + 10;
  return { pieces, from: Math.max(0, from), to, minute };
}

export const pieceLabel = (p: Piece) => `${clockLabel(p.start)} ${p.title}`;
