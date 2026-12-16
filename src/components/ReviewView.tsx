import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronDown,
  History,
  Lock,
  Minus,
  Plus,
  Sparkles,
  Star,
  Unlock,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQuest } from "@/components/quest-state";
import { QuestBadge } from "@/components/quest-workspace";
import { OverviewView } from "@/components/OverviewView";
import { WeeklyReviewView } from "@/components/WeeklyReviewView";
import {
  addDaysISO,
  formatLongDate,
  formatShortDateLabel,
  MAX_NORTH_STARS,
  MAX_OPEN_TASKS_PER_DAY,
  parseInlineQuestTag,
  parseLocalDateISO,
  scoreLabel,
  type DailyReviewEntry,
  type Quest,
} from "@/lib/quest-model";
import { formatHoursMinutes, safePercent } from "@/lib/analytics";
import { buildHistoryTrend, type HistoryTrend, type TrendPoint } from "@/lib/history-trend";

export type ReviewTab = "today" | "history" | "weekly";

/** How each Review tab is named in the address, e.g. `/review?tab=week`. */
export const REVIEW_TAB_PARAMS = { today: "closeout", weekly: "week", history: "history" } as const;
export type ReviewTabParam = (typeof REVIEW_TAB_PARAMS)[ReviewTab];

export function reviewTabFromParam(param: unknown): ReviewTab | undefined {
  const entry = Object.entries(REVIEW_TAB_PARAMS).find(([, p]) => p === param);
  return entry ? (entry[0] as ReviewTab) : undefined;
}

const RATINGS_10 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
const MONTH_FMT = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });
const MONTH_DAY_FMT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const SHORT_DAY_FMT = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
});

const qColor = (q?: Quest) =>
  ({ "--quest-color": `var(--${q?.color ?? "glacier"})` }) as React.CSSProperties;

function ScoreRing({ score, size = 76 }: { score: number; size?: number }) {
  const clamped = Math.min(100, Math.max(0, Math.round(score)));
  const stroke = size >= 64 ? 6 : 4;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div
      className={`score-ring ${clamped >= 80 ? "is-strong" : ""}`}
      style={{ width: size, height: size }}
      aria-label={`Objective score ${clamped} out of 100`}
    >
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="score-ring-bg" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} />
        <circle
          className="score-ring-fill"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - clamped / 100)}
        />
      </svg>
      <span className="score-ring-num tabular-nums">{clamped}</span>
    </div>
  );
}

