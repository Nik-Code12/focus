import { addDaysISO, type DailyReviewEntry } from "@/lib/quest-model";

/** How many calendar days the History trend chart covers, ending today. */
export const HISTORY_TREND_DAYS = 30;

/** One saved closeout on the chart. `day` counts from the first day shown (0). */
export type TrendPoint = {
  dateISO: string;
  day: number;
  /** The day's objective score (0–100), or null for a reflection saved without a scorecard. */
  score: number | null;
  /** The day rating (1–10), or null when the day wasn't rated. */
  rating: number | null;
};

export type HistoryTrend = {
  startISO: string;
  endISO: string;
  days: number;
  points: TrendPoint[];
  /** Runs of consecutive days that have a score: each is drawn as one line, so a missing day leaves a gap. */
  scoreRuns: TrendPoint[][];
  /** The same for day ratings. */
  ratingRuns: TrendPoint[][];
  /** Days to label on the date axis: every 7th day counting back from the last one. */
  ticks: Array<{ day: number; dateISO: string }>;
};

function runsOf(points: TrendPoint[], has: (p: TrendPoint) => boolean): TrendPoint[][] {
  const runs: TrendPoint[][] = [];
  let current: TrendPoint[] = [];
  let lastDay = -2;
  for (const p of points) {
    if (!has(p)) continue;
    if (p.day !== lastDay + 1 && current.length > 0) {
      runs.push(current);
      current = [];
    }
    current.push(p);
    lastDay = p.day;
  }
  if (current.length > 0) runs.push(current);
  return runs;
}

/** Lay out the saved closeouts of the `days` calendar days ending on `endISO`, one slot per day. */
export function buildHistoryTrend(
  reviews: Record<string, DailyReviewEntry>,
  endISO: string,
  days: number = HISTORY_TREND_DAYS,
): HistoryTrend {
  const startISO = addDaysISO(endISO, -(days - 1));
  const points: TrendPoint[] = [];
  for (let day = 0; day < days; day += 1) {
    const dateISO = addDaysISO(startISO, day);
    const entry = reviews[dateISO];
    if (!entry) continue;
    const score = entry.snapshot ? entry.snapshot.score : null;
    const rating = typeof entry.rating === "number" ? entry.rating : null;
    if (score === null && rating === null) continue;
    points.push({ dateISO, day, score, rating });
  }
  const ticks: HistoryTrend["ticks"] = [];
  for (let day = days - 1; day >= 0; day -= 7)
    ticks.unshift({ day, dateISO: addDaysISO(startISO, day) });
  return {
    startISO,
    endISO,
    days,
    points,
    scoreRuns: runsOf(points, (p) => p.score !== null),
    ratingRuns: runsOf(points, (p) => p.rating !== null),
    ticks,
  };
}
