// @vitest-environment node
import { describe, expect, it } from "vitest";
import { actions } from "@/lib/actions";
import { addDays, focusDay, weekStart } from "@/lib/dates";
import { currentTask, emptyData, ordersOf, type Data, type Routine } from "@/lib/model";
import { normalize } from "@/lib/normalize";
import { canLose, scoreDay, scoreWeeks } from "@/lib/points";
import { readProposal, suggestOrder } from "@/lib/suggest";
import { timeline } from "@/lib/timeline";

const DAY = "2026-12-28"; // a Monday
const at = (time: string, day = DAY) => new Date(`${day}T${time}:00`).getTime();
const MIN = 60_000;

function start(...titles: string[]): Data {
  let d: Data = {
    ...emptyData(DAY),
    quests: [{ id: "s", name: "S", color: "sky", archived: false }],
  };
  for (const title of titles)
    d = actions.addTask(d, { id: title, title, questId: "s", estimate: 60 }, DAY);
  return actions.beginDay(d, DAY);
}
const routine = (days: Routine["days"] = [0, 1, 2, 3, 4, 5, 6]) => ({
  id: "r",
  title: "Read",
  questId: "",
  min: "1 page",
  goal: "20 pages",
  goalMinutes: 30,
  days,
});
const titles = (d: Data, date = DAY) => ordersOf(d, date).map((t) => t.title);
const total = (d: Data, date = DAY, today = DAY) => scoreDay(d, date, today).total;

describe("points", () => {
  it("reaches exactly zero when every minimum is met and nothing more", () => {
    let d = actions.saveRoutine(start("a"), routine(), DAY, "x");
    expect(total(d)).toBe(-60);
    d = actions.setRoutine(d, "r", DAY, 1);
    d = actions.finishEvening(d, DAY, at("21:30"), "");
    expect(total(d)).toBe(-20);
    d = actions.toggle(d, at("22:00"));
    d = actions.toggle(d, at("22:00") + 10 * MIN);
    expect(total(d)).toBe(10); // the ten minutes themselves still count
  });

  it("pays minutes, unbroken stretches, tasks and the number 1", () => {
    let d = start("a", "b");
    d = actions.toggle(d, at("09:00"));
    d = actions.finish(d, "a", at("10:40")); // 100 min = two unbroken stretches
    expect(total(d)).toBe(100 + 30 + 60 - 20);
    d = actions.finish(d, "b", at("11:00"), 15); // guessed, so no stretch
    expect(total(d)).toBe(100 + 30 + 60 - 20 + 15 + 10);
    expect(d.tasks.every((t) => t.scheduledDate === DAY)).toBe(true);
  });

  it("does not count a broken stretch as unbroken", () => {
    let d = start("a");
    for (const [a, b] of [
      ["09:00", "09:40"],
      ["09:41", "10:21"],
    ] as const)
      d = actions.toggle(actions.toggle(d, at(a)), at(b));
    expect(total(d)).toBe(80 - 20);
  });

  it("keeps the number 1 after a swap, and after it is moved to tomorrow", () => {
    let d = actions.doFirst(start("a", "b"), "b", at("09:00"));
    expect(titles(d)).toEqual(["b", "a"]);
    d = actions.finish(d, "b", at("09:30"), 5);
    expect(total(d)).toBe(5 + 10 - 40);

    const moved = actions.plan(start("a"), addDays(DAY, 1), ["a"], at("21:30"));
    expect(titles(moved)).toEqual([]);
    expect(total(moved)).toBe(-40);
  });

  it("remembers the untouched number 1 of a day that simply ended", () => {
    const next = addDays(DAY, 1);
    const d = actions.beginDay(start("a"), next);
    expect(titles(d, next)).toEqual(["a"]);
    expect(total(d, DAY, next)).toBe(-40);
  });

  it("gives routine minutes and the goal bonus for the full bar, and takes them back", () => {
    let d = actions.saveRoutine(start(), routine(), DAY, "x");
    d = actions.setRoutine(d, "r", DAY, 2);
    expect(total(d)).toBe(30 + 15 - 20);
    d = actions.setRoutine(d, "r", DAY, 2);
    expect(total(d)).toBe(-20);
    d = actions.setRoutine(d, "r", DAY, 1);
    expect(total(d)).toBe(-40);
  });

  it("costs nothing on a day off, before the rules began and from the third closed day", () => {
    const d = start("a");
    expect(total(actions.setDayOff(d, DAY, true))).toBe(0);
    expect(canLose(d, addDays(DAY, -1))).toBe(false);
    const later = addDays(DAY, 9);
    expect([1, 2, 3, 4].map((n) => scoreDay(d, addDays(DAY, n), later).total)).toEqual([
      -20, -20, 0, 0,
    ]);
  });

  it("keeps past days when the days of a routine change", () => {
    const before = addDays(DAY, -3);
    let d: Data = { ...start(), startedOn: before };
    d = actions.beginDay(d, before);
    d = actions.saveRoutine(d, routine(), before, "x");
    expect(total(d, before)).toBe(-40);
    d = actions.saveRoutine(d, routine([2]), DAY, "new");
    expect(total(d, before)).toBe(-40);
    expect(total(d)).toBe(-20); // Monday is no longer due
  });

  it("compares the week with the average of the last four", () => {
    let d: Data = start();
    const work = (day: string, minutes: number) => {
      const id = `w${day}`;
      d = actions.finish(
        actions.addTask(d, { id, title: id, questId: "" }, null),
        id,
        at("12:00", day),
        minutes,
      );
    };
    work(addDays(DAY, -7), 90);
    work(addDays(DAY, -14), 190);
    const w = scoreWeeks(d, DAY);
    expect(w.usual).toBe(150); // (100 + 200) / 2
    expect(w.best).toBe(200);
    expect(w.byDay.get(addDays(DAY, -20))).toBeNull();
    expect(weekStart(DAY)).toBe(DAY);
  });
});

