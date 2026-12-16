import { useEffect, useState } from 'react';
import { Check, Lock, Sparkles, Timer, X } from 'lucide-react';
import { useQuest } from '@/components/quest-state';

/** How long the action toast (Next task, Undo...) stays up; hovering or focusing it pauses this. */
export const ACTION_TOAST_MS = 7000;

const BURST_ANGLES = [0, 36, 72, 108, 144, 180, 216, 252, 288, 324];
const SUBSTEP_ANGLES = [20, 95, 170, 245, 320];

export function CelebrationOverlay() {
  return (
    <>
      <RewardLayer />
      <ActionToastHost />
    </>
  );
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/** The bottom-centre toast with up to two buttons; Ctrl+Z runs its Undo. */
function ActionToastHost() {
  const { actionToast, dismissActionToast } = useQuest();
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!actionToast || paused) return;
    const timer = window.setTimeout(() => dismissActionToast(actionToast.id), ACTION_TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [actionToast, paused, dismissActionToast]);

  useEffect(() => {
    const undo = actionToast?.actions.find(a => a.undo);
    if (!actionToast || !undo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'z' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      e.preventDefault();
      dismissActionToast(actionToast.id);
      undo.run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actionToast, dismissActionToast]);

  return (
    <div className="action-toast-region" aria-live="polite" aria-atomic="true">
      {actionToast && (
        <div
          key={actionToast.id}
          className="action-toast"
          role="status"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
        >
          <div className="action-toast-copy">
            <span className="action-toast-message">{actionToast.message}</span>
            {actionToast.detail && <span className="action-toast-detail">{actionToast.detail}</span>}
          </div>
          {actionToast.actions.map((action, idx) => (
            <button
              key={action.label}
              type="button"
              className={`action-toast-btn ${idx === 0 ? 'is-primary' : ''}`}
              {...(action.undo ? { 'aria-keyshortcuts': 'Control+Z' } : {})}
              onClick={() => {
                dismissActionToast(actionToast.id);
                action.run();
              }}
            >
              {action.label}
              {action.shortcut && <kbd>{action.shortcut}</kbd>}
            </button>
          ))}
          <button
            type="button"
            className="action-toast-close"
            aria-label="Dismiss"
            onClick={() => dismissActionToast(actionToast.id)}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

function RewardLayer() {
  const { rewardEvent, dismissReward } = useQuest();
  if (!rewardEvent) return null;

  const accentStyle = {
    '--reward-color': `var(--${rewardEvent.color})`,
  } as React.CSSProperties;

  const hasCoords = typeof rewardEvent.x === 'number' && typeof rewardEvent.y === 'number';
  const angles = rewardEvent.kind === 'substep' ? SUBSTEP_ANGLES : BURST_ANGLES;

  return (
    <div className="celebration-layer" style={accentStyle} aria-live="polite" aria-atomic="true">
      {rewardEvent.kind === 'day-won' && <div className="day-won-aurora" aria-hidden="true" />}

      {hasCoords && (
        <div
          key={`burst-${rewardEvent.id}`}
          className={`reward-burst ${rewardEvent.kind === 'substep' ? 'is-substep' : ''}`}
          style={{ left: `${rewardEvent.x}px`, top: `${rewardEvent.y}px` }}
          aria-hidden="true"
        >
          <span className="reward-ring" />
          {angles.map((deg, idx) => (
            <span
              key={deg}
              className="reward-particle"
              style={
                {
                  '--angle': `${deg}deg`,
                  '--dist': `${rewardEvent.kind === 'substep' ? 22 + (idx % 2) * 8 : 34 + (idx % 3) * 14}px`,
                  '--delay': `${(idx % 3) * 20}ms`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      {rewardEvent.title && (
        <div
          key={`toast-${rewardEvent.id}`}
          className={`reward-toast kind-${rewardEvent.kind}`}
          role="status"
          onClick={dismissReward}
        >
          <span className="reward-toast-icon" aria-hidden="true">
            {rewardEvent.kind === 'day-won' ? (
              <Sparkles />
            ) : rewardEvent.kind === 'locked' ? (
              <Lock />
            ) : rewardEvent.kind === 'sprint' ? (
              <Timer />
            ) : (
              <Check />
            )}
          </span>
          <div className="reward-toast-copy">
            <strong>{rewardEvent.title}</strong>
            {rewardEvent.subtitle && <span>{rewardEvent.subtitle}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
