import { Check, Lock, Sparkles, Timer } from 'lucide-react';
import { useQuest } from '@/components/quest-state';

const BURST_ANGLES = [0, 36, 72, 108, 144, 180, 216, 252, 288, 324];
const SUBSTEP_ANGLES = [20, 95, 170, 245, 320];

export function CelebrationOverlay() {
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