describe("the day", () => {
  it("rolls leftovers over up to five, and lets them wait after an evening session", () => {
    const next = addDays(DAY, 1);
    const d = start("a", "b", "c", "d", "e", "f");
    expect(titles(d)).toHaveLength(5);
    expect(d.tasks.find((t) => t.id === "f")).toMatchObject({ scheduledDate: null, inbox: true });
    expect(titles(actions.beginDay(d, next), next)).toHaveLength(5);

    let planned = actions.plan(d, next, ["f"], at("21:30"));
    planned = actions.finishEvening(planned, DAY, at("21:35"), " slept badly ");
    expect(planned.days[DAY]?.answer).toBe("slept badly");
    planned = actions.beginDay(planned, next);
    expect(titles(planned, next)).toEqual(["f"]);
    expect(planned.tasks.some((t) => t.inbox)).toBe(false);
  });

  it("is the same object when a day starts that has already begun", () => {
    const d = start("a");
    expect(actions.beginDay(d, DAY)).toBe(d);
  });

  it("splits work across the start of a new day", () => {
    let d = start("a");
    const next = addDays(DAY, 1);
    d = actions.toggle(d, at("03:30", next)); // still Monday, the day starts at 4
    d = actions.toggle(d, at("04:10", next));
    expect(d.tasks[0]?.timeByDate).toEqual({ [DAY]: 1800, [next]: 600 });
    expect(focusDay(at("03:59", next), 4)).toBe(DAY);
  });

  it("switches to something more important and remembers where the work stopped", () => {
    let d = actions.toggle(start("a", "b", "c", "d", "e"), at("09:00"));
    d = actions.switchTo(d, { id: "x", title: "Call", questId: "" }, at("09:20"), "part 2");
    expect(currentTask(d, DAY)?.title).toBe("Call");
    expect(d.activeTimer.taskId).toBeNull();
    expect(titles(d)).toEqual(["Call", "a", "b", "c", "d"]);
    expect(d.tasks.find((t) => t.id === "a")).toMatchObject({
      note: "part 2",
      elapsedSeconds: 1200,
    });
    expect(d.tasks.find((t) => t.id === "e")?.scheduledDate).toBeNull();
  });

  it("books only the real part of a forgotten timer, and the evening stops the timer", () => {
    const running = actions.toggle(start("a"), at("09:00"));
    expect(actions.stopAfter(running, 3600).tasks[0]?.elapsedSeconds).toBe(3600);
    expect(actions.stopAfter(running, 0).tasks[0]?.elapsedSeconds).toBe(0);
    const closed = actions.finishEvening(running, DAY, at("10:00"), "");
    expect(closed.activeTimer.taskId).toBeNull();
    expect(closed.tasks[0]?.elapsedSeconds).toBe(3600);
  });

  it("lets orders flow around fixed times and never overlaps", () => {
    let d = start("a", "b", "c");
    d = actions.saveEvent(d, {
      id: "e",
      title: "Dentist",
      date: DAY,
      start: "10:00",
      end: "11:00",
    });
    const { pieces } = timeline(d, DAY, at("09:30"));
    const sorted = [...pieces].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++)
      expect(sorted[i]!.start).toBeGreaterThanOrEqual(sorted[i - 1]!.end);
    expect(pieces.filter((p) => p.kind === "order").length).toBeGreaterThanOrEqual(3);
  });

  it("moves a reached milestone to the list and leaves room for the next", () => {
    let d = actions.saveStar(start(), {
      id: "s",
      name: "S",
      color: "sky",
      milestone: { title: "Exam", by: DAY },
    });
    d = actions.reachMilestone(d, "s", DAY);
    expect(d.quests[0]?.milestone).toBeUndefined();
    expect(d.quests[0]?.reached).toEqual([{ title: "Exam", by: DAY, reachedOn: DAY }]);
  });
});

