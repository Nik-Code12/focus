import { useState, type ReactNode } from "react";
import { durationLabel, isTime, longDate } from "@/lib/dates";
import {
  EVERY_DAY,
  activeStars,
  orbColors,
  type FixedEvent,
  type Routine,
  type Star,
  type Task,
  type Weekday,
} from "@/lib/model";
import { actions } from "@/lib/actions";
import { Sheet, useAsk } from "./ask";
import { newId, useFocus } from "./focus-state";
import { Orb } from "./light";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const ESTIMATES = [15, 30, 60, 90, 180];

/** Picks a North Star by its orb. */
export function StarPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { data } = useFocus();
  return (
    <div className="picker" role="group" aria-label="North Star">
      {activeStars(data).map((s) => (
        <button
          key={s.id}
          type="button"
          aria-pressed={value === s.id}
          onClick={() => onChange(value === s.id ? "" : s.id)}
        >
          <Orb name={s.color} />
          <span>{s.name}</span>
        </button>
      ))}
    </div>
  );
}

export function EstimatePicker({
  value,
  onChange,
}: {
  value: number | undefined;
  onChange: (minutes: number | undefined) => void;
}) {
  return (
    <div className="picker" role="group" aria-label="Rough time">
      {ESTIMATES.map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={value === m}
          onClick={() => onChange(value === m ? undefined : m)}
        >
          <span>{durationLabel(m)}</span>
        </button>
      ))}
    </div>
  );
}

function Form({
  title,
  onClose,
  onSave,
  children,
  extra,
}: {
  title: string;
  onClose: () => void;
  /** Returns what is wrong, or undefined once it is saved. */
  onSave: () => string | undefined;
  children: ReactNode;
  extra?: ReactNode;
}) {
  const [error, setError] = useState("");
  return (
    <Sheet label={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const problem = onSave();
          if (problem) setError(problem);
          else onClose();
        }}
      >
        <h2>{title}</h2>
        {children}
        <p className="err" aria-live="polite">
          {error}
        </p>
        <div className="row">
          <button type="submit" className="main">
            Save
          </button>
          <button type="button" className="quiet" onClick={onClose}>
            Cancel
          </button>
          {extra}
        </div>
      </form>
    </Sheet>
  );
}

export function TaskForm({ task, onClose }: { task: Task; onClose: () => void }) {
  const { apply, deleteTask } = useFocus();
  const [title, setTitle] = useState(task.title);
  const [questId, setQuestId] = useState(task.questId);
  const [estimate, setEstimate] = useState(task.estimate);
  return (
    <Form
      title="Edit task"
      onClose={onClose}
      onSave={() => {
        if (!title.trim()) return "The task needs a name.";
        apply((d) => actions.editTask(d, task.id, { title, questId, estimate }));
        return undefined;
      }}
      extra={
        <button
          type="button"
          className="quiet away"
          onClick={() => {
            onClose();
            void deleteTask(task);
          }}
        >
          Delete
        </button>
      }
    >
      <label>
        Task
        <input autoFocus maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <p className="lab">North Star</p>
      <StarPicker value={questId} onChange={setQuestId} />
      <p className="lab">Rough time, if you know it</p>
      <EstimatePicker value={estimate} onChange={setEstimate} />
    </Form>
  );
}

export function StarForm({ star, onClose }: { star?: Star | undefined; onClose: () => void }) {
  const { data, apply } = useFocus();
  const ask = useAsk();
  const taken = activeStars(data).map((s) => s.color);
  const [name, setName] = useState(star?.name ?? "");
  const [why, setWhy] = useState(star?.why ?? "");
  const [color, setColor] = useState(
    star?.color ?? orbColors.find((c) => !taken.includes(c)) ?? "sky",
  );
  const [goal, setGoal] = useState(star?.milestone?.title ?? "");
  const [by, setBy] = useState(star?.milestone?.by ?? "");
  return (
    <Form
      title={star ? star.name : "New North Star"}
      onClose={onClose}
      onSave={() => {
        if (!name.trim()) return "Give it a name first.";
        const milestone = goal.trim()
          ? { milestone: { title: goal.trim(), ...(by ? { by } : {}) } }
          : {};
        apply((d) =>
          actions.saveStar(d, {
            id: star?.id ?? newId(),
            name: name.trim(),
            color,
            ...(why.trim() ? { why: why.trim() } : {}),
            ...milestone,
          }),
        );
        return undefined;
      }}
      extra={
        star && (
          <button
            type="button"
            className="quiet away"
            onClick={async () => {
              const a = await ask({
                title: `Put “${star.name}” to rest?`,
                text: "Its tasks and points stay. It just stops being one of your three stars.",
                buttons: [
                  ["yes", "Put it to rest"],
                  ["cancel", "Keep it"],
                ],
              });
              if (!a) return;
              apply((d) => actions.restStar(d, star.id));
              onClose();
            }}
          >
            Put to rest
          </button>
        )
      }
    >
      <label>
        Name
        <input
          autoFocus={!star}
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Current milestone: what is finished when you get there?
        <input
          autoFocus={!!star}
          maxLength={120}
          placeholder="Statistics exam passed"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
        />
      </label>
      <label>
        By when
        <input type="date" value={by} onChange={(e) => setBy(e.target.value)} />
      </label>
      <label>
        Why it matters (optional)
        <input maxLength={140} value={why} onChange={(e) => setWhy(e.target.value)} />
      </label>
      <p className="lab">Colour</p>
      <div className="picker orbs" role="group" aria-label="Colour">
        {orbColors.map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={c === color}
            aria-label={c}
            title={c}
            onClick={() => setColor(c)}
          >
            <Orb name={c} />
          </button>
        ))}
      </div>
    </Form>
  );
}

