import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Compass } from "lucide-react";
import { useQuest } from "@/components/quest-state";
import {
  addDaysISO,
  completedStepsForQuest,
  formatCompletedSteps,
  getWeekStartISO,
  routineTotalCompletedCount,
  type Quest,
} from "@/lib/quest-model";
import {
  allTimeSeconds,
  allTimeSecondsByQuest,
  completedCountForQuestOnDates,
  completedCountOnDates,
  formatHoursMinutes,
  safePercent,
  secondsByQuest,
  secondsOnDates,
  weekDaysFrom,
} from "@/lib/analytics";

type Range = "today" | "week" | "all";

const RANGE_OPTIONS: Array<{ id: Range; label: string; caption: string; shareSuffix: string }> = [
  { id: "today", label: "Today", caption: "today", shareSuffix: "of today" },
  { id: "week", label: "This week", caption: "this week", shareSuffix: "of week" },
  { id: "all", label: "All time", caption: "all time", shareSuffix: "of total" },
];

function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(0, ...values);
  const pts = values
    .map(
      (v, i) =>
        `${(i / Math.max(1, values.length - 1)) * 100},${max > 0 ? 28 - (v / max) * 24 : 28}`,
    )
    .join(" ");
  return (
    <svg className="sparkline" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden>
      <polyline points={pts} />
    </svg>
  );
}

/**
 * Focus totals per North Star for today, this week or all time. `embedded` shows it as a
 * section at the top of Review's History tab (opening on All time) instead of a page.
 */
export function OverviewView({ embedded = false }: { embedded?: boolean }) {
  const { tasks, routines, quests, activeQuests, todayISO } = useQuest();
  const navigate = useNavigate();
  const [range, setRange] = useState<Range>(embedded ? "all" : "today");

  const activeRange = RANGE_OPTIONS.find((o) => o.id === range) ?? RANGE_OPTIONS[0]!;
  const currentWeekStart = useMemo(() => getWeekStartISO(todayISO), [todayISO]);
  const weekDays = useMemo(() => weekDaysFrom(currentWeekStart), [currentWeekStart]);
  const recentWeekStarts = useMemo(
    () => Array.from({ length: 8 }, (_, i) => addDaysISO(currentWeekStart, (i - 7) * 7)),
    [currentWeekStart],
  );

  const rangeSeconds = useMemo(() => {
    if (range === "today") return secondsOnDates(tasks, [todayISO], routines);
    if (range === "week") return secondsOnDates(tasks, weekDays, routines);
    return allTimeSeconds(tasks, routines);
  }, [range, tasks, routines, todayISO, weekDays]);

  const rangeCompletedCount = useMemo(() => {
    if (range === "today") return completedCountOnDates(tasks, [todayISO], routines);
    if (range === "week") return completedCountOnDates(tasks, weekDays, routines);
    const historical = quests.reduce(
      (sum, q) =>
        sum +
        (typeof q.historicalCompletedSteps === "number" &&
        Number.isFinite(q.historicalCompletedSteps) &&
        q.historicalCompletedSteps > 0
          ? Math.floor(q.historicalCompletedSteps)
          : 0),
      0,
    );
    const routineDoneTotal = routines.reduce((sum, r) => sum + routineTotalCompletedCount(r), 0);
    return historical + tasks.filter((t) => t.done).length + routineDoneTotal;
  }, [range, tasks, routines, quests, todayISO, weekDays]);

  const secondsMap = useMemo(() => {
    if (range === "today") return secondsByQuest(tasks, [todayISO], quests, routines).byQuest;
    if (range === "week") return secondsByQuest(tasks, weekDays, quests, routines).byQuest;
    return allTimeSecondsByQuest(tasks, quests, routines).byQuest;
  }, [range, tasks, routines, todayISO, weekDays, quests]);

  const questStepsInRange = (q: Quest): number => {
    if (range === "today") return completedCountForQuestOnDates(tasks, q.id, [todayISO], routines);
    if (range === "week") return completedCountForQuestOnDates(tasks, q.id, weekDays, routines);
    return completedStepsForQuest(q, tasks, routines);
  };

  const questSparklineValues = (q: Quest): number[] => {
    if (range === "week") {
      return weekDays.map((d) => secondsByQuest(tasks, [d], [q], routines).byQuest.get(q.id) ?? 0);
    }
    return recentWeekStarts.map(
      (ws) => secondsByQuest(tasks, weekDaysFrom(ws), [q], routines).byQuest.get(q.id) ?? 0,
    );
  };

  const Wrapper = embedded ? "section" : "main";
  return (
    <Wrapper
      className={embedded ? "analytics review-insights" : "main-content analytics"}
      aria-label={embedded ? "Focus totals" : undefined}
    >
      <div className={embedded ? "review-insights-heading" : "page-heading"}>
        <div>{embedded ? <h2>Focus totals</h2> : <h1>Overview</h1>}</div>
        <div className="range-toggle" role="group" aria-label="Timeframe">
          {RANGE_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={range === option.id}
              className={range === option.id ? "active" : ""}
              onClick={() => setRange(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <div className="kpi-row">
        <section className="glass-panel">
          <h2 className="panel-label">Focus hours · {activeRange.caption}</h2>
          <p className="kpi-value tabular-nums">{formatHoursMinutes(rangeSeconds)}</p>
        </section>
        <section className="glass-panel">
          <h2 className="panel-label">North Stars</h2>
          <p className="kpi-value tabular-nums">
            {String(activeQuests.length).padStart(2, "0")} <span>/ 03</span>
          </p>
        </section>
        <section className="glass-panel">
          <h2 className="panel-label">Completed tasks · {activeRange.caption}</h2>
          <p className="kpi-value tabular-nums">{rangeCompletedCount}</p>
        </section>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {activeQuests.map((q) => {
          const questSecs = secondsMap.get(q.id) ?? 0;
          const sharePct = safePercent(questSecs, rangeSeconds);
          const steps = questStepsInRange(q);
          return (
            <button
              type="button"
              key={q.id}
              className="glass-panel category-card"
              style={{ "--quest-color": `var(--${q.color})` } as React.CSSProperties}
              onClick={() => navigate({ to: "/quests" })}
            >
              <div className="category-top">
                <span className="category-icon">
                  <Compass />
                </span>
                <div>
                  <h3>{q.name}</h3>
                  {q.why && <p className="north-star-why-small">{q.why}</p>}
                  <p>{formatCompletedSteps(steps)}</p>
                </div>
              </div>
              <div className="category-bottom">
                <div>
                  <strong className="kpi-value small tabular-nums">
                    {formatHoursMinutes(questSecs)}
                  </strong>
                  <span className="panel-label">{activeRange.label}</span>
                </div>
                <div className="spark-wrap">
                  {range === "today" ? (
                    <span className="overview-share-track" aria-hidden="true">
                      <span style={{ width: `${Math.min(100, Math.max(0, sharePct))}%` }} />
                    </span>
                  ) : (
                    <Sparkline values={questSparklineValues(q)} />
                  )}
                  <span className="tabular-nums">
                    {sharePct}% {activeRange.shareSuffix}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </Wrapper>
  );
}
