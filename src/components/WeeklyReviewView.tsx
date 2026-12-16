import { useEffect, useMemo, useRef, useState } from "react";
import { Calendar, ChevronDown, Repeat, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useQuest } from "@/components/quest-state";
import {
  addDaysISO,
  computeWeeklyReview,
  formatCompletedSteps,
  formatSignedDurationDelta,
  formatWeekRangeLabel,
  getAvailableReviewWeeks,
  getWeekStartISO,
  isValidDateISO,
  parseLocalDateISO,
  type Quest,
  type WeeklyReviewRating,
} from "@/lib/quest-model";
import {
  averageDivisor,
  formatHoursMinutes,
  recentWeeks,
  safePercent,
  secondsByQuest,
  secondsOnDates,
  weekDaysFrom,
} from "@/lib/analytics";

const MD = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const RATINGS: WeeklyReviewRating[] = [1, 2, 3, 4, 5];
const RATING_LABELS: Record<WeeklyReviewRating, string> = {
  1: "Rough",
  2: "Slow",
  3: "Steady",
  4: "Strong",
  5: "Peak",
};

export function weekRangeLabel(startISO: string): string {
  const a = parseLocalDateISO(startISO);
  const b = parseLocalDateISO(addDaysISO(startISO, 6));
  if (a.getFullYear() !== b.getFullYear()) {
    const withYear = new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    return `${withYear.format(a)} – ${withYear.format(b)}`;
  }
  return a.getMonth() === b.getMonth()
    ? `${MD.format(a)} – ${b.getDate()}`
    : `${MD.format(a)} – ${MD.format(b)}`;
}

const qColor = (q: Quest) => ({ "--quest-color": `var(--${q.color})` }) as React.CSSProperties;