export function RoutineForm({
  routine,
  onClose,
}: {
  routine?: Routine | undefined;
  onClose: () => void;
}) {
  const { apply, today } = useFocus();
  const [title, setTitle] = useState(routine?.title ?? "");
  const [min, setMin] = useState(routine?.min ?? "");
  const [goal, setGoal] = useState(routine?.goal ?? "");
  const [minutes, setMinutes] = useState(routine?.goalMinutes ? `${routine.goalMinutes}` : "");
  const [days, setDays] = useState<Weekday[]>(routine?.days ?? EVERY_DAY);
  const [questId, setQuestId] = useState(routine?.questId ?? "");
  return (
    <Form
      title={routine ? routine.title : "New routine"}
      onClose={onClose}
      onSave={() => {
        if (!title.trim()) return "Give it a name first.";
        if (!min.trim()) return "Set a minimum so small that it is silly to skip.";
        if (!goal.trim()) return "Set the full goal.";
        if (!days.length) return "Pick at least one day.";
        apply((d) =>
          actions.saveRoutine(
            d,
            {
              id: routine?.id ?? newId(),
              title: title.trim(),
              questId,
              min: min.trim(),
              goal: goal.trim(),
              goalMinutes: Math.min(600, Math.max(0, Math.round(Number(minutes) || 0))),
              days: EVERY_DAY.filter((d) => days.includes(d)),
            },
            today,
            newId(),
          ),
        );
        return undefined;
      }}
      extra={
        routine &&
        !routine.archivedOn && (
          <button
            type="button"
            className="quiet away"
            onClick={() => {
              apply((d) => actions.restRoutine(d, routine.id, today));
              onClose();
            }}
          >
            Stop it
          </button>
        )
      }
    >
      <label>
        Routine
        <input
          autoFocus
          maxLength={80}
          placeholder="Read"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <div className="pair">
        <label>
          Minimum
          <input
            maxLength={40}
            placeholder="1 page"
            value={min}
            onChange={(e) => setMin(e.target.value)}
          />
        </label>
        <label>
          Full goal
          <input
            maxLength={40}
            placeholder="20 pages"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
          />
        </label>
      </div>
      <label>
        Minutes the full goal takes (they count as points)
        <input
          type="number"
          min={0}
          max={600}
          inputMode="numeric"
          placeholder="30"
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
        />
      </label>
      <p className="lab">Days</p>
      <div className="picker days" role="group" aria-label="Days">
        {EVERY_DAY.map((d) => (
          <button
            key={d}
            type="button"
            aria-label={DAY_NAMES[d]}
            aria-pressed={days.includes(d)}
            onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}
          >
            <span>{DAY_NAMES[d]!.slice(0, 2)}</span>
          </button>
        ))}
      </div>
      <p className="lab">North Star (optional)</p>
      <StarPicker value={questId} onChange={setQuestId} />
    </Form>
  );
}

export function EventForm({
  event,
  date,
  onClose,
}: {
  event?: FixedEvent | undefined;
  date: string;
  onClose: () => void;
}) {
  const { apply } = useFocus();
  const [title, setTitle] = useState(event?.title ?? "");
  const [on, setOn] = useState(event?.date ?? date);
  const [start, setStart] = useState(event?.start ?? "");
  const [end, setEnd] = useState(event?.end ?? "");
  const [weekly, setWeekly] = useState(event?.weekly ?? false);
  return (
    <Form
      title={event ? "Edit fixed time" : "Something with a fixed time"}
      onClose={onClose}
      onSave={() => {
        if (!title.trim()) return "Give it a name first.";
        if (!on || !isTime(start) || !isTime(end)) return "Set the day, start and end.";
        if (end <= start) return "The end has to be after the start.";
        apply((d) =>
          actions.saveEvent(d, {
            id: event?.id ?? newId(),
            title: title.trim(),
            date: on,
            start,
            end,
            ...(weekly ? { weekly: true } : {}),
          }),
        );
        return undefined;
      }}
      extra={
        event && (
          <button
            type="button"
            className="quiet away"
            onClick={() => {
              apply((d) => actions.deleteEvent(d, event.id));
              onClose();
            }}
          >
            Delete
          </button>
        )
      }
    >
      <label>
        What
        <input
          autoFocus
          maxLength={80}
          placeholder="Dentist"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label>
        Day
        <input type="date" value={on} onChange={(e) => setOn(e.target.value)} />
      </label>
      <div className="pair">
        <label>
          From
          <input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label>
          To
          <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>
      <div className="picker">
        <button type="button" aria-pressed={weekly} onClick={() => setWeekly(!weekly)}>
          <span>Every week{on ? ` on ${longDate(on).split(" ")[0]!.replace(",", "")}` : ""}</span>
        </button>
      </div>
    </Form>
  );
}
