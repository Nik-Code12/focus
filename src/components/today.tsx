import { useEffect, useState, type CSSProperties } from "react";
import { clockLabel, durationLabel, minuteOfDay, shortDate, stopwatch } from "@/lib/dates";
import type { OrbName } from "@/lib/light";
import {
  DEFAULT_ESTIMATE,
  ordersOf,
  starOf,
  type Data,
  type Routine,
  type Task,
} from "@/lib/model";
import { routinesOn, signed } from "@/lib/points";
import { nextEvent, pieceLabel, timeline } from "@/lib/timeline";
import { useFocus } from "./focus-state";
import { EventForm, RoutineForm, TaskForm } from "./forms";
import { Fold, Orb } from "./light";

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
export const orbOf = (data: Data, questId: string): OrbName =>
  starOf(data, questId)?.color ?? "none";

export function useGreeting() {
  const { data, now } = useFocus();
  const hour = new Date(now).getHours();
  const word = hour < 5 || hour >= 17 ? "Good evening" : hour < 12 ? "Good morning" : "Hello";
  return data.settings.name ? `${word}, ${data.settings.name}` : word;
}

/** The ticking time redraws alone, four times a second. */
function Stopwatch({ task }: { task: Task }) {
  const { data } = useFocus();
  const { taskId, startedAtTimestamp } = data.activeTimer;
  const started = taskId === task.id ? startedAtTimestamp : null;
  const [at, setAt] = useState(() => Date.now());
  useEffect(() => {
    if (started === null) return;
    setAt(Date.now());
    const timer = window.setInterval(() => setAt(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [started]);
  const running = started === null ? 0 : Math.max(0, (at - started) / 1000);
  const seconds = task.elapsedSeconds + running;
  if (seconds < 1 && started === null)
    return <b>{task.estimate ? durationLabel(task.estimate) : "0:00"}</b>;
  return <b>{stopwatch(seconds)}</b>;
}

function Card() {
  const focus = useFocus();
  const { data, live, today, tomorrow, now, current, running, eveningDone, eveningDue } = focus;
  const [editing, setEditing] = useState(false);
  const [resumed, setResumed] = useState(false);
  const greeting = useGreeting();
  const next = nextEvent(data, today, minuteOfDay(now, today));
  const tracked = live.tasks.find((t) => t.id === current?.id)?.elapsedSeconds ?? 0;
  const progress = current
    ? Math.min(1, tracked / 60 / (current.estimate ?? DEFAULT_ESTIMATE + 15))
    : 1;

  let body;
  if (eveningDone && !running && !resumed) {
    const first = ordersOf(data, tomorrow)[0];
    body = (
      <>
        <p className="mile">
          {first && <Orb name={orbOf(data, first.questId)} />}
          <span>{first ? `First: ${first.title}` : "Nothing is planned yet"}</span>
        </p>
        <h1>Tomorrow is set</h1>
        <p className="time">The day is closed. Good night.</p>
        <div className="go">
          <button className="glass" onClick={() => focus.setView("evening")}>
            Change tomorrow
          </button>
          {current && (
            <button className="glass" onClick={() => setResumed(true)}>
              Do one more thing today
            </button>
          )}
        </div>
      </>
    );
  } else if (current) {
    const star = starOf(data, current.questId);
    const goal = star?.milestone;
    const label = goal
      ? `${goal.title}${goal.by ? `, ${shortDate(goal.by)}` : ""}`
      : (star?.name ?? "No star yet");
    const line = current.note
      ? `You stopped at: ${current.note}`
      : next
        ? next.on
          ? `${next.title} until ${clockLabel(next.end)}`
          : `Free until ${clockLabel(next.start)}, then ${lower(next.title)}`
        : "";
    body = (
      <>
        <p className="mile">
          <Orb name={orbOf(data, current.questId)} />
          <span>{label}</span>
        </p>
        <h1 className={current.title.length > 30 ? "long" : ""}>
          <button title="Edit this task" onClick={() => setEditing(true)}>
            {current.title}
          </button>
        </h1>
        <p className="time">
          <Stopwatch task={current} />
          <span>{line}</span>
        </p>
        <div className="go">
          <button className="lamp" onClick={focus.toggle}>
            <span>{running ? "Pause" : current.elapsedSeconds ? "Continue" : "Start"}</span>
          </button>
          <button className="glass" onClick={() => void focus.finish(current)}>
            Done
          </button>
          <button className="glass" onClick={() => void focus.cameUp()}>
            Something came up
          </button>
        </div>
        {editing && <TaskForm task={current} onClose={() => setEditing(false)} />}
      </>
    );
  } else {
    const worked = data.tasks.some((t) => t.done && t.completedOn === today);
    const evening = worked || eveningDue;
    body = (
      <>
        <p className="mile">
          <span>{greeting}</span>
        </p>
        <h1>{worked ? "All done for today" : eveningDue ? "Set tomorrow" : "Plan your day"}</h1>
        <p className="time">
          {evening
            ? `The evening session is next, at ${data.settings.eveningTime}.`
            : "Pick up to five tasks. The most important one comes first."}
        </p>
        <div className="go">
          <button className="lamp" onClick={() => focus.setView(evening ? "evening" : "plan")}>
            <span>{evening ? "Start the evening session" : "Plan today"}</span>
          </button>
          {evening && (
            <button className="glass" onClick={() => focus.setView("plan")}>
              Do something more today
            </button>
          )}
          <button className="glass" onClick={() => void focus.cameUp()}>
            Something came up
          </button>
        </div>
      </>
    );
  }
  return (
    <section className="hero">
      <Fold progress={progress} running={running} burst={focus.bursts} />
      <div className="now">{body}</div>
    </section>
  );
}

function Side() {
  const { data, today, current, score, eveningDue, eveningDone, doFirst, setView } = useFocus();
  const rest = ordersOf(data, today).filter((t) => t.id !== current?.id);
  const at = (v: number) => Math.max(0, Math.min(100, (v + 100) / 5));
  const n = score.total;
  return (
    <section className="side">
      <div>
        <div className="top">
          <h2>After that</h2>
          <button className="link" onClick={() => setView("plan")}>
            Change plan
          </button>
        </div>
        {rest.map((t) => (
          <button className="next" key={t.id} title="Do this first" onClick={() => void doFirst(t)}>
            <Orb name={orbOf(data, t.questId)} />
            <b>{t.title}</b>
            <small>
              {t.estimate
                ? durationLabel(Math.max(1, t.estimate - t.elapsedSeconds / 60))
                : t.elapsedSeconds >= 60
                  ? `${durationLabel(t.elapsedSeconds / 60)} so far`
                  : (starOf(data, t.questId)?.name ?? "No star yet")}
            </small>
          </button>
        ))}
        {!rest.length && <p className="none">Nothing else for today.</p>}
        {eveningDue && !eveningDone && (
          <button className="lamp wide" onClick={() => setView("evening")}>
            <span>Evening session</span>
          </button>
        )}
      </div>
      <button className="pts" onClick={() => setView("points")}>
        <strong>{signed(n)}</strong>
        <span className="bar">
          <i
            style={
              {
                "--a": `${at(Math.min(0, n))}%`,
                "--b": `${100 - at(Math.max(0, n))}%`,
              } as CSSProperties
            }
          />
          <u />
        </span>
        <small>
          {n < 0
            ? `${-n} points to your minimum`
            : n
              ? "points above your minimum"
              : "Minimum reached"}
        </small>
      </button>
    </section>
  );
}

export function RoutineBars({ routine }: { routine: Routine }) {
  const { today, tickRoutine } = useFocus();
  const level = routine.logsByDate[today]?.level ?? 0;
  return (
    <div className="two">
      {([1, 2] as const).map((l) => (
        <button
          key={l}
          className={`half ${level >= l ? "on" : ""}`}
          aria-pressed={level >= l}
          aria-label={`${routine.title}: ${l === 1 ? "minimum" : "full goal"}, ${l === 1 ? routine.min : routine.goal}`}
          title={l === 1 ? routine.min : routine.goal}
          onClick={() => tickRoutine(routine.id, l)}
        >
          <span>{l === 1 ? routine.min : routine.goal}</span>
        </button>
      ))}
    </div>
  );
}

function Routines() {
  const { data, today } = useFocus();
  const [form, setForm] = useState<{ routine?: Routine } | null>(null);
  const due = routinesOn(data, today);
  return (
    <section className="rs" aria-label="Every day">
      {due.map((r) => (
        <div key={r.id}>
          <h2>
            <button title="Edit this routine" onClick={() => setForm({ routine: r })}>
              {r.title}
            </button>
          </h2>
          <RoutineBars routine={r} />
        </div>
      ))}
      {due.length < 3 && (
        <button className="add" onClick={() => setForm({})}>
          Add a routine
        </button>
      )}
      {form && <RoutineForm routine={form.routine} onClose={() => setForm(null)} />}
    </section>
  );
}

function Ribbon() {
  const { data, live, today, now, setView, doFirst } = useFocus();
  const [eventId, setEventId] = useState<string | null>(null);
  const { pieces, from, to, minute } = timeline(live, today, now);
  const x = (m: number) => ((m - from) / (to - from)) * 100;
  const event = data.events.find((e) => e.id === eventId);
  const hasCurrent = pieces.some((p) => p.current);
  let labelled = -100;
  // The time needs room too: next to another label only its line stays.
  const crowded = pieces.some(
    (p) => (p.kind === "event" || p.kind === "evening") && Math.abs(x(p.start) - x(minute)) < 14,
  );
  return (
    <section className="day" aria-label="Your day">
      <div className="sky" />
      {pieces.map((p) => {
        const left = x(p.start);
        const width = x(p.end) - left;
        // Labels need room, so one that would run into its neighbour is left out.
        const wants = p.current || p.kind === "event" || p.kind === "evening";
        const nearNow = !p.current && hasCurrent && Math.abs(left - x(minute)) < 9;
        const label = wants && !nearNow && left - labelled > 11;
        if (label) labelled = left;
        const style = {
          "--l": `${left}%`,
          "--w": `${width}%`,
          "--bs": `${1e4 / width}%`,
          "--bp": `${(left / (100 - width)) * 100}%`,
        } as CSSProperties;
        const name = `blk ${p.kind} ${p.current ? "cur" : ""} ${left > 85 ? "end" : ""}`;
        const task = p.kind === "order" ? data.tasks.find((t) => t.id === p.taskId) : undefined;
        const open =
          p.kind === "evening"
            ? () => setView("evening")
            : p.kind === "event"
              ? () => setEventId(p.key.slice(6))
              : task && !p.current
                ? () => void doFirst(task)
                : undefined;
        const inside = (
          <>
            <i />
            {label && <span>{p.current ? `Now, ${clockLabel(minute)}` : pieceLabel(p)}</span>}
          </>
        );
        return open ? (
          <button
            key={p.key}
            className={name}
            style={style}
            title={pieceLabel(p)}
            aria-label={pieceLabel(p)}
            onClick={open}
          >
            {inside}
          </button>
        ) : (
          <div key={p.key} className={name} style={style} title={pieceLabel(p)}>
            {inside}
          </div>
        );
      })}
      {!hasCurrent && (
        <div className="tick" style={{ "--l": `${x(minute)}%` } as CSSProperties}>
          {!crowded && <span>{clockLabel(minute)}</span>}
        </div>
      )}
      {event && <EventForm event={event} date={today} onClose={() => setEventId(null)} />}
    </section>
  );
}

export function TodayView() {
  return (
    <main className="view" id="today">
      <Card />
      <Side />
      <Routines />
      <Ribbon />
    </main>
  );
}
