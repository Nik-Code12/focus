import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { actions, withRunning, type NewTask } from "@/lib/actions";
import { addDays, focusDay, momentOf, timeToMinutes } from "@/lib/dates";
import { getFocusDesktop } from "@/lib/desktop-bridge";
import {
  LONG_SESSION,
  MAX_ORDERS,
  MAX_STARS,
  activeStars,
  currentTask,
  emptyData,
  ordersOf,
  starOf,
  type Data,
  type Task,
} from "@/lib/model";
import { scoreDay, signed } from "@/lib/points";
import {
  playDayWonChord,
  playSprintDoneChime,
  playSubstepTick,
  playTaskCompleteChime,
  playTomorrowLockedChime,
} from "@/lib/sounds";
import {
  loadLocal,
  readDisk,
  saveDisk,
  saveLocal,
  setWriteListener,
  setWritesEnabled,
  type DiskRead,
} from "@/lib/storage";
import { useAsk } from "./ask";

export type View = "today" | "stars" | "points" | "evening" | "plan" | "setup";
export type Toast = { id: number; message: string; undo?: () => void };
type Op = (data: Data) => Data;

/** The page looks at the clock this often; stopwatches tick on their own. */
const STEP = 15_000;
const step = (ms: number) => Math.floor(ms / STEP) * STEP;
/** A timer running this long was probably forgotten. */
const FORGOTTEN = 3 * 3600;

export const newId = () => crypto.randomUUID();

