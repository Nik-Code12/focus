import { useMemo, useState, type CSSProperties } from "react";
import { addDays, durationLabel, longDate, weekStart } from "@/lib/dates";
import { scoreDay, scoreWeeks, signed } from "@/lib/points";
import { useFocus } from "./focus-state";

const WEEKS = 26;
/** Points for the brightest colour in the heat map. */
const BRIGHT = 380;

function heat(points: number): string {
  const t = Math.min(1, Math.max(0, points) / BRIGHT) * 3;
  const i = Math.min(2, Math.floor(t));
  return `color-mix(in oklab, var(--g${i + 1}) ${Math.round((t - i) * 100)}%, var(--g${i}))`;
}

const spaced = (n: number) => signed(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, "\u202f");

export function PointsView() {
  const { live, today } = useFocus();
  const [picked, setPicked] = useState<string | null>(null);
  const date = picked ?? today;
  const weeks = useMemo(() => scoreWeeks(live, today), [live, today]);
  const score = scoreDay(live, date, today);
  const monday = weekStart(today);
  const days = Array.from({ length: WEEKS * 7 }, (_, i) => addDays(monday, i - (WEEKS - 1) * 7));
  const done = live.tasks.filter((t) => t.done && t.completedOn === date);
  const answer = live.days[date]?.answer;
  return (
    <main className="view" id="points">
      <section>
        <h2 className="when">{date === today ? "Today" : longDate(date)}</h2>
        <p className="huge">{signed(score.total)}</p>
        <ul className="sum">
          {score.parts.map((p) => (
            <li key={p.label}>
              <span>{p.label}</span>
              <b>{signed(p.n)}</b>
            </li>
          ))}
          {!score.parts.length && <li>Nothing was tracked on this day.</li>}
        </ul>
        {done.length > 0 && (
          <p className="did">
            <b>Done:</b>{" "}
            {done
              .map((t) => {
                const m = (t.timeByDate?.[date] ?? 0) / 60;
                return m >= 1 ? `${t.title} (${durationLabel(m)})` : t.title;
              })
              .join(", ")}
          </p>
        )}
        {answer && (
          <p className="did">
            <b>You wrote:</b> {answer}
          </p>
        )}
        {picked && picked !== today && (
          <button className="link" onClick={() => setPicked(null)}>
            Back to today
          </button>
        )}
      </section>
      <section>
        <div className="trio">
          <p>
            <b>{spaced(weeks.thisWeek)}</b>
            <span>this week</span>
          </p>
          <p>
            <b>{weeks.usual === null ? "–" : spaced(weeks.usual)}</b>
            <span>your usual week</span>
          </p>
          <p>
            <b>{spaced(weeks.best)}</b>
            <span>your best week</span>
          </p>
        </div>
        <div className="heat" role="group" aria-label="Points per day for the last 26 weeks">
          {days.map((d) => {
            const v = weeks.byDay.get(d);
            if (d > today) return <span key={d} />;
            const name = v == null ? "Before Focus" : `${signed(v)} points`;
            return (
              <button
                key={d}
                className={`${v != null && v < 0 ? "neg" : ""} ${d === date ? "new" : ""}`}
                style={{ "--c": heat(v ?? 0) } as CSSProperties}
                title={`${longDate(d)}: ${name}`}
                aria-label={`${longDate(d)}: ${name}`}
                aria-pressed={d === date}
                tabIndex={d === date ? 0 : -1}
                onClick={() => setPicked(d)}
                onKeyDown={(e) => {
                  const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[e.key];
                  if (!step) return;
                  e.preventDefault();
                  const to = addDays(d, step);
                  if (to > today || to < days[0]!) return;
                  setPicked(to);
                  const all = e.currentTarget.parentElement?.children;
                  (all?.[days.indexOf(to)] as HTMLElement | undefined)?.focus();
                }}
              />
            );
          })}
        </div>
        <p className="key">
          The last 26 weeks. An outline is a day below your minimum. Pick a day to see it.
        </p>
      </section>
    </main>
  );
}
