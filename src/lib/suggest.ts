import { addDays, weekStart } from "./dates";
import { starOf, type Data, type Task } from "./model";

/** What Claude left in the inbox of the evening plan. Nothing happens until it is accepted. */
export type Proposal = {
  date: string;
  note: string;
  tasks: {
    key: string;
    title: string;
    /** An existing open task, when the suggestion is about one. */
    id?: string;
    questId: string;
    estimate?: number;
    why: string;
  }[];
};

/**
 * A simple order for the open tasks: what came in today, then the nearest milestone date, then
 * the star that got the least attention this week.
 */
export function suggestOrder(data: Data, today: string): Task[] {
  const monday = weekStart(today);
  const attention = new Map<string, number>();
  for (const t of data.tasks)
    for (const [date, seconds] of Object.entries(t.timeByDate ?? {}))
      if (date >= monday) attention.set(t.questId, (attention.get(t.questId) ?? 0) + seconds);
  const far = addDays(today, 3650);
  const due = (t: Task) => starOf(data, t.questId)?.milestone?.by ?? far;
  return data.tasks
    .filter((t) => !t.done)
    .map((t, i) => ({ t, i }))
    .sort(
      (a, b) =>
        Number(b.t.scheduledDate === today) - Number(a.t.scheduledDate === today) ||
        Number(b.t.inbox ?? false) - Number(a.t.inbox ?? false) ||
        due(a.t).localeCompare(due(b.t)) ||
        (attention.get(a.t.questId) ?? 0) - (attention.get(b.t.questId) ?? 0) ||
        a.i - b.i,
    )
    .map(({ t }) => t);
}

/** Checks a stored proposal and links it to stars and tasks that exist. */
export function readProposal(raw: unknown, data: Data): Proposal | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const stars = data.quests.filter((q) => !q.archived);
  const tasks = (Array.isArray(r["tasks"]) ? r["tasks"] : []).slice(0, 10).flatMap((x, i) => {
    if (!x || typeof x !== "object") return [];
    const t = x as Record<string, unknown>;
    const known = data.tasks.find((k) => k.id === t["id"] && !k.done);
    const title = known?.title ?? str(t["title"], 300);
    if (!title) return [];
    const name = str(t["star"], 60).toLowerCase();
    const star = stars.find((s) => s.id === t["star"] || s.name.toLowerCase() === name);
    const minutes = Number(t["estimate"]);
    return [
      {
        key: known?.id ?? `new-${i}-${title}`,
        title,
        ...(known ? { id: known.id } : {}),
        questId: known?.questId ?? star?.id ?? "",
        ...(minutes > 0 && minutes <= 600 ? { estimate: Math.round(minutes) } : {}),
        why: str(t["why"], 200),
      },
    ];
  });
  if (!tasks.length) return null;
  return { date: str(r["date"], 10), note: str(r["note"], 300), tasks };
}
