import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, Check, Play, RotateCcw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useQuest } from "@/components/quest-state";
import { QuestBadge } from "@/components/quest-workspace";
import { formatTime } from "@/lib/quest-model";
import {
  answerRankingComparison,
  createRankingSession,
  deferTaskInSession,
  RANKING_LENS_ORDER,
  RANKING_LENSES,
  undoRankingStep,
  type RankingLens,
  type RankingMode,
  type RankingSession,
} from "@/lib/priority-ranker";

export function QuickRankDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { tasks, todayISO, running, applyTodayRanking, startTimer } = useQuest();
  const navigate = useNavigate();

  const todayPending = useMemo(
    () => tasks.filter((t) => !t.done && t.scheduledDate === todayISO),
    [tasks, todayISO],
  );
  const taskById = useMemo(() => new Map(todayPending.map((t) => [t.id, t])), [todayPending]);

  const rankedIds = useMemo(
    () => todayPending.filter((t) => t.rankedOn === todayISO).map((t) => t.id),
    [todayPending, todayISO],
  );
  const unrankedCount = todayPending.length - rankedIds.length;
  const canPlaceNew = rankedIds.length > 0 && unrankedCount > 0;

  const [mode, setMode] = useState<RankingMode>("pick-first");
  const [lens, setLens] = useState<RankingLens>("leverage");
  const [session, setSession] = useState<RankingSession | null>(null);

  // Initialize a fresh session whenever the dialog opens
  useEffect(() => {
    if (!open) return;
    const pendingIds = todayPending.map((t) => t.id);
    const defaultMode: RankingMode = canPlaceNew ? "place-new" : "pick-first";
    setMode(defaultMode);
    setSession(createRankingSession(defaultMode, pendingIds, rankedIds));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const switchMode = (nextMode: RankingMode) => {
    const pendingIds = todayPending.map((t) => t.id);
    setMode(nextMode);
    setSession(createRankingSession(nextMode, pendingIds, rankedIds));
  };

  // Keyboard shortcuts during active comparison: 1/Left -> Left, 2/Right -> Right, Backspace -> Undo
  useEffect(() => {
    if (!open || !session || session.done) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;

      if (e.key === "1" || e.key === "ArrowLeft") {
        e.preventDefault();
        setSession((s) => (s ? answerRankingComparison(s, "left") : s));
      } else if (e.key === "2" || e.key === "ArrowRight") {
        e.preventDefault();
        setSession((s) => (s ? answerRankingComparison(s, "right") : s));
      } else if (e.key === "Backspace" || e.key.toLowerCase() === "z") {
        if (session.history.length > 0) {
          e.preventDefault();
          setSession((s) => (s ? undoRankingStep(s) : s));
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, session]);

  const commit = (startWinner: boolean) => {
    if (!session || !session.done) return;
    applyTodayRanking(session.orderedIds, session.rankedIds, session.deferredIds);
    const winnerId = session.orderedIds[0];
    onOpenChange(false);
    if (startWinner && winnerId) {
      // Starts #1 in Today's Focus Pod; full focus mode is opt-in.
      startTimer(winnerId);
    }
  };

  const activeLens = RANKING_LENSES[lens];
  const leftTask = session?.currentPair ? taskById.get(session.currentPair[0]) : undefined;
  const rightTask = session?.currentPair ? taskById.get(session.currentPair[1]) : undefined;
  const totalEst = session ? Math.max(1, session.comparisonsDone + session.estimatedRemaining) : 1;
  const currentStep = session ? Math.min(totalEst, session.comparisonsDone + 1) : 1;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-dialog rank-dialog">
        <DialogHeader className="rank-dialog-header">
          <div className="rank-header-top">
            <DialogTitle>Decide what’s next</DialogTitle>
            {session && !session.done && (
              <span className="rank-step-pill tabular-nums">
                Step {currentStep} of ~{totalEst}
              </span>
            )}
          </div>
          <DialogDescription className="rank-dialog-desc">
            No 1–5 scores — pick one over the other until your exact next task is clear.
          </DialogDescription>
        </DialogHeader>

        <div className="rank-toolbar">
          <div className="rank-segmented" role="tablist" aria-label="Ranking mode">
            {canPlaceNew && (
              <button
                type="button"
                role="tab"
                aria-selected={mode === "place-new"}
                className={mode === "place-new" ? "active" : ""}
                onClick={() => switchMode("place-new")}
              >
                Place new ({unrankedCount})
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={mode === "pick-first"}
              className={mode === "pick-first" ? "active" : ""}
              onClick={() => switchMode("pick-first")}
            >
              Pick #1
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "order-all"}
              className={mode === "order-all" ? "active" : ""}
              onClick={() => switchMode("order-all")}
            >
              Order all
            </button>
          </div>

          {session && session.history.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rank-undo-btn"
              onClick={() => setSession((s) => (s ? undoRankingStep(s) : s))}
            >
              <RotateCcw />
              Undo
            </Button>
          )}
        </div>

        {session && !session.done && leftTask && rightTask ? (
          <div className="rank-duel-body">
            <div className="rank-lenses" role="radiogroup" aria-label="Decision lens">
              {RANKING_LENS_ORDER.map((lensId) => {
                const item = RANKING_LENSES[lensId];
                const active = lens === lensId;
                return (
                  <button
                    key={lensId}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    title={item.hint}
                    className={`rank-lens-pill ${active ? "selected" : ""}`}
                    onClick={() => setLens(lensId)}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <p className="rank-question">{activeLens.question}</p>

            <div className="rank-pair-grid">
              <div className="rank-choice-slot">
                <button
                  type="button"
                  className="rank-choice-card"
                  onClick={() => setSession((s) => (s ? answerRankingComparison(s, "left") : s))}
                >
                  <div className="rank-choice-top">
                    <QuestBadge questId={leftTask.questId} />
                    <kbd className="rank-keycap">1</kbd>
                  </div>
                  <h3>{leftTask.title}</h3>
                  {leftTask.elapsedSeconds > 0 && (
                    <span className="rank-choice-time tabular-nums">
                      {formatTime(leftTask.elapsedSeconds)} logged
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  className="rank-defer-btn"
                  aria-label={`Move ${leftTask.title} to tomorrow`}
                  onClick={() => setSession((s) => (s ? deferTaskInSession(s, "left") : s))}
                >
                  Move to tomorrow <ArrowRight />
                </button>
              </div>

              <span className="rank-vs-badge" aria-hidden="true">
                or
              </span>

              <div className="rank-choice-slot">
                <button
                  type="button"
                  className="rank-choice-card"
                  onClick={() => setSession((s) => (s ? answerRankingComparison(s, "right") : s))}
                >
                  <div className="rank-choice-top">
                    <QuestBadge questId={rightTask.questId} />
                    <kbd className="rank-keycap">2</kbd>
                  </div>
                  <h3>{rightTask.title}</h3>
                  {rightTask.elapsedSeconds > 0 && (
                    <span className="rank-choice-time tabular-nums">
                      {formatTime(rightTask.elapsedSeconds)} logged
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  className="rank-defer-btn"
                  aria-label={`Move ${rightTask.title} to tomorrow`}
                  onClick={() => setSession((s) => (s ? deferTaskInSession(s, "right") : s))}
                >
                  Move to tomorrow <ArrowRight />
                </button>
              </div>
            </div>

            <p className="rank-kbd-hint">
              Tip: press <kbd>1</kbd> / <kbd>←</kbd> or <kbd>2</kbd> / <kbd>→</kbd> to choose
              quickly
            </p>
          </div>
        ) : session && session.done ? (
          <div className="rank-result-body">
            {session.orderedIds.length === 0 ? (
              <p className="rank-empty-note">
                All compared tasks were moved to tomorrow. Apply to clear them from today.
              </p>
            ) : (
              <>
                <div className="rank-result-banner">
                  <Sparkles />
                  <span>
                    {mode === "pick-first"
                      ? "Your #1 task is ready at the top of Today."
                      : "Your full execution order for Today is locked in."}
                    {running && " Your running timer will stay uninterrupted."}
                  </span>
                </div>
                <ol className="rank-result-list" aria-label="Ranked order for today">
                  {session.orderedIds.map((id, idx) => {
                    const task = taskById.get(id);
                    if (!task) return null;
                    const isFirst = idx === 0;
                    return (
                      <li key={id} className={`rank-result-row ${isFirst ? "is-top" : ""}`}>
                        <span className={`task-rank ${isFirst ? "is-top" : ""}`}>#{idx + 1}</span>
                        <span className="rank-result-title">{task.title}</span>
                        <QuestBadge questId={task.questId} />
                        {isFirst && <span className="rank-focus-chip">Up first</span>}
                      </li>
                    );
                  })}
                </ol>
              </>
            )}

            {session.deferredIds.length > 0 && (
              <p className="rank-deferred-note">
                {session.deferredIds.length} {session.deferredIds.length === 1 ? "task" : "tasks"}{" "}
                queued for tomorrow.
              </p>
            )}

            <DialogFooter className="rank-result-actions">
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="button" variant="outline" onClick={() => commit(false)}>
                <Check />
                Apply order
              </Button>
              {session.orderedIds.length > 0 && (
                <Button type="button" onClick={() => commit(true)}>
                  <Play />
                  Start #1 in Focus
                </Button>
              )}
            </DialogFooter>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