function useFocusState() {
  const ask = useAsk();
  const [data, setData] = useState<Data>(() => emptyData("2000-01-01"));
  const [today, setToday] = useState("2000-01-01");
  const [now, setNow] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [view, setView] = useState<View>("today");
  const [toast, setToast] = useState<Toast | null>(null);
  /** Plans being made, per day. They only count once they are confirmed. */
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  /** The evening session keeps its place while another page is open. */
  const [evening, setEvening] = useState<{ step: number; answer: string }>({ step: 0, answer: "" });
  /** Counts finished tasks, so the card knows when to flood with light. */
  const [bursts, setBursts] = useState(0);
  const dataRef = useRef(data);
  const todayRef = useRef(today);
  /** Changes made before the data file was read; they are repeated on top of it. */
  const early = useRef<Op[] | null>([]);

  const commit = useCallback((op: Op): boolean => {
    early.current?.push(op);
    const before = dataRef.current;
    const after = op(before);
    if (after === before) return false;
    dataRef.current = after;
    setData(after);
    setNow(step(Date.now()));
    setToast((t) => (t?.undo ? null : t));
    saveLocal(after);
    saveDisk(after);
    return true;
  }, []);

  const say = useCallback((message: string, undo?: () => void) => {
    setToast({ id: Date.now() + Math.random(), message, ...(undo ? { undo } : {}) });
  }, []);

  /** Shows a message that can take the last change back. */
  const sayWithUndo = useCallback(
    (message: string, before: Data) => {
      const after = dataRef.current;
      say(message, () => {
        if (dataRef.current === after) commit(() => before);
        setToast(null);
      });
    },
    [commit, say],
  );

  /** Moves on to the current Focus day when the clock says so. */
  const syncDay = useCallback(
    (at: number) => {
      const day = focusDay(at, dataRef.current.settings.dayStartHour);
      setNow(step(at));
      if (day !== todayRef.current) {
        todayRef.current = day;
        setToday(day);
        setDrafts({});
        setEvening({ step: 0, answer: "" });
      }
      commit((d) => actions.beginDay(d, day));
    },
    [commit],
  );

  const applyDisk = useCallback(
    (read: DiskRead) => {
      if (read.status === "error") {
        setWritesEnabled(false);
        setProblem(read.message);
      } else {
        const ops = early.current ?? [];
        early.current = null;
        setProblem(null);
        setWritesEnabled(read.status === "ready");
        if (read.status === "ready" && read.data) {
          const next = ops.reduce((d, op) => op(d), read.data);
          dataRef.current = next;
          setData(next);
          saveLocal(next);
        }
        if (!(read.status === "ready" && read.data) || ops.length > 0) saveDisk(dataRef.current);
        syncDay(Date.now());
      }
      setView((v) => (v === "today" && !dataRef.current.setupDone ? "setup" : v));
      setLoaded(true);
    },
    [syncDay],
  );

  useEffect(() => {
    const at = Date.now();
    const local = loadLocal(at);
    dataRef.current = local;
    setData(local);
    todayRef.current = focusDay(at, local.settings.dayStartHour);
    setToday(todayRef.current);
    setNow(step(at));
    let gone = false;
    setWriteListener((ok) => setProblem(ok ? null : "Your last change could not be saved."));
    void readDisk().then((read) => {
      if (!gone) applyDisk(read);
    });
    return () => {
      gone = true;
      setWriteListener(null);
      setWritesEnabled(false);
    };
  }, [applyDisk]);

  const retry = useCallback(() => {
    if (early.current === null) saveDisk(dataRef.current);
    else void readDisk().then(applyDisk);
  }, [applyDisk]);

  useEffect(() => {
    if (!loaded) return;
    const look = () => syncDay(Date.now());
    const timer = window.setInterval(look, STEP);
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [loaded, syncDay]);

  const startedAt = data.activeTimer.startedAtTimestamp;
  const live = useMemo(
    () => (startedAt === null ? data : withRunning(data, Math.max(now, startedAt))),
    [data, now, startedAt],
  );
  const score = useMemo(() => scoreDay(live, today, today), [live, today]);
  const current = currentTask(data, today);
  const sound = data.settings.sound;

  // Every unbroken 50 minutes: a chime, and a notification when the window is not in front.
  const longs = startedAt === null ? 0 : Math.floor((now - startedAt) / 1000 / LONG_SESSION);
  const title = current?.title ?? "";
  useEffect(() => {
    if (startedAt === null) return;
    const desktop = getFocusDesktop();
    const at = startedAt + (longs + 1) * LONG_SESSION * 1000;
    const wait = at - Date.now();
    if (wait <= 0) return;
    desktop?.scheduleSprintAlert?.({
      at,
      title: "50 minutes without a break, +15 points",
      body: title,
      silent: !sound,
    });
    const timer = window.setTimeout(() => {
      if (Date.now() - at > 60_000) return;
      if (!desktop || document.hasFocus()) playSprintDoneChime(sound);
      say("50 minutes without a break. +15 points.");
    }, wait);
    return () => {
      window.clearTimeout(timer);
      desktop?.cancelSprintAlert?.();
    };
  }, [startedAt, longs, title, sound, say]);

  // The evening session calls by itself.
  const eveningAt = momentOf(today, timeToMinutes(data.settings.eveningTime));
  const eveningDone = Boolean(data.days[today]?.eveningAt);
  useEffect(() => {
    if (!loaded || eveningDone) return;
    const desktop = getFocusDesktop();
    desktop?.scheduleEveningAlert?.({
      at: eveningAt,
      title: "Time for the evening session",
      body: "Look back for a moment, then set tomorrow.",
      silent: !sound,
    });
    return () => desktop?.scheduleEveningAlert?.(null);
  }, [loaded, eveningDone, eveningAt, sound]);

  // After three hours the timer was probably forgotten. Ask once per session.
  const asked = useRef<number | null>(null);
  const forgotten = startedAt !== null && now - startedAt >= FORGOTTEN * 1000;
  useEffect(() => {
    if (!loaded || !forgotten || startedAt === null || asked.current === startedAt) return;
    asked.current = startedAt;
    void ask({
      title: "How much of it was real work?",
      text: `The timer for “${title}” has been running for more than three hours.`,
      buttons: [
        ["all", "All of it, keep going"],
        ["3600", "1 hour"],
        ["7200", "2 hours"],
        ["10800", "3 hours"],
        ["0", "None of it"],
      ],
    }).then((a) => {
      if (a && a.choice !== "all") commit((d) => actions.stopAfter(d, Number(a.choice)));
    });
  }, [loaded, forgotten, startedAt, title, ask, commit]);

  // Quick capture: a small window that opens with a global shortcut.
  useEffect(() => {
    getFocusDesktop()?.syncQuickCaptureMeta?.({
      northStars: activeStars(data)
        .slice(0, MAX_STARS)
        .map(({ id, name, color }) => ({ id, name, color })),
      todayFull: ordersOf(data, today).length >= MAX_ORDERS,
    });
  }, [data, today]);
  useEffect(() => {
    if (!loaded) return;
    return getFocusDesktop()?.onQuickCapture?.((capture) => {
      if (!capture?.title?.trim()) return undefined;
      const id = capture.id || newId();
      const task: NewTask = { id, title: capture.title, questId: capture.questId };
      const day = todayRef.current;
      commit((d) =>
        capture.target === "today"
          ? actions.addTask(d, task, day)
          : actions.keepForTonight(d, task),
      );
      const placed = dataRef.current.tasks.find((t) => t.id === id);
      return {
        id,
        target: placed?.scheduledDate === day ? "today" : "backlog",
        questName: starOf(dataRef.current, capture.questId)?.name ?? "",
      };
    });
  }, [loaded, commit]);

  const pointsNow = () =>
    scoreDay(withRunning(dataRef.current, Date.now()), todayRef.current, todayRef.current).total;

  return {
    data,
    /** The data with the running session counted in. */
    live,
    today,
    tomorrow: addDays(today, 1),
    now,
    loaded,
    problem,
    retry,
    view,
    setView,
    toast,
    setToast,
    say,
    bursts,
    drafts,
    setDrafts,
    evening,
    setEvening,
    score,
    current,
    running: startedAt !== null,
    startedAt,
    eveningDone,
    eveningDue: now >= eveningAt,
    apply: commit,

    toggle() {
      commit((d) => actions.toggle(d, Date.now()));
    },

    async finish(task: Task) {
      const before = dataRef.current;
      const points = pointsNow();
      const running = before.activeTimer.taskId === task.id ? before.activeTimer : null;
      const tracked =
        task.elapsedSeconds +
        (running?.startedAtTimestamp ? (Date.now() - running.startedAtTimestamp) / 1000 : 0);
      let minutes = 0;
      if (tracked < 120) {
        const a = await ask({
          title: "How long did it take?",
          text: "The timer was not running, so a rough answer is enough.",
          buttons: [
            ["5", "5 min"],
            ["15", "15 min"],
            ["30", "30 min"],
            ["60", "1 h"],
            ["90", "90 min"],
            ["120", "2 h"],
            ["cancel", "Not done yet"],
          ],
        });
        if (!a) return;
        minutes = Number(a.choice);
      }
      if (!commit((d) => actions.finish(d, task.id, Date.now(), minutes))) return;
      setBursts((n) => n + 1);
      const day = todayRef.current;
      const last = ordersOf(dataRef.current, day).length === 0;
      if (last || dataRef.current.days[day]?.firstId === task.id) playDayWonChord(sound);
      else playTaskCompleteChime(sound);
      sayWithUndo(`${task.title} is done. ${signed(pointsNow() - points)} points.`, before);
    },

    async doFirst(task: Task) {
      const first = currentTask(dataRef.current, todayRef.current);
      if (!first || first.id === task.id) return;
      const a = await ask({
        title: `Do “${task.title}” first?`,
        text: `“${first.title}” moves to second place.`,
        buttons: [
          ["yes", "Swap"],
          ["cancel", "Keep the order"],
        ],
      });
      if (a) commit((d) => actions.doFirst(d, task.id, Date.now()));
    },

    async cameUp() {
      const task = currentTask(dataRef.current, todayRef.current);
      const a = await ask({
        title: "Something came up",
        input: { label: "What is it?", hint: "Call the landlord back", need: true },
        text: task ? `Is it more important than “${task.title}”?` : "Start with it now?",
        buttons: [
          ["yes", "Yes, switch now"],
          ["no", "No, keep it for tonight"],
          ["cancel", "Cancel"],
        ],
      });
      if (!a) return;
      const created: NewTask = { id: newId(), title: a.text, questId: "" };
      if (a.choice === "no") {
        commit((d) => actions.keepForTonight(d, created));
        say("Kept for tonight. Back to your task.");
        return;
      }
      let note = "";
      if (task && (task.elapsedSeconds > 0 || startedAt !== null)) {
        const n = await ask({
          title: "Where did you stop?",
          input: { label: "One line is enough", hint: "Question 5, part b" },
          buttons: [
            ["save", "Save and switch"],
            ["skip", "Skip"],
          ],
        });
        note = n?.choice === "save" ? n.text : "";
      }
      commit((d) => actions.switchTo(d, created, Date.now(), note));
    },

    tickRoutine(id: string, level: 1 | 2) {
      commit((d) => actions.setRoutine(d, id, todayRef.current, level));
      const log = dataRef.current.routines.find((r) => r.id === id)?.logsByDate[todayRef.current];
      if (log && log.level >= level) playSubstepTick(sound);
    },

    finishEvening(answer: string) {
      commit((d) => actions.finishEvening(d, todayRef.current, Date.now(), answer));
      playTomorrowLockedChime(sound);
    },

    async deleteTask(task: Task) {
      const before = dataRef.current;
      if (commit((d) => actions.deleteTask(d, task.id)))
        sayWithUndo(`“${task.title}” was deleted.`, before);
    },
  };
}

export type FocusState = ReturnType<typeof useFocusState>;
const FocusContext = createContext<FocusState | null>(null);

export function FocusProvider({ children }: { children: ReactNode }) {
  return <FocusContext.Provider value={useFocusState()}>{children}</FocusContext.Provider>;
}

export function useFocus(): FocusState {
  const state = useContext(FocusContext);
  if (!state) throw new Error("useFocus needs a FocusProvider");
  return state;
}
