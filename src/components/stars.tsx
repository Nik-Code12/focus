import { useState } from "react";
import { actions } from "@/lib/actions";
import { durationLabel, longDate, shortDate } from "@/lib/dates";
import { MAX_STARS, activeStars, ordersOf, type Star } from "@/lib/model";
import { playDayWonChord } from "@/lib/sounds";
import { useAsk } from "./ask";
import { useFocus } from "./focus-state";
import { StarForm } from "./forms";
import { LivingOrb } from "./light";

function StarColumn({ star, onEdit }: { star: Star; onEdit: () => void }) {
  const { data, live, today, apply, say } = useFocus();
  const ask = useAsk();
  const { milestone, reached } = star;
  const seconds = live.tasks
    .filter((t) => t.questId === star.id)
    .reduce((a, t) => a + (t.timeByDate?.[today] ?? 0), 0);
  const total = live.tasks
    .filter((t) => t.questId === star.id)
    .reduce((a, t) => a + t.elapsedSeconds, 0);
  const open = ordersOf(data, today).filter((t) => t.questId === star.id).length;
  const last = reached?.[reached.length - 1];
  return (
    <section className="star">
      <button className="ball" aria-label={`Edit ${star.name}`} onClick={onEdit}>
        <LivingOrb name={star.color} />
      </button>
      <h2>{star.name}</h2>
      {milestone ? (
        <p>
          <b>{milestone.title}</b>
          {milestone.by && ` by ${longDate(milestone.by).replace(/^\w+,? /, "")}`}
        </p>
      ) : (
        <p>
          <button className="link" onClick={onEdit}>
            Set the next milestone
          </button>
        </p>
      )}
      <p>
        {seconds >= 60
          ? `${durationLabel(seconds / 60)} today`
          : open
            ? `${open} ${open > 1 ? "tasks" : "task"} today`
            : "Nothing planned today"}
        {total >= 3600 && `, ${durationLabel(total / 60)} in all`}
      </p>
      {milestone && (
        <button
          className="link"
          onClick={async () => {
            const a = await ask({
              title: `“${milestone.title}” is reached?`,
              text: "It moves to your reached milestones, and you can set the next one.",
              buttons: [
                ["yes", "Yes, reached"],
                ["cancel", "Not yet"],
              ],
            });
            if (!a) return;
            apply((d) => actions.reachMilestone(d, star.id, today));
            playDayWonChord(data.settings.sound);
            say(`${milestone.title}: reached. Well done.`);
          }}
        >
          Milestone reached
        </button>
      )}
      {last?.reachedOn && !milestone && (
        <p>
          Reached: {last.title}, {shortDate(last.reachedOn)}
        </p>
      )}
    </section>
  );
}

export function StarsView() {
  const { data } = useFocus();
  const [form, setForm] = useState<{ star?: Star } | null>(null);
  const stars = activeStars(data);
  return (
    <main className="view" id="stars">
      {stars.map((s) => (
        <StarColumn key={s.id} star={s} onEdit={() => setForm({ star: s })} />
      ))}
      {stars.length < MAX_STARS && (
        <section className="star">
          <button className="glass solid" onClick={() => setForm({})}>
            Add a North Star
          </button>
        </section>
      )}
      {form && <StarForm star={form.star} onClose={() => setForm(null)} />}
    </main>
  );
}