export function WeeklyReviewView({ embedded = false }: { embedded?: boolean }) {
  const {
    tasks,
    routines,
    quests,
    activeQuests,
    weeklyFloorGoal,
    weeklyReviews,
    todayISO,
    saveWeeklyReview,
  } = useQuest();
  const currentStart = getWeekStartISO(todayISO);
  const [weekStart, setWeekStart] = useState(currentStart);
  const [pickerOpen, setPickerOpen] = useState(false);
  const weekOptions = useRef(new Map<string, HTMLButtonElement>());
  const [focusedWeek, setFocusedWeek] = useState(currentStart);
  const [detailDate, setDetailDate] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
  const reviewSurface = useRef<HTMLElement | null>(null);
  const previousWeek = useRef(weekStart);
  const savedTimer = useRef<number | null>(null);
  const [reflectionSaved, setReflectionSaved] = useState(false);

  const flashSaved = () => {
    setReflectionSaved(true);
    if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
    savedTimer.current = window.setTimeout(() => {
      setReflectionSaved(false);
      savedTimer.current = null;
    }, 1800);
  };

  useEffect(() => {
    return () => {
      if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
    };
  }, []);

  useEffect(() => {
    if (previousWeek.current === weekStart) return;
    previousWeek.current = weekStart;
    const surface = reviewSurface.current;
    if (!surface) return;
    surface.classList.remove("review-week-changing");
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    // Restart the brief CSS entrance without remounting controls or losing focus.
    void surface.offsetWidth;
    surface.classList.add("review-week-changing");
  }, [weekStart]);

  const availableWeeks = useMemo(
    () => getAvailableReviewWeeks(tasks, weeklyReviews, todayISO, 4, routines),
    [tasks, routines, weeklyReviews, todayISO],
  );
  const recordedWeekCount = availableWeeks.filter((option) => option.hasActivity).length;

  const completedStepsByWeek = useMemo(() => {
    const counts = new Map<string, number>();
    for (const task of tasks) {
      if (!task.done) continue;
      const d = task.completedOn ?? task.scheduledDate;
      if (!d || !isValidDateISO(d)) continue;
      const ws = getWeekStartISO(d);
      counts.set(ws, (counts.get(ws) ?? 0) + 1);
    }
    for (const routine of routines) {
      for (const [dateISO, log] of Object.entries(routine.logsByDate)) {
        if (!log?.done || !isValidDateISO(dateISO)) continue;
        const ws = getWeekStartISO(dateISO);
        counts.set(ws, (counts.get(ws) ?? 0) + 1);
      }
    }
    return counts;
  }, [tasks, routines]);

  const focusWeekOption = (start: string) => {
    setFocusedWeek(start);
    const element = weekOptions.current.get(start);
    element?.focus({ preventScroll: true });
    element?.scrollIntoView?.({
      block: "center",
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  };

  useEffect(() => {
    if (!availableWeeks.some((w) => w.weekStartISO === weekStart)) {
      setWeekStart(currentStart);
    }
  }, [availableWeeks, currentStart, weekStart]);

  const isCurrent = weekStart === currentStart;
  const days = useMemo(() => weekDaysFrom(weekStart), [weekStart]);

  const review = useMemo(
    () => computeWeeklyReview(tasks, quests, weekStart, weeklyFloorGoal, todayISO, 8, routines),
    [tasks, routines, quests, weekStart, weeklyFloorGoal, todayISO],
  );

  const savedEntry = weeklyReviews[review.weekStartISO];
  const detailDay = review.days.find(
    (day) => day.dateISO === detailDate && day.taskEntries.length > 0,
  );
  const detailVisible = detailOpen && Boolean(detailDay);
  useEffect(() => {
    setDetailOpen(false);
  }, [review.weekStartISO]);
  const [noteDraft, setNoteDraft] = useState(savedEntry?.note ?? "");

  useEffect(() => {
    setNoteDraft(savedEntry?.note ?? "");
  }, [review.weekStartISO, savedEntry?.note]);

  const weekSeconds = secondsOnDates(tasks, days, routines);
  const { byQuest, other } = secondsByQuest(tasks, days, quests, routines);
  const perDay = days.map((d) => ({
    d,
    seconds: secondsOnDates(tasks, [d], routines),
    split: secondsByQuest(tasks, [d], quests, routines),
  }));
  const maxDay = Math.max(0, ...perDay.map((x) => x.seconds));
  const ranked = activeQuests
    .map((q) => ({ q, s: byQuest.get(q.id) ?? 0 }))
    .sort((a, b) => b.s - a.s);
  const topQuest = ranked[0]?.s ?? 0;
  const segments = quests.map((q) => ({ q, s: byQuest.get(q.id) ?? 0 })).filter((x) => x.s > 0);
  const weeks = recentWeeks(tasks, weekStart, 8, routines);
  const avg4 = weeks[weeks.length - 1]?.rollingAverage ?? 0;
  const maxWeek = Math.max(1, ...weeks.map((w) => Math.max(w.seconds, w.rollingAverage)));
  const floorPercent = safePercent(weekSeconds, weeklyFloorGoal * 3600);
  const peakDayLabel = review.peakDay
    ? new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(
        parseLocalDateISO(review.peakDay.dateISO),
      )
    : null;
  const leadingCategory = review.questBreakdown[0];
  const insight =
    weekSeconds === 0
      ? "No completed blocks logged in this week yet"
      : leadingCategory
        ? `Leading North Star: ${quests.find((q) => q.id === leadingCategory.questId)?.name ?? "Uncategorized"} (${Math.round(leadingCategory.sharePercent)}%) · ${review.activeDaysCount} active ${review.activeDaysCount === 1 ? "day" : "days"}`
        : `${formatHoursMinutes(weekSeconds)} logged · ${review.activeDaysCount} active ${review.activeDaysCount === 1 ? "day" : "days"}`;

  const Container = embedded ? "div" : "main";

  return (
    <Container
      ref={reviewSurface as React.RefObject<HTMLDivElement & HTMLElement>}
      className={`${embedded ? "analytics weekly-review embedded-weekly-review" : "main-content analytics weekly-review"} ${weekSeconds === 0 ? "review-empty" : ""}`}
    >
      <div className="page-heading">
        <div className="review-heading-copy">
          {!embedded && <h1>Weekly review</h1>}
          {!embedded && (
            <p className="analytics-sub">How much of the week moved your North Stars forward</p>
          )}
          <p
            className="review-insight"
            role="status"
            aria-live="polite"
            aria-atomic="true"
            title={insight}
          >
            {insight}
          </p>
        </div>
        <div className="review-controls">
          {!isCurrent && (
            <Button
              variant="ghost"
              size="sm"
              className="this-week review-reset-btn"
              onClick={() => setWeekStart(currentStart)}
            >
              <RotateCcw />
              This week
            </Button>
          )}
          <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                className="review-week-trigger"
                aria-label="Select review week"
                aria-expanded={pickerOpen}
              >
                <Calendar />
                <span className="tabular-nums">{review.rangeLabel}</span>
                {review.relativeTag && (
                  <span className="review-week-tag">{review.relativeTag}</span>
                )}
                <ChevronDown className="review-week-chevron" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              side="bottom"
              sideOffset={8}
              className="glass-popover review-week-popover"
              onOpenAutoFocus={(event) => {
                event.preventDefault();
                focusWeekOption(review.weekStartISO);
              }}
            >
              <div className="review-week-history-heading">
                <span>Week history</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {recordedWeekCount} recorded {recordedWeekCount === 1 ? "week" : "weeks"}
                </span>
              </div>
              <div
                className="review-week-scroller"
                role="listbox"
                aria-label="Recorded weeks"
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setPickerOpen(false);
                    return;
                  }
                  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                  event.preventDefault();
                  const index = availableWeeks.findIndex(
                    (option) => option.weekStartISO === focusedWeek,
                  );
                  const nextIndex = Math.max(
                    0,
                    Math.min(
                      availableWeeks.length - 1,
                      index + (event.key === "ArrowDown" ? 1 : -1),
                    ),
                  );
                  const next = availableWeeks[nextIndex];
                  if (next) focusWeekOption(next.weekStartISO);
                }}
              >
                {availableWeeks.map((option) => {
                  const selected = option.weekStartISO === review.weekStartISO;
                  return (
                    <Button
                      key={option.weekStartISO}
                      type="button"
                      variant="ghost"
                      role="option"
                      aria-selected={selected}
                      tabIndex={focusedWeek === option.weekStartISO ? 0 : -1}
                      ref={(element) => {
                        if (element) weekOptions.current.set(option.weekStartISO, element);
                        else weekOptions.current.delete(option.weekStartISO);
                      }}
                      onFocus={() => setFocusedWeek(option.weekStartISO)}
                      className={`review-week-option ${selected ? "selected" : ""} ${option.hasActivity ? "has-activity" : ""}`}
                      onClick={() => {
                        setWeekStart(option.weekStartISO);
                        setPickerOpen(false);
                      }}
                    >
                      <span className="review-week-option-left">
                        <span className="review-week-dot" aria-hidden="true" />
                        <span className="review-week-option-date">
                          <span>{option.rangeLabel}</span>
                          {option.relativeTag && (
                            <span className="review-week-option-rel">{option.relativeTag}</span>
                          )}
                        </span>
                      </span>
                      <span className="review-week-option-time tabular-nums">
                        {option.totalSeconds > 0 ? formatHoursMinutes(option.totalSeconds) : "—"}
                      </span>
                    </Button>
                  );
                })}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      <div className="review-week-content">
        <div className="kpi-row review-kpis">
          <section className="glass-panel review-kpi">
            <h2 className="panel-label">Focus hours</h2>
            <p className="kpi-value review-kpi-value tabular-nums">
              {formatHoursMinutes(weekSeconds)} <span>/ {weeklyFloorGoal}h floor</span>
            </p>
            <div
              className="review-floor-track"
              role="progressbar"
              aria-label="Weekly floor progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, floorPercent)}
              aria-valuetext={`${floorPercent}% of weekly floor`}
            >
              <span style={{ width: `${Math.min(100, Math.max(0, floorPercent))}%` }} />
            </div>
            <div className="review-kpi-footer">
              <span
                className={`review-delta tabular-nums ${review.deltaSeconds > 0 ? "positive" : ""}`}
              >
                {formatSignedDurationDelta(review.deltaSeconds)} vs last week
              </span>
              <span className="review-kpi-caption tabular-nums">{floorPercent}% of floor</span>
            </div>
          </section>
          <section className="glass-panel review-kpi">
            <h2 className="panel-label">Daily average</h2>
            <p className="kpi-value review-kpi-value tabular-nums">
              {formatHoursMinutes(weekSeconds / averageDivisor(weekStart, todayISO))}
            </p>
            <div className="review-kpi-footer review-consistency-footer">
              <div
                className="review-consistency"
                role="img"
                aria-label={review.days
                  .map(
                    (day, i) =>
                      `${DAY_NAMES[i]}: ${day.isFuture ? "upcoming" : day.totalSeconds > 0 || day.completedSteps > 0 ? "active" : "no activity"}`,
                  )
                  .join(", ")}
              >
                {review.days.map((day, i) => (
                  <span
                    key={day.dateISO}
                    className={`review-consistency-day ${!day.isFuture && (day.totalSeconds > 0 || day.completedSteps > 0) ? "active" : ""} ${day.isFuture ? "future" : ""}`}
                    aria-hidden="true"
                  >
                    <i />
                    <span>{DAY_NAMES[i]?.charAt(0)}</span>
                  </span>
                ))}
              </div>
              <span className="review-kpi-caption tabular-nums">
                {review.activeDaysCount} of {review.elapsedDaysInWeek} active{" "}
                {review.elapsedDaysInWeek === 1 ? "day" : "days"}
              </span>
            </div>
          </section>
          <section className="glass-panel review-kpi">
            <h2 className="panel-label">Work completed</h2>
            <p className="kpi-value review-kpi-value tabular-nums">
              {review.completedSteps}{" "}
              <span>{review.completedSteps === 1 ? "step" : "steps"} completed</span>
            </p>
            <div className="review-kpi-footer">
              <span
                className={`review-delta tabular-nums ${review.deltaSteps > 0 ? "positive" : ""}`}
              >
                {review.deltaSteps > 0 ? "+" : ""}
                {review.deltaSteps} vs last week
              </span>
              {review.peakDay && peakDayLabel && (
                <span className="review-kpi-caption tabular-nums">
                  Peak: {peakDayLabel} · {formatHoursMinutes(review.peakDay.totalSeconds)}
                </span>
              )}
            </div>
          </section>
        </div>

        <TooltipProvider delayDuration={80}>
          <div className="review-split">
            <section className="glass-panel review-daily-panel">
              <h2 className="panel-label">Focus hours · per day</h2>
              <div className="day-bars">
                <div className="review-day-grid" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
                {perDay.map((x, i) => (
                  <Tooltip key={x.d}>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        className="day-bar-col"
                        aria-label={`Inspect completed work on ${DAY_NAMES[i]}`}
                        aria-expanded={detailVisible && detailDate === x.d}
                        aria-controls="review-day-details"
                        aria-disabled={(review.days[i]?.taskEntries.length ?? 0) === 0}
                        onClick={(event) => {
                          if (!review.days[i]?.taskEntries.length) return;
                          detailTrigger.current = event.currentTarget;
                          setDetailDate(x.d);
                          setDetailOpen(detailDate !== x.d || !detailOpen);
                        }}
                      >
                        <span className="bar-value tabular-nums">
                          {formatHoursMinutes(x.seconds)}
                        </span>
                        <span className="bar-well">
                          <span
                            className={`bar ${isCurrent && x.d === todayISO ? "is-today" : ""} ${x.seconds === 0 ? "is-empty" : ""}`}
                            style={{
                              height:
                                x.seconds > 0 && maxDay > 0
                                  ? `${Math.max(4, (x.seconds / maxDay) * 100)}%`
                                  : undefined,
                            }}
                          />
                        </span>
                        <span className="bar-label">
                          {DAY_NAMES[i]}
                          {x.d === todayISO && (
                            <i className="review-today-dot" aria-label="Today" />
                          )}
                        </span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent className="glass-tooltip review-day-tooltip">
                      <strong>
                        {DAY_NAMES[i]} · {formatHoursMinutes(x.seconds)}
                      </strong>
                      {quests
                        .filter((q) => (x.split.byQuest.get(q.id) ?? 0) > 0)
                        .map((q) => (
                          <span key={q.id} className="tip-row" style={qColor(q)}>
                            <i className="quest-dot" />
                            {q.name}
                            <b>{formatHoursMinutes(x.split.byQuest.get(q.id) ?? 0)}</b>
                          </span>
                        ))}
                      {x.split.other > 0 && (
                        <span className="tip-row">
                          <i className="quest-dot other" />
                          Other<b>{formatHoursMinutes(x.split.other)}</b>
                        </span>
                      )}
                      {(review.days[i]?.taskEntries.length ?? 0) > 0 && (
                        <div className="review-tooltip-tasks">
                          <span className="review-tooltip-label">Tracked work</span>
                          {review.days[i]?.taskEntries.slice(0, 4).map((entry) => {
                            const quest = quests.find((q) => q.id === entry.questId);
                            return (
                              <span
                                key={entry.id}
                                className="tip-row review-tooltip-task"
                                style={quest ? qColor(quest) : undefined}
                              >
                                <i className={`quest-dot ${quest ? "" : "other"}`} />
                                <span>
                                  {entry.isRoutine && (
                                    <Repeat className="review-routine-icon" aria-hidden="true" />
                                  )}
                                  {entry.title}
                                </span>
                                <b>{formatHoursMinutes(entry.secondsOnDay)}</b>
                              </span>
                            );
                          })}
                          {(review.days[i]?.taskEntries.length ?? 0) > 4 && (
                            <span className="review-tooltip-more">
                              +{(review.days[i]?.taskEntries.length ?? 0) - 4} more
                            </span>
                          )}
                        </div>
                      )}
                      {(review.days[i]?.taskEntries.length ?? 0) === 0 && (
                        <span className="tip-row">No tracked work</span>
                      )}
                    </TooltipContent>
                  </Tooltip>
                ))}
              </div>
              <div
                id="review-day-details"
                className={`review-day-details ${detailVisible ? "open" : ""}`}
                aria-hidden={!detailVisible}
                inert={!detailVisible}
              >
                <div className="review-day-details-inner">
                  {detailDay && (
                    <section
                      className="review-detail-strip"
                      aria-label={`Completed on ${detailDay.weekday}`}
                    >
                      <div className="review-detail-heading">
                        <h3>Work on {detailDay.weekday}</h3>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="review-detail-close"
                          aria-label="Dismiss completed day details"
                          onClick={() => {
                            setDetailOpen(false);
                            detailTrigger.current?.focus({ preventScroll: true });
                          }}
                        >
                          <X />
                        </Button>
                      </div>
                      <ul className="review-detail-tasks">
                        {detailDay.taskEntries.map((entry) => {
                          const quest = quests.find((q) => q.id === entry.questId);
                          return (
                            <li key={entry.id} style={quest ? qColor(quest) : undefined}>
                              <span className="review-detail-title">
                                {entry.isRoutine && (
                                  <Repeat className="review-routine-icon" aria-hidden="true" />
                                )}
                                {entry.title}
                                {entry.isRoutine ? (
                                  <span className="review-detail-status"> · recurring</span>
                                ) : !entry.completedOnDay ? (
                                  <span className="review-detail-status">
                                    {entry.task?.done ? " · partial" : " · in progress"}
                                  </span>
                                ) : null}
                              </span>
                              <span
                                className="quest-badge"
                                style={quest ? qColor(quest) : undefined}
                              >
                                <i className={`quest-dot ${quest ? "" : "other"}`} />
                                {quest?.name ?? "Uncategorized"}
                              </span>
                              <span className="review-detail-time tabular-nums">
                                {formatHoursMinutes(entry.secondsOnDay)}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  )}
                </div>
              </div>
            </section>
            <div className="review-stack">
              <section className="glass-panel">
                <h2 className="panel-label">Hours by North Star</h2>
                <ul className="category-rows">
                  {ranked.map(({ q, s }) => (
                    <li key={q.id} style={qColor(q)}>
                      <span className="cat-name">
                        <i className="quest-dot" />
                        {q.name}
                      </span>
                      <span className="cat-track">
                        <span style={{ width: topQuest > 0 ? `${(s / topQuest) * 100}%` : "0%" }} />
                      </span>
                      <span className="tabular-nums cat-time">{formatHoursMinutes(s)}</span>
                    </li>
                  ))}
                </ul>
                {ranked.length === 0 && (
                  <p className="review-kpi-caption">No North Star activity this week</p>
                )}
              </section>
              <section className="glass-panel">
                <h2 className="panel-label">North Star distribution</h2>
                <div className="segment-bar">
                  {segments.map(({ q, s }) => (
                    <span
                      key={q.id}
                      style={{
                        ...qColor(q),
                        width: `${weekSeconds > 0 ? (s / weekSeconds) * 100 : 0}%`,
                      }}
                      title={`${q.name} · ${formatHoursMinutes(s)}`}
                    />
                  ))}
                  {other > 0 && (
                    <span
                      className="other"
                      style={{ width: `${weekSeconds > 0 ? (other / weekSeconds) * 100 : 0}%` }}
                    />
                  )}
                </div>
                <div className="legend">
                  {segments.map(({ q, s }) => (
                    <span key={q.id} style={qColor(q)}>
                      <i className="quest-dot" />
                      {q.name} · <b className="tabular-nums">{formatHoursMinutes(s)}</b>
                    </span>
                  ))}
                  {other > 0 && (
                    <span>
                      <i className="quest-dot other" />
                      Uncategorized · <b className="tabular-nums">{formatHoursMinutes(other)}</b>
                    </span>
                  )}
                  {weekSeconds === 0 && <span>0m logged this week</span>}
                </div>
              </section>
              <section className="glass-panel review-reflection-panel">
                <div className="review-reflection-head">
                  <h2 className="panel-label">Weekly reflection</h2>
                  <span className="review-reflection-meta">
                    {savedEntry?.rating && (
                      <span className="review-rating-caption">
                        {RATING_LABELS[savedEntry.rating]}
                      </span>
                    )}
                    <span
                      className={`review-saved-badge ${reflectionSaved ? "visible" : ""}`}
                      role="status"
                      aria-live="polite"
                    >
                      {reflectionSaved ? "Saved" : ""}
                    </span>
                  </span>
                </div>
                <div className="review-rating-row" role="group" aria-label="Rate this week">
                  {RATINGS.map((value) => {
                    const active = savedEntry?.rating === value;
                    const label = RATING_LABELS[value];
                    return (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={active}
                        title={`${value} · ${label}`}
                        className={`review-rating-pill ${active ? "selected" : ""}`}
                        onClick={() => {
                          saveWeeklyReview(review.weekStartISO, {
                            rating: active ? null : value,
                          });
                          flashSaved();
                        }}
                      >
                        {value}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  className="review-note-input"
                  aria-label="Weekly reflection note"
                  placeholder="One takeaway or win from this week..."
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  onBlur={() => {
                    if (noteDraft !== (savedEntry?.note ?? "")) {
                      saveWeeklyReview(review.weekStartISO, { note: noteDraft });
                      flashSaved();
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.currentTarget.blur();
                    }
                  }}
                />
              </section>
            </div>
          </div>

          <section className="glass-panel">
            <div className="recent-head">
              <h2 className="panel-label">Focus hours · recent weeks</h2>
              <div className="recent-avg">
                <span>— 4-week average</span>
                <strong className="tabular-nums">
                  {formatHoursMinutes(avg4)} <small>/week</small>
                </strong>
              </div>
            </div>
            <div className="weeks-chart">
              <svg
                className="trend-svg"
                viewBox="0 0 800 160"
                preserveAspectRatio="none"
                aria-hidden
              >
                <line
                  x1="0"
                  x2="800"
                  y1={152 - (avg4 / maxWeek) * 140}
                  y2={152 - (avg4 / maxWeek) * 140}
                  className="trend-ref"
                />
                <polyline
                  className="trend-line"
                  points={weeks
                    .map((w, i) => `${(i + 0.5) * 100},${152 - (w.rollingAverage / maxWeek) * 140}`)
                    .join(" ")}
                />
                {weeks.map((w, i) => (
                  <circle
                    key={w.start}
                    className="trend-dot"
                    cx={(i + 0.5) * 100}
                    cy={152 - (w.rollingAverage / maxWeek) * 140}
                    r="3.5"
                  />
                ))}
              </svg>
              <div className="week-bars">
                {weeks.map((w) => {
                  const rangeText = formatWeekRangeLabel(w.start, todayISO);
                  const weekStepCount = completedStepsByWeek.get(w.start) ?? 0;
                  return (
                    <Tooltip key={w.start}>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          className="week-bar-col"
                          aria-label={`Select week ${rangeText}`}
                          onClick={() => setWeekStart(w.start)}
                        >
                          <span className="bar-well">
                            <span
                              className={`bar week ${w.start === weekStart ? "is-today" : ""} ${w.seconds === 0 ? "is-empty" : ""}`}
                              style={{
                                height:
                                  w.seconds > 0
                                    ? `${Math.max(3, (w.seconds / maxWeek) * 100)}%`
                                    : undefined,
                              }}
                            />
                          </span>
                          <span className="bar-label">{MD.format(parseLocalDateISO(w.start))}</span>
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent className="glass-tooltip">
                        <strong>{rangeText}</strong>
                        <span className="tip-row">{formatHoursMinutes(w.seconds)}</span>
                        <span className="tip-row tabular-nums">
                          {formatCompletedSteps(weekStepCount)}
                        </span>
                        <span className="review-tooltip-hint">Click to inspect</span>
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            </div>
          </section>
        </TooltipProvider>
      </div>
    </Container>
  );
}