describe("old data", () => {
  const old = {
    version: 5,
    quests: [
      { id: "write", name: "One", color: "violet", archived: false },
      { id: "run", name: "Two", color: "teal", archived: false },
    ],
    tasks: [
      {
        id: "1",
        title: "Old",
        questId: "write",
        done: true,
        completedOn: "2026-12-01",
        elapsedSeconds: 3000,
        timeByDate: { "2026-12-01": 3000 },
        scheduledDate: "2026-12-01",
      },
      {
        id: "2",
        title: "Open",
        questId: "run",
        done: false,
        elapsedSeconds: 60,
        scheduledDate: "2026-12-17",
      },
      { id: "bad" },
    ],
    routines: [],
    activeTimer: { taskId: "2", startedAtTimestamp: at("09:00") },
  };

  it("turns version 5 into version 6 without losing time", () => {
    const d = normalize(old, at("10:00"))!;
    expect(d.version).toBe(6);
    expect(d.quests.map((q) => q.color)).toEqual(["ember", "sky"]);
    expect(d.tasks.filter((t) => t.title).map((t) => t.title)).toEqual(["Old", "Open"]);
    expect(d.tasks[0]?.timeByDate).toEqual({ "2026-12-01": 3000 });
    expect(d.activeTimer.taskId).toBe("2");
    expect(d.startedOn).toBe(DAY);
    expect(d.setupDone).toBe(false);
    // Days before the new rules earn points and never lose any.
    expect(scoreDay(d, "2026-12-01", DAY).total).toBe(60);
    expect(scoreDay(d, "2026-12-02", DAY).total).toBe(0);
  });

  it("reads its own output unchanged, and survives nonsense", () => {
    const d = normalize(old, at("10:00"))!;
    expect(normalize(JSON.parse(JSON.stringify(d)), at("11:00"))).toEqual(d);
    for (const junk of [null, 5, "x", [], {}, { quests: 1, tasks: [null, 3] }])
      expect(normalize(junk, at("10:00"))).toBeNull();
    expect(normalize({ version: 6, quests: [null], tasks: [null, 3] }, at("10:00"))?.tasks).toEqual(
      [],
    );
  });
});

describe("suggestions", () => {
  it("puts new things first, then the nearest milestone", () => {
    let d: Data = {
      ...emptyData(DAY),
      quests: [
        {
          id: "far",
          name: "Far",
          color: "sky",
          archived: false,
          milestone: { title: "f", by: "2027-06-01" },
        },
        {
          id: "near",
          name: "Near",
          color: "iris",
          archived: false,
          milestone: { title: "n", by: "2027-01-05" },
        },
      ],
    };
    d = actions.addTask(d, { id: "1", title: "far", questId: "far" }, null);
    d = actions.addTask(d, { id: "2", title: "near", questId: "near" }, null);
    d = actions.finishEvening(d, DAY, at("21:30"), "");
    d = actions.keepForTonight(d, { id: "3", title: "new", questId: "" });
    expect(suggestOrder(d, DAY).map((t) => t.title)).toEqual(["new", "near", "far"]);
  });

  it("reads a proposal, links what exists and drops what it cannot use", () => {
    const d = start("a");
    const p = readProposal(
      {
        note: "Hi",
        tasks: [{ id: "a" }, { title: "New", star: "s", estimate: 45, why: "Soon" }, { x: 1 }, 7],
      },
      d,
    );
    expect(p?.tasks.map((t) => [t.title, t.id, t.questId, t.estimate])).toEqual([
      ["a", "a", "s", undefined],
      ["New", undefined, "s", 45],
    ]);
    expect(readProposal({ tasks: [] }, d)).toBeNull();
    expect(readProposal("x", d)).toBeNull();
  });
});
