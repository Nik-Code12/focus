import { useState } from "react";
import { actions } from "@/lib/actions";
import { MAX_STARS, activeStars, type Routine, type Star } from "@/lib/model";
import { useFocus } from "./focus-state";
import { RoutineForm, StarForm } from "./forms";
import { Orb } from "./light";
import { milestoneLine } from "./planner";

/** Shown once: the things Focus cannot know by itself. Everything can be changed later. */
export function SetupView() {
  const { data, apply, setView } = useFocus();
  const [star, setStar] = useState<{ star?: Star } | null>(null);
  const [routine, setRoutine] = useState<{ routine?: Routine } | null>(null);
  const stars = activeStars(data);
  const routines = data.routines.filter((r) => !r.archivedOn);
  const names = new Set(routines.map((r) => r.title));
  const rested = data.routines.filter((r) => r.archivedOn && !names.has(r.title));
  return (
    <main className="view" id="setup">
      <div>
        <h1>Make Focus yours</h1>
        <p className="soft">Two minutes. You can change all of it later.</p>
      </div>
      <div className="three">
        <section>
          <h2 className="big">Your stars</h2>
          <p className="soft">Give each star one milestone: the next thing you want to finish.</p>
          {stars.map((s) => (
            <button key={s.id} className="pick" onClick={() => setStar({ star: s })}>
              <Orb name={s.color} />
              <b>{s.name}</b>
              <small>{milestoneLine(s.milestone)}</small>
            </button>
          ))}
          {stars.length < MAX_STARS && (
            <button className="add" onClick={() => setStar({})}>
              Add a North Star
            </button>
          )}
        </section>
        <section>
          <h2 className="big">Every day</h2>
          <p className="soft">
            Two bars each: a minimum so small that it is silly to skip, and a full goal.
          </p>
          {routines.map((r) => (
            <button key={r.id} className="pick" onClick={() => setRoutine({ routine: r })}>
              <Orb name={data.quests.find((q) => q.id === r.questId)?.color ?? "none"} />
              <b>{r.title}</b>
              <small>
                {r.min}, then {r.goal}
              </small>
            </button>
          ))}
          <button className="add" onClick={() => setRoutine({})}>
            Add a routine
          </button>
          {rested.length > 0 && (
            <p className="soft">
              From before:{" "}
              {rested.map((r) => (
                <button key={r.id} className="link" onClick={() => setRoutine({ routine: r })}>
                  {r.title}
                </button>
              ))}
            </p>
          )}
        </section>
        <section>
          <h2 className="big">Your evening</h2>
          <p className="soft">The last thing every day: look back, think, set tomorrow.</p>
          <label className="field">
            The evening session starts at
            <input
              type="time"
              value={data.settings.eveningTime}
              onChange={(e) => {
                const eveningTime = e.target.value;
                if (eveningTime) apply((d) => actions.setSettings(d, { eveningTime }));
              }}
            />
          </label>
          <label className="field">
            What should Focus call you? (optional)
            <input
              maxLength={40}
              value={data.settings.name}
              onChange={(e) => {
                const name = e.target.value;
                apply((d) => actions.setSettings(d, { name }));
              }}
            />
          </label>
        </section>
      </div>
      <div className="go">
        <button
          className="lamp"
          onClick={() => {
            apply(actions.finishSetup);
            setView("today");
          }}
        >
          <span>Start using Focus</span>
        </button>
      </div>
      {star && <StarForm star={star.star} onClose={() => setStar(null)} />}
      {routine && <RoutineForm routine={routine.routine} onClose={() => setRoutine(null)} />}
    </main>
  );
}