function DailyCloseoutTab() {
  const {
    tasks,
    quests,
    activeQuests,
    todayISO,
    todayScorecard,
    dailyFloorGoal,
    setDailyFloorGoal,
    dailyReviews,
    saveDailyReview,
    lockTomorrow,
    unlockDailyReview,
    moveTaskToDate,
    carryOverUnfinished,
    complete,
    addTask,
    canScheduleOnDate,
    openCountForDate,
    lastSelectedQuestId,
    setLastSelectedQuestId,
  } = useQuest();

  const tomorrowISO = useMemo(() => addDaysISO(todayISO, 1), [todayISO]);
  const saved = dailyReviews[todayISO];
  const isLocked = Boolean(saved?.lockedAt);

  const [plusDraft, setPlusDraft] = useState("");
  const [minusDraft, setMinusDraft] = useState("");
  const [noteDraft, setNoteDraft] = useState(saved?.note ?? "");
  const [savedFlash, setSavedFlash] = useState(false);
  const [editingFloor, setEditingFloor] = useState(false);
  const [floorDraft, setFloorDraft] = useState(String(dailyFloorGoal));

  const [tomorrowDraft, setTomorrowDraft] = useState("");
  const [showBacklogPicker, setShowBacklogPicker] = useState(false);

  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setNoteDraft(saved?.note ?? "");
  }, [todayISO, saved?.note]);

  useEffect(() => {
    setFloorDraft(String(dailyFloorGoal));
  }, [dailyFloorGoal]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    };
  }, []);

  const flashSaved = () => {
    setSavedFlash(true);
    if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    savedTimerRef.current = window.setTimeout(() => {
      setSavedFlash(false);
      savedTimerRef.current = null;
    }, 1600);
  };

  const unfinishedToday = useMemo(
    () => tasks.filter((t) => !t.done && t.scheduledDate === todayISO),
    [tasks, todayISO],
  );
  const tomorrowTasks = useMemo(
    () => tasks.filter((t) => !t.done && t.scheduledDate === tomorrowISO),
    [tasks, tomorrowISO],
  );
  const backlogPending = useMemo(
    () => tasks.filter((t) => !t.done && t.scheduledDate === null),
    [tasks],
  );

  const [firstMoveId, setFirstMoveId] = useState<string | null>(
    saved?.firstMoveTaskId ?? tomorrowTasks[0]?.id ?? null,
  );

  // Adopt the saved First Move only when it changes (on load or after locking), never on
  // every render: otherwise, after unlocking, it would undo each new pick immediately.
  useEffect(() => {
    if (saved?.firstMoveTaskId) setFirstMoveId(saved.firstMoveTaskId);
  }, [saved?.firstMoveTaskId]);

  // Keep the pick pointing at a task that is still on tomorrow's list.
  useEffect(() => {
    if (!firstMoveId || !tomorrowTasks.some((t) => t.id === firstMoveId)) {
      setFirstMoveId(tomorrowTasks[0]?.id ?? null);
    }
  }, [tomorrowTasks, firstMoveId]);

  const inlineTag = useMemo(
    () => parseInlineQuestTag(tomorrowDraft, activeQuests),
    [tomorrowDraft, activeQuests],
  );
  const defaultQuestId = activeQuests.some((q) => q.id === lastSelectedQuestId)
    ? lastSelectedQuestId
    : (activeQuests[0]?.id ?? "");
  const selectedQuestId = inlineTag.quest?.id ?? defaultQuestId;

  const plusList = saved?.plus ?? [];
  const minusList = saved?.minus ?? [];

  const addChip = (kind: "plus" | "minus") => {
    const raw = (kind === "plus" ? plusDraft : minusDraft).trim();
    if (!raw) return;
    if (kind === "plus") {
      saveDailyReview(todayISO, { plus: [...plusList, raw] });
      setPlusDraft("");
    } else {
      saveDailyReview(todayISO, { minus: [...minusList, raw] });
      setMinusDraft("");
    }
    flashSaved();
  };

  const removeChip = (kind: "plus" | "minus", index: number) => {
    if (kind === "plus") {
      saveDailyReview(todayISO, { plus: plusList.filter((_, i) => i !== index) });
    } else {
      saveDailyReview(todayISO, { minus: minusList.filter((_, i) => i !== index) });
    }
    flashSaved();
  };

  const addTomorrowTask = () => {
    const clean = inlineTag.cleanTitle;
    if (!clean || !canScheduleOnDate(tomorrowISO)) return;
    addTask(clean, tomorrowISO, "bottom", selectedQuestId);
    setTomorrowDraft("");
  };

  const splitTotal = Object.values(todayScorecard.byNorthStar).reduce((a, b) => a + b, 0);
  const splitSegments = quests
    .map((q) => ({ q, secs: todayScorecard.byNorthStar[q.id] ?? 0 }))
    .filter((x) => x.secs > 0);
  const splitOther = todayScorecard.byNorthStar["__none__"] ?? 0;

  const tomorrowFull = !canScheduleOnDate(tomorrowISO);
  const tomorrowOpenCount = openCountForDate(tomorrowISO);

  return (
    <div className="closeout-layout">
      {/* Step 1: Automatic Objective Scorecard */}
      <section className="glass-panel closeout-section">
        <div className="closeout-section-head">
          <div>
            <span className="closeout-step-tag">Step 1 · Objective scorecard</span>
            <h2>{formatLongDate(todayISO)}</h2>
          </div>
          {isLocked && (
            <span className="closeout-locked-badge">
              <Lock aria-hidden="true" />
              Locked in
            </span>
          )}
        </div>

        <div className="scorecard-grid">
          <div className="scorecard-score-card">
            <ScoreRing score={todayScorecard.score} size={78} />
            <div className="scorecard-score-meta">
              <span className="panel-label">Day score</span>
              <strong>{scoreLabel(todayScorecard.score)}</strong>
              <span className="scorecard-caption">50% execution · 50% focus floor</span>
            </div>
          </div>

          <div className="scorecard-metric-card">
            <span className="panel-label">Execution</span>
            <p className="scorecard-metric-val tabular-nums">
              {todayScorecard.completedCount} <span>/ {todayScorecard.plannedCount} planned</span>
            </p>
            <div className="review-floor-track">
              <span
                style={{
                  width: `${todayScorecard.executionPercent ?? 0}%`,
                }}
              />
            </div>
            <span className="scorecard-caption tabular-nums">
              {todayScorecard.executionPercent === null
                ? "Nothing planned yet"
                : `${todayScorecard.executionPercent}% completed`}
            </span>
          </div>

          <div className="scorecard-metric-card">
            <div className="scorecard-floor-head">
              <span className="panel-label">Focus floor</span>
              {!editingFloor ? (
                <button
                  type="button"
                  className="floor-target-btn scorecard-edit-btn"
                  onClick={() => setEditingFloor(true)}
                >
                  Edit {dailyFloorGoal}h
                </button>
              ) : (
                <form
                  className="scorecard-floor-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsed = Number(floorDraft);
                    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 24) {
                      setDailyFloorGoal(parsed);
                      setEditingFloor(false);
                    }
                  }}
                >
                  <input
                    type="number"
                    min={0.5}
                    max={24}
                    step={0.5}
                    aria-label="Daily floor hours"
                    value={floorDraft}
                    onChange={(e) => setFloorDraft(e.target.value)}
                    autoFocus
                  />
                  <Button type="submit" size="sm">
                    Save
                  </Button>
                </form>
              )}
            </div>
            <p className="scorecard-metric-val tabular-nums">
              {formatHoursMinutes(todayScorecard.focusSeconds)}{" "}
              <span>/ {dailyFloorGoal}h floor</span>
            </p>
            <div className="review-floor-track">
              <span
                style={{
                  width: `${Math.min(100, todayScorecard.floorPercent)}%`,
                }}
              />
            </div>
            <span className="scorecard-caption tabular-nums">
              {todayScorecard.floorPercent}% of daily floor
            </span>
          </div>
        </div>

        <div className="scorecard-balance">
          <span className="panel-label">North Star balance</span>
          <div className="segment-bar">
            {splitSegments.map(({ q, secs }) => (
              <span
                key={q.id}
                style={{
                  ...qColor(q),
                  width: `${splitTotal > 0 ? (secs / splitTotal) * 100 : 0}%`,
                }}
                title={`${q.name} · ${formatHoursMinutes(secs)}`}
              />
            ))}
            {splitOther > 0 && (
              <span
                className="other"
                style={{ width: `${splitTotal > 0 ? (splitOther / splitTotal) * 100 : 0}%` }}
              />
            )}
          </div>
          <div className="legend">
            {splitSegments.map(({ q, secs }) => (
              <span key={q.id} style={qColor(q)}>
                <i className="quest-dot" />
                {q.name} · <b className="tabular-nums">{formatHoursMinutes(secs)}</b> (
                {safePercent(secs, splitTotal)}%)
              </span>
            ))}
            {splitOther > 0 && (
              <span>
                <i className="quest-dot other" />
                Uncategorized · <b className="tabular-nums">{formatHoursMinutes(splitOther)}</b>
              </span>
            )}
            {splitTotal === 0 && <span>No focused minutes logged yet today</span>}
          </div>
        </div>
      </section>

      {/* Step 2: Subjective Judgment */}
      <section className="glass-panel closeout-section">
        <div className="closeout-section-head">
          <div>
            <span className="closeout-step-tag">Step 2 · Your judgment</span>
            <h2>How did the day actually feel?</h2>
          </div>
          <span
            className={`review-saved-badge ${savedFlash ? "visible" : ""}`}
            role="status"
            aria-live="polite"
          >
            {savedFlash ? "Saved" : ""}
          </span>
        </div>

        <div className="closeout-rating-block">
          <div className="closeout-rating-head">
            <span className="panel-label">Overall day rating (1–10)</span>
            {saved?.rating && (
              <span className="closeout-rating-compare tabular-nums">
                You: <b>{saved.rating}/10</b> · Numbers: <b>{todayScorecard.score}/100</b>
              </span>
            )}
          </div>
          <div className="daily-rating-row" role="group" aria-label="Rate today from 1 to 10">
            {RATINGS_10.map((val) => {
              const active = saved?.rating === val;
              return (
                <button
                  key={val}
                  type="button"
                  aria-pressed={active}
                  className={`review-rating-pill daily-rating-pill ${active ? "selected" : ""}`}
                  onClick={() => {
                    saveDailyReview(todayISO, { rating: active ? null : val });
                    flashSaved();
                  }}
                >
                  {val}
                </button>
              );
            })}
          </div>
        </div>

        <div className="plus-minus-grid">
          <div className="chip-column is-plus">
            <label className="panel-label" htmlFor="closeout-plus-input">
              <Plus aria-hidden="true" /> What went well
            </label>
            <div className="chip-list">
              {plusList.map((text, idx) => (
                <span key={`${text}-${idx}`} className="review-chip is-plus">
                  <span>+ {text}</span>
                  <button
                    type="button"
                    aria-label={`Remove positive point: ${text}`}
                    onClick={() => removeChip("plus", idx)}
                  >
                    <X />
                  </button>
                </span>
              ))}
            </div>
            <div className="chip-input-row">
              <input
                id="closeout-plus-input"
                type="text"
                value={plusDraft}
                placeholder="e.g. finished lab early (Enter)"
                onChange={(e) => setPlusDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addChip("plus");
                  }
                }}
              />
              {plusDraft.trim() && (
                <Button type="button" variant="ghost" size="sm" onClick={() => addChip("plus")}>
                  Add
                </Button>
              )}
            </div>
          </div>

          <div className="chip-column is-minus">
            <label className="panel-label" htmlFor="closeout-minus-input">
              <Minus aria-hidden="true" /> What got in the way
            </label>
            <div className="chip-list">
              {minusList.map((text, idx) => (
                <span key={`${text}-${idx}`} className="review-chip is-minus">
                  <span>− {text}</span>
                  <button
                    type="button"
                    aria-label={`Remove friction point: ${text}`}
                    onClick={() => removeChip("minus", idx)}
                  >
                    <X />
                  </button>
                </span>
              ))}
            </div>
            <div className="chip-input-row">
              <input
                id="closeout-minus-input"
                type="text"
                value={minusDraft}
                placeholder="e.g. scrolled phone after lunch (Enter)"
                onChange={(e) => setMinusDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addChip("minus");
                  }
                }}
              />
              {minusDraft.trim() && (
                <Button type="button" variant="ghost" size="sm" onClick={() => addChip("minus")}>
                  Add
                </Button>
              )}
            </div>
          </div>
        </div>

        <div className="closeout-note-wrap">
          <label className="panel-label" htmlFor="closeout-note-input">
            One-line note (optional)
          </label>
          <input
            id="closeout-note-input"
            type="text"
            className="review-note-input"
            placeholder="Anything worth remembering about today..."
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onBlur={() => {
              if (noteDraft !== (saved?.note ?? "")) {
                saveDailyReview(todayISO, { note: noteDraft });
                flashSaved();
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
        </div>
      </section>

      {/* Step 3: Prime Tomorrow */}
      <section className="glass-panel closeout-section">
        <div className="closeout-section-head">
          <div>
            <span className="closeout-step-tag">Step 3 · Prime tomorrow</span>
            <h2>
              Set up {formatShortDateLabel(tomorrowISO)}{" "}
              <span className="cap-pill tabular-nums">
                {tomorrowOpenCount}/{MAX_OPEN_TASKS_PER_DAY}
              </span>
            </h2>
          </div>
        </div>

        {unfinishedToday.length > 0 && (
          <div className="triage-block">
            <span className="panel-label">Unfinished from today ({unfinishedToday.length})</span>
            <ul className="triage-list">
              {unfinishedToday.map((task) => (
                <li key={task.id} className="triage-row">
                  <div className="triage-task-info">
                    <span className="triage-task-title">{task.title}</span>
                    <QuestBadge questId={task.questId} />
                  </div>
                  <div className="triage-actions">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={tomorrowFull}
                      onClick={() => carryOverUnfinished(task.id, tomorrowISO)}
                    >
                      <ArrowRight /> Tomorrow
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => carryOverUnfinished(task.id, null)}
                    >
                      Backlog
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => complete(task.id)}
                    >
                      <Check /> Done enough
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="tomorrow-plan-block">
          {!tomorrowFull ? (
            <form
              className="task-input closeout-tomorrow-input"
              onSubmit={(e) => {
                e.preventDefault();
                addTomorrowTask();
              }}
            >
              <Plus aria-hidden="true" />
              <input
                aria-label="Add task for tomorrow"
                placeholder="Add a task for tomorrow... (or #1 #2 #3)"
                value={tomorrowDraft}
                onChange={(e) => setTomorrowDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.altKey && (e.key === "1" || e.key === "2" || e.key === "3")) {
                    const picked = activeQuests[Number(e.key) - 1];
                    if (picked) {
                      e.preventDefault();
                      setLastSelectedQuestId(picked.id);
                    }
                  }
                }}
              />
              <div
                className="north-star-dots"
                role="radiogroup"
                aria-label="North Star for tomorrow task"
              >
                {activeQuests.slice(0, MAX_NORTH_STARS).map((q, idx) => {
                  const selected = q.id === selectedQuestId;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={`${q.name} (#${idx + 1})`}
                      className={`north-star-dot-pill ${selected ? "selected" : ""}`}
                      style={qColor(q)}
                      onClick={() => setLastSelectedQuestId(q.id)}
                    >
                      <span className="quest-dot" />
                      {selected && <span className="north-star-dot-name">{q.name}</span>}
                    </button>
                  );
                })}
              </div>
            </form>
          ) : (
            <div className="task-input is-capped">
              <Lock className="cap-lock-icon" aria-hidden="true" />
              <span className="cap-locked-text">
                Tomorrow is at {MAX_OPEN_TASKS_PER_DAY}/{MAX_OPEN_TASKS_PER_DAY} open tasks
              </span>
            </div>
          )}

          {tomorrowTasks.length > 0 ? (
            <div className="first-move-list">
              <span className="panel-label">Star your #1 First Move for tomorrow morning</span>
              <ul>
                {tomorrowTasks.map((task) => {
                  const isFirst = firstMoveId === task.id;
                  return (
                    <li key={task.id} className={`first-move-item ${isFirst ? "is-first" : ""}`}>
                      <button
                        type="button"
                        className={`first-move-star ${isFirst ? "selected" : ""}`}
                        aria-pressed={isFirst}
                        aria-label={`Set ${task.title} as #1 First Move`}
                        onClick={() => setFirstMoveId(task.id)}
                      >
                        <Star />
                      </button>
                      <span className="first-move-title">{task.title}</span>
                      <QuestBadge questId={task.questId} />
                      {isFirst && <span className="first-move-chip">#1 First Move</span>}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <p className="scorecard-caption">
              Add 1–5 tasks above (or pull from Backlog below) so tomorrow starts on rails.
            </p>
          )}

          {backlogPending.length > 0 && !tomorrowFull && (
            <div className="closeout-backlog-pull">
              <button
                type="button"
                className="plan-done-toggle"
                aria-expanded={showBacklogPicker}
                onClick={() => setShowBacklogPicker((v) => !v)}
              >
                <span>Pull from Backlog ({backlogPending.length})</span>
                <ChevronDown
                  className={`plan-done-chevron ${showBacklogPicker ? "expanded" : ""}`}
                />
              </button>
              {showBacklogPicker && (
                <ul className="closeout-backlog-list">
                  {backlogPending.slice(0, 10).map((task) => (
                    <li key={task.id}>
                      <span>{task.title}</span>
                      <QuestBadge questId={task.questId} />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={tomorrowFull}
                        onClick={() => moveTaskToDate(task.id, tomorrowISO, false)}
                      >
                        + Tomorrow
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="closeout-lock-footer">
          {isLocked ? (
            <div className="closeout-locked-summary">
              <div className="closeout-locked-copy">
                <Sparkles aria-hidden="true" />
                <div>
                  <strong>Tomorrow is locked in.</strong>
                  <span>
                    {saved?.firstMoveTitle
                      ? `First move queued: “${saved.firstMoveTitle}”`
                      : "Open Focus tomorrow and press Start."}
                  </span>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => unlockDailyReview(todayISO)}
              >
                <Unlock />
                Edit lock
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              className="lock-tomorrow-btn"
              onClick={() => lockTomorrow(todayISO, firstMoveId)}
            >
              <Lock />
              Lock in tomorrow
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}

/** Horizontal position (percent) of day `day` of `days`; a small margin keeps edge dots whole. */
const trendX = (day: number, days: number) => 1.5 + (days > 1 ? (day / (days - 1)) * 97 : 48.5);
/** Vertical position in the 0–130 chart box of a 0–100 value (top 15, bottom 115). */
const trendY = (value: number) => 115 - value;
const CHART_HEIGHT = 130;

/**
 * Score and day rating over the last 30 calendar days. The lines are an SVG stretched to the
 * panel's width; the dots are HTML on top, so they stay round at any width.
 */
function HistoryTrendChart({ trend }: { trend: HistoryTrend }) {
  const { days, points, scoreRuns, ratingRuns, ticks, endISO } = trend;
  const x = (day: number) => trendX(day, days);
  const line = (run: TrendPoint[], value: (p: TrendPoint) => number) =>
    run.map((p) => `${x(p.day)},${trendY(value(p))}`).join(" ");
  const dayLabel = (dateISO: string) => MONTH_DAY_FMT.format(parseLocalDateISO(dateISO));
  const scored = points.filter((p) => p.score !== null).length;

  return (
    <div className="history-chart">
      <div
        className="history-chart-plot"
        role="img"
        aria-label={`Score and day rating for the last ${days} days: ${scored} scored closeouts`}
      >
        <svg
          className="history-chart-svg"
          viewBox={`0 0 100 ${CHART_HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {[115, 65, 15].map((y) => (
            <line key={y} x1="0" x2="100" y1={y} y2={y} className="history-grid-line" />
          ))}
          {scoreRuns
            .filter((run) => run.length > 1)
            .map((run) => (
              <polyline
                key={`s-${run[0]?.dateISO}`}
                className="history-line-score"
                points={line(run, (p) => p.score ?? 0)}
              />
            ))}
          {ratingRuns
            .filter((run) => run.length > 1)
            .map((run) => (
              <polyline
                key={`r-${run[0]?.dateISO}`}
                className="history-line-rating"
                points={line(run, (p) => (p.rating ?? 0) * 10)}
              />
            ))}
        </svg>
        {points.map((p) => {
          const label = dayLabel(p.dateISO);
          return (
            <span key={p.dateISO} aria-hidden="true">
              {p.score !== null && (
                <span
                  className="history-dot is-score"
                  style={{
                    left: `${x(p.day)}%`,
                    top: `${(trendY(p.score) / CHART_HEIGHT) * 100}%`,
                  }}
                  title={`${label} · score ${p.score}/100`}
                />
              )}
              {p.rating !== null && (
                <span
                  className="history-dot is-rating"
                  style={{
                    left: `${x(p.day)}%`,
                    top: `${(trendY(p.rating * 10) / CHART_HEIGHT) * 100}%`,
                  }}
                  title={`${label} · rated ${p.rating}/10`}
                />
              )}
            </span>
          );
        })}
        {points.length === 0 && (
          <p className="history-chart-empty">No closeouts in the last {days} days</p>
        )}
      </div>
      <div className="history-chart-axis" aria-hidden="true">
        {ticks.map((t) => (
          <span
            key={t.dateISO}
            className={t.dateISO === endISO ? "is-last" : ""}
            style={{ left: `${x(t.day)}%` }}
          >
            {t.dateISO === endISO ? "Today" : dayLabel(t.dateISO)}
          </span>
        ))}
      </div>
    </div>
  );
}

function ReviewHistoryTab() {
  const { dailyReviews, quests, todayISO } = useQuest();
  const [selectedMonth, setSelectedMonth] = useState<string>("all");
  const [expandedDate, setExpandedDate] = useState<string | null>(null);

  const entries = useMemo(() => {
    return Object.entries(dailyReviews)
      .map(([dateISO, entry]) => ({ dateISO, entry }))
      .sort((a, b) => (a.dateISO < b.dateISO ? 1 : a.dateISO > b.dateISO ? -1 : 0));
  }, [dailyReviews]);

  const months = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ key: string; label: string }> = [];
    for (const { dateISO } of entries) {
      const key = dateISO.slice(0, 7);
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ key, label: MONTH_FMT.format(parseLocalDateISO(`${key}-01`)) });
    }
    return list;
  }, [entries]);

  const filtered = useMemo(
    () =>
      selectedMonth === "all"
        ? entries
        : entries.filter((e) => e.dateISO.startsWith(selectedMonth)),
    [entries, selectedMonth],
  );

  // The last 30 calendar days, one slot per day, so days without a closeout show as gaps.
  const trend = useMemo(() => buildHistoryTrend(dailyReviews, todayISO), [dailyReviews, todayISO]);

  const avgScore = useMemo(() => {
    const scored = entries.filter((e) => e.entry.snapshot);
    if (scored.length === 0) return null;
    return Math.round(
      scored.reduce((sum, e) => sum + (e.entry.snapshot?.score ?? 0), 0) / scored.length,
    );
  }, [entries]);

  const avgRating = useMemo(() => {
    const rated = entries.filter((e) => typeof e.entry.rating === "number");
    if (rated.length === 0) return null;
    return (rated.reduce((sum, e) => sum + (e.entry.rating ?? 0), 0) / rated.length).toFixed(1);
  }, [entries]);

  const questMap = useMemo(() => new Map(quests.map((q) => [q.id, q])), [quests]);

  if (entries.length === 0) {
    return (
      <section className="glass-panel history-empty">
        <History aria-hidden="true" />
        <h2>No saved daily reviews yet</h2>
        <p>
          Complete your first 90-second closeout in the <b>Closeout</b> tab — your scorecards,
          ratings, and + / − notes will appear here over time.
        </p>
      </section>
    );
  }

  return (
    <div className="history-layout">
      <section className="glass-panel history-trend-panel">
        <div className="history-trend-head">
          <div>
            <h2 className="panel-label">30-day score vs. feeling</h2>
            <p className="analytics-sub">
              How closely your gut rating tracks your objective scorecard
            </p>
          </div>
          <div className="history-summary-stats tabular-nums">
            <div>
              <span>Avg score</span>
              <strong>{avgScore !== null ? `${avgScore}/100` : "—"}</strong>
            </div>
            <div>
              <span>Avg rating</span>
              <strong>{avgRating !== null ? `${avgRating}/10` : "—"}</strong>
            </div>
            <div>
              <span>Saved days</span>
              <strong>{entries.length}</strong>
            </div>
          </div>
        </div>

        <HistoryTrendChart trend={trend} />
        <div className="history-chart-wrap">
          <div className="history-chart-legend">
            <span>
              <i className="legend-dot-score" /> Objective score (0–100)
            </span>
            <span>
              <i className="legend-dot-rating" /> Day rating (1–10 × 10)
            </span>
          </div>
        </div>
      </section>

      {months.length > 1 && (
        <div className="history-month-filter" role="group" aria-label="Filter history by month">
          <button
            type="button"
            aria-pressed={selectedMonth === "all"}
            className={selectedMonth === "all" ? "active" : ""}
            onClick={() => setSelectedMonth("all")}
          >
            All ({entries.length})
          </button>
          {months.map((m) => (
            <button
              key={m.key}
              type="button"
              aria-pressed={selectedMonth === m.key}
              className={selectedMonth === m.key ? "active" : ""}
              onClick={() => setSelectedMonth(m.key)}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}

      <div className="history-timeline">
        {filtered.map(({ dateISO, entry }: { dateISO: string; entry: DailyReviewEntry }) => {
          const isOpen = expandedDate === dateISO;
          const snap = entry.snapshot;
          const splitTotal = snap ? Object.values(snap.byNorthStar).reduce((a, b) => a + b, 0) : 0;
          const splitEntries = snap
            ? Object.entries(snap.byNorthStar).filter(([, secs]) => secs > 0)
            : [];

          return (
            <article
              key={dateISO}
              className={`glass-panel history-entry ${isOpen ? "is-open" : ""}`}
            >
              <button
                type="button"
                className="history-entry-trigger"
                aria-expanded={isOpen}
                onClick={() => setExpandedDate(isOpen ? null : dateISO)}
              >
                <div className="history-entry-left">
                  <ScoreRing score={snap?.score ?? 0} size={44} />
                  <div>
                    <strong>{SHORT_DAY_FMT.format(parseLocalDateISO(dateISO))}</strong>
                    <span className="history-entry-sub tabular-nums">
                      {snap
                        ? `${snap.completedCount}/${snap.plannedCount} done · ${formatHoursMinutes(snap.focusSeconds)}`
                        : "Saved reflection"}
                    </span>
                  </div>
                </div>

                <div className="history-entry-middle">
                  {entry.plus.slice(0, 2).map((p, idx) => (
                    <span key={`p-${idx}`} className="review-chip is-plus is-compact">
                      + {p}
                    </span>
                  ))}
                  {entry.minus.slice(0, 2).map((m, idx) => (
                    <span key={`m-${idx}`} className="review-chip is-minus is-compact">
                      − {m}
                    </span>
                  ))}
                </div>

                <div className="history-entry-right">
                  {entry.rating !== undefined && (
                    <span className="history-rating-pill tabular-nums">{entry.rating}/10</span>
                  )}
                  <ChevronDown className={`history-chevron ${isOpen ? "expanded" : ""}`} />
                </div>
              </button>

              {isOpen && (
                <div className="history-entry-body">
                  {splitTotal > 0 && (
                    <div className="history-entry-split">
                      <div className="segment-bar">
                        {splitEntries.map(([qId, secs]) => {
                          const q = questMap.get(qId);
                          return (
                            <span
                              key={qId}
                              className={q ? "" : "other"}
                              style={{
                                ...(q ? qColor(q) : {}),
                                width: `${(secs / splitTotal) * 100}%`,
                              }}
                              title={`${q?.name ?? "Uncategorized"} · ${formatHoursMinutes(secs)}`}
                            />
                          );
                        })}
                      </div>
                      <div className="legend">
                        {splitEntries.map(([qId, secs]) => {
                          const q = questMap.get(qId);
                          return (
                            <span key={qId} style={q ? qColor(q) : undefined}>
                              <i className={`quest-dot ${q ? "" : "other"}`} />
                              {q?.name ?? "Uncategorized"} ·{" "}
                              <b className="tabular-nums">{formatHoursMinutes(secs)}</b>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {(entry.plus.length > 0 || entry.minus.length > 0) && (
                    <div className="history-chips-expanded">
                      {entry.plus.map((p, idx) => (
                        <span key={`ep-${idx}`} className="review-chip is-plus">
                          + {p}
                        </span>
                      ))}
                      {entry.minus.map((m, idx) => (
                        <span key={`em-${idx}`} className="review-chip is-minus">
                          − {m}
                        </span>
                      ))}
                    </div>
                  )}

                  {entry.note && <p className="history-entry-note">“{entry.note}”</p>}

                  {entry.firstMoveTitle && (
                    <p className="history-first-move">
                      <Star aria-hidden="true" />
                      Locked First Move: <b>{entry.firstMoveTitle}</b>
                    </p>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Daily closeout, weekly review and history. With `tab` + `onTabChange` the open tab is
 * controlled by the page address; otherwise it starts at `initialTab` and is kept locally.
 */
export function ReviewView({
  initialTab = "today",
  tab: controlledTab,
  onTabChange,
}: {
  initialTab?: ReviewTab;
  tab?: ReviewTab;
  onTabChange?: (tab: ReviewTab) => void;
}) {
  const [localTab, setLocalTab] = useState<ReviewTab>(initialTab);
  const tab = controlledTab ?? localTab;
  const setTab = (next: ReviewTab) => {
    setLocalTab(next);
    onTabChange?.(next);
  };
  const { dailyReviews } = useQuest();
  const savedCount = Object.keys(dailyReviews).length;

  return (
    <main className="main-content analytics review-hub">
      <div className="page-heading review-hub-heading">
        <div>
          <h1>
            {tab === "today"
              ? "Daily closeout"
              : tab === "history"
                ? "Review history"
                : "Weekly review"}
          </h1>
          <p className="analytics-sub">
            {tab === "today"
              ? "Judge today honestly and put tomorrow on rails in 90 seconds"
              : tab === "history"
                ? "Focus totals, every saved closeout, scorecard, and reflection"
                : "How much of the week moved your North Stars forward"}
          </p>
        </div>

        <div className="range-toggle review-mode-toggle" role="tablist" aria-label="Review view">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "today"}
            className={tab === "today" ? "active" : ""}
            onClick={() => setTab("today")}
          >
            Closeout
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "history"}
            className={tab === "history" ? "active" : ""}
            onClick={() => setTab("history")}
          >
            History{savedCount > 0 ? ` (${savedCount})` : ""}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "weekly"}
            className={tab === "weekly" ? "active" : ""}
            onClick={() => setTab("weekly")}
          >
            <CalendarDays className="inline w-3.5 h-3.5 mr-1 align-[-2px]" aria-hidden="true" />
            Week
          </button>
        </div>
      </div>

      {tab === "today" && <DailyCloseoutTab />}
      {tab === "history" && (
        <>
          <OverviewView embedded />
          <ReviewHistoryTab />
        </>
      )}
      {tab === "weekly" && <WeeklyReviewView embedded />}
    </main>
  );
}
