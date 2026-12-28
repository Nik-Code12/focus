import { useState } from "react";
import { actions } from "@/lib/actions";
import { durationLabel, parseISO } from "@/lib/dates";
import { activeStars, ordersOf, type Star } from "@/lib/model";
import { routinesOn, signed } from "@/lib/points";
import { useFocus } from "./focus-state";
import { StarForm } from "./forms";
import { Fold, Orb } from "./light";
import { Planner, milestoneLine } from "./planner";
import { RoutineBars, orbOf, useGreeting } from "./today";

const STEPS = ["Look back", "Think", "Set tomorrow"];

function LookBack({ onNext }: { onNext: () => void }) {
  const focus = useFocus();
  const { data, live, today, score } = focus;
  const greeting = useGreeting();
  const done = live.tasks.filter((t) => t.done && t.completedOn === today);
  const open = ordersOf(live, today);
  const routines = routinesOn(data, today);
  const minutes = live.tasks.reduce((a, t) => a + (t.timeByDate?.[today] ?? 0), 0) / 60;
  return (
    <div className="back">
      <section>
        <p className="mile">{greeting}</p>
        <p className="huge">{signed(score.total)}</p>
        <p className="soft">
          {minutes >= 1 ? `${durationLabel(minutes)} of tracked work today.` : "No tracked work."}
          {!focus.eveningDone && " Closing the day adds 20 points."}
        </p>
        <div className="go">
          <button className="lamp" onClick={onNext}>
            <span>Next</span>
          </button>
        </div>
      </section>
      <section>
        <h2>Done today</h2>
        <ul className="list">
          {done.map((t) => (
            <li key={t.id}>
              <Orb name={orbOf(data, t.questId)} />
              <b>{t.title}</b>
              <small>{durationLabel((t.timeByDate?.[today] ?? 0) / 60)}</small>
            </li>
          ))}
          {!done.length && <li className="none">No finished tasks.</li>}
        </ul>
        {open.length > 0 && (
          <>
            <h2>Still open</h2>
            <ul className="list">
              {open.map((t) => (
                <li key={t.id}>
                  <Orb name={orbOf(data, t.questId)} />
                  <b>{t.title}</b>
                  <button className="link" onClick={() => void focus.finish(t)}>
                    It is done
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {routines.length > 0 && (
          <>
            <h2>Every day</h2>
            <div className="bars">
              {routines.map((r) => (
                <div key={r.id}>
                  <b>{r.title}</b>
                  <RoutineBars routine={r} />
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function Think({ onNext }: { onNext: () => void }) {
  const { data, today, evening, setEvening, bursts } = useFocus();
  const [star, setStar] = useState<Star | null>(null);
  const sunday = parseISO(today).getDay() === 0;
  return (
    <section className="hero">
      <Fold progress={0.15} running={false} burst={bursts} />
      <div className="now">
        <h1 className="long">What helped or got in the way today?</h1>
        <textarea
          aria-label="Your answer"
          autoFocus
          maxLength={1000}
          placeholder="A line is enough"
          value={evening.answer}
          onChange={(e) => {
            const answer = e.target.value;
            setEvening((s) => ({ ...s, answer }));
          }}
        />
        {sunday && (
          <div className="sunday">
            <p>It is Sunday. Are these still the right milestones?</p>
            {activeStars(data).map((s) => (
              <button key={s.id} className="glass" onClick={() => setStar(s)}>
                <Orb name={s.color} />
                {milestoneLine(s.milestone)}
              </button>
            ))}
          </div>
        )}
        <div className="go">
          <button className="lamp" onClick={onNext}>
            <span>{evening.answer.trim() ? "Next" : "Skip"}</span>
          </button>
        </div>
      </div>
      {star && <StarForm star={star} onClose={() => setStar(null)} />}
    </section>
  );
}

export function EveningView() {
  const { data, tomorrow, evening, setEvening, finishEvening, setView, apply } = useFocus();
  const go = (step: number) => setEvening((s) => ({ ...s, step }));
  const off = Boolean(data.days[tomorrow]?.off);
  return (
    <main className="view" id="evening">
      <ol className="steps" aria-label="Evening session">
        {STEPS.map((name, i) => (
          <li key={name}>
            <button aria-current={i === evening.step ? "step" : undefined} onClick={() => go(i)}>
              {name}
            </button>
          </li>
        ))}
      </ol>
      {evening.step === 0 && <LookBack onNext={() => go(1)} />}
      {evening.step === 1 && <Think onNext={() => go(2)} />}
      {evening.step === 2 && (
        <Planner
          date={tomorrow}
          confirm="Set tomorrow"
          onConfirm={() => {
            // Confirming a plan clears "day off", so it is set again if it was chosen.
            if (off) apply((d) => actions.setDayOff(d, tomorrow, true));
            finishEvening(evening.answer);
            setEvening({ step: 0, answer: "" });
            setView("today");
          }}
        >
          <div className="picker">
            <button
              type="button"
              aria-pressed={off}
              onClick={() => apply((d) => actions.setDayOff(d, tomorrow, !off))}
            >
              <span>Tomorrow is a day off</span>
            </button>
          </div>
          {off && <p className="soft">No minimums tomorrow, so you cannot lose points.</p>}
        </Planner>
      )}
    </main>
  );
}
