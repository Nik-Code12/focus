import { useEffect, useState, type ReactNode } from "react";
import { actions } from "@/lib/actions";
import { durationLabel, shortDate } from "@/lib/dates";
import { MAX_ORDERS, starOf, type FixedEvent, type Task } from "@/lib/model";
import { clearProposalFile, readProposalFile } from "@/lib/storage";
import { readProposal, suggestOrder, type Proposal } from "@/lib/suggest";
import { eventsOn } from "@/lib/timeline";
import { newId, useFocus } from "./focus-state";
import { EstimatePicker, EventForm, StarPicker, TaskForm } from "./forms";
import { Orb } from "./light";
import { orbOf } from "./today";

/** Picks and orders up to five tasks for a day. Nothing counts until it is confirmed. */
export function Planner({
  date,
  confirm,
  onConfirm,
  children,
}: {
  date: string;
  confirm: string;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  const { data, today, drafts, setDrafts, apply } = useFocus();
  const [title, setTitle] = useState("");
  const [star, setStar] = useState("");
  const [estimate, setEstimate] = useState<number | undefined>();
  const [editing, setEditing] = useState<string | null>(null);
  const [event, setEvent] = useState<{ event?: FixedEvent } | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);

  const open = suggestOrder(data, today);
  const ids = (
    drafts[date] ?? data.tasks.filter((t) => !t.done && t.scheduledDate === date).map((t) => t.id)
  ).filter((id) => open.some((t) => t.id === id));
  const chosen = ids.map((id) => open.find((t) => t.id === id)!);
  const others = open.filter((t) => !ids.includes(t.id));
  const full = ids.length >= MAX_ORDERS;
  const setIds = (next: string[]) => setDrafts((d) => ({ ...d, [date]: next }));
  const move = (id: string, to: number) => {
    const rest = ids.filter((x) => x !== id);
    rest.splice(Math.max(0, to), 0, id);
    setIds(rest);
  };

  useEffect(() => {
    let gone = false;
    void readProposalFile().then((raw) => {
      if (!gone) setProposal(readProposal(raw, data));
    });
    return () => {
      gone = true;
    };
    // Read once per visit; accepting suggestions must not bring them back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addNew = (task: { title: string; questId: string; estimate?: number | undefined }) => {
    const id = newId();
    apply((d) => actions.addTask(d, { id, ...task }, null));
    if (!full) setIds([...ids, id]);
  };
  const dropProposal = (key: string | null) => {
    const left = key ? (proposal?.tasks.filter((t) => t.key !== key) ?? []) : [];
    if (proposal && left.length) setProposal({ ...proposal, tasks: left });
    else {
      setProposal(null);
      void clearProposalFile();
    }
  };

  const row = (t: Task) => (
    <>
      <Orb name={orbOf(data, t.questId)} />
      <b>{t.title}</b>
      <small>
        {[
          t.inbox && "New",
          t.scheduledDate === today && date !== today && "From today",
          starOf(data, t.questId)?.name ?? "No star yet",
          t.estimate && durationLabel(t.estimate),
          t.elapsedSeconds >= 60 && `${durationLabel(t.elapsedSeconds / 60)} done`,
        ]
          .filter(Boolean)
          .join(", ")}
      </small>
    </>
  );
  const events = eventsOn(data, date);

  return (
    <div className="plan">
      <section>
        <h2 className="big">{date === today ? "Today" : "Tomorrow"}</h2>
        <ol className="orders">
          {chosen.map((t, i) => (
            <li
              key={t.id}
              className={i ? "" : "first"}
              draggable
              onDragStart={() => setDragged(t.id)}
              onDragEnd={() => setDragged(null)}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragged && dragged !== t.id) move(dragged, i);
              }}
            >
              <button className="pick" title="Edit" onClick={() => setEditing(t.id)}>
                {row(t)}
              </button>
              <button
                className="mini"
                aria-label={`Move ${t.title} up`}
                title="Move up"
                disabled={!i}
                onClick={() => move(t.id, i - 1)}
              >
                ↑
              </button>
              <button
                className="mini"
                aria-label={`Take ${t.title} out`}
                title="Take out"
                onClick={() => setIds(ids.filter((x) => x !== t.id))}
              >
                ×
              </button>
            </li>
          ))}
          {!full && (
            <li className="free">
              {chosen.length
                ? `Room for ${MAX_ORDERS - chosen.length} more`
                : "Pick the most important task first"}
            </li>
          )}
        </ol>
        <div className="times">
          <h2>Fixed times</h2>
          {events.map((e) => (
            <button key={e.id} className="link" onClick={() => setEvent({ event: e })}>
              {e.start} {e.title}
            </button>
          ))}
          <button className="link" onClick={() => setEvent({})}>
            Add a fixed time
          </button>
        </div>
        {children}
        <div className="go">
          <button
            className="lamp"
            onClick={() => {
              apply((d) => actions.plan(d, date, ids, Date.now()));
              setDrafts(({ [date]: _used, ...rest }) => rest);
              onConfirm();
            }}
          >
            <span>{confirm}</span>
          </button>
        </div>
      </section>

      <section>
        {proposal && (
          <div className="claude">
            <div className="top">
              <h2>Claude suggests</h2>
              <button className="link" onClick={() => dropProposal(null)}>
                No thanks
              </button>
            </div>
            {proposal.note && <p>{proposal.note}</p>}
            {proposal.tasks.map((p) => (
              <button
                key={p.key}
                className="pick"
                disabled={full}
                onClick={() => {
                  if (p.id) setIds([...ids.filter((x) => x !== p.id), p.id]);
                  else addNew({ title: p.title, questId: p.questId, estimate: p.estimate });
                  dropProposal(p.key);
                }}
              >
                <Orb name={orbOf(data, p.questId)} />
                <b>{p.title}</b>
                <small>{p.why || starOf(data, p.questId)?.name || "New task"}</small>
              </button>
            ))}
          </div>
        )}
        <form
          className="write"
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            addNew({ title, questId: star, estimate });
            setTitle("");
            setEstimate(undefined);
          }}
        >
          <label>
            <span className="top">New task</span>
            <input
              maxLength={300}
              placeholder="Write it and press Enter"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          {title.trim() && (
            <>
              <StarPicker value={star} onChange={setStar} />
              <EstimatePicker value={estimate} onChange={setEstimate} />
            </>
          )}
        </form>
        <div className="top">
          <h2>{others.length ? "Or pick one of these" : "Nothing else is waiting"}</h2>
          {!chosen.length && others.length > 1 && (
            <button
              className="link"
              title="What came up today, then the nearest milestone, then the star with the least time this week"
              onClick={() => setIds(others.slice(0, 3).map((t) => t.id))}
            >
              Suggest an order
            </button>
          )}
        </div>
        <div className="wait">
          {others.map((t) => (
            <div key={t.id}>
              <button
                className="pick"
                disabled={full}
                title={full ? "Five tasks are enough for one day" : "Add to the day"}
                onClick={() => setIds([...ids, t.id])}
              >
                {row(t)}
              </button>
              <button
                className="mini"
                aria-label={`Edit ${t.title}`}
                title="Edit"
                onClick={() => setEditing(t.id)}
              >
                …
              </button>
            </div>
          ))}
        </div>
      </section>
      {editing && open.some((t) => t.id === editing) && (
        <TaskForm task={open.find((t) => t.id === editing)!} onClose={() => setEditing(null)} />
      )}
      {event && <EventForm event={event.event} date={date} onClose={() => setEvent(null)} />}
    </div>
  );
}

export function PlanView() {
  const { today, setView, current } = useFocus();
  return (
    <main className="view" id="plan">
      <Planner
        date={today}
        confirm={current ? "Save the plan" : "Start the day"}
        onConfirm={() => setView("today")}
      />
    </main>
  );
}

export const milestoneLine = (m: { title: string; by?: string } | undefined) =>
  m ? `${m.title}${m.by ? `, ${shortDate(m.by)}` : ""}` : "No milestone yet";
