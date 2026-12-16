import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CelebrationOverlay, ACTION_TOAST_MS } from "@/components/CelebrationOverlay";
import { QuestProvider, useQuest } from "@/components/quest-state";
import { TaskChecklist } from "@/components/TaskChecklist";
import {
  addDaysISO,
  DEFAULT_DAY_START_HOUR,
  focusDayISO,
  initialQuests,
  type QuestData,
  type Task,
} from "@/lib/quest-model";
import { actions, captureTaskUndo, STORAGE_KEY } from "@/lib/store";

vi.mock("@/lib/rewards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rewards")>()),
  playTaskCompleteChime: vi.fn(),
  playDayWonChord: vi.fn(),
  playSubstepTick: vi.fn(),
}));

const today = () => focusDayISO(Date.now(), DEFAULT_DAY_START_HOUR);

function task(id: string, title: string, patch: Partial<Task> = {}): Task {
  return {
    id,
    title,
    questId: "north-1",
    elapsedSeconds: 0,
    done: false,
    scheduledDate: today(),
    ...patch,
  };
}

function baseData(tasks: Task[], patch: Partial<QuestData> = {}): QuestData {
  return {
    version: 5,
    quests: initialQuests.map((q) => ({ ...q })),
    tasks,
    activeTimer: { taskId: null, startedAtTimestamp: null },
    weeklyFloorGoal: 20,
    dailyFloorGoal: 3,
    ...patch,
  };
}

/** Buttons that call the provider's actions, plus a readout of the tasks. */
function Harness() {
  const q = useQuest();
  return (
    <div>
      {q.tasks.map((t) => (
        <section key={t.id} aria-label={t.title}>
          <span>{t.done ? "done" : "open"}</span>
          <span>{t.scheduledDate ?? "backlog"}</span>
          <span>{q.activeId === t.id ? (q.running ? "running" : "in pod") : ""}</span>
          <button type="button" onClick={() => q.complete(t.id)}>
            complete {t.title}
          </button>
          <button type="button" onClick={() => q.deleteTask(t.id)}>
            delete {t.title}
          </button>
          <button type="button" onClick={() => q.moveTaskToDate(t.id, addDaysISO(q.todayISO, 1))}>
            tomorrow {t.title}
          </button>
          <button type="button" onClick={() => q.moveTaskToDate(t.id, q.todayISO)}>
            today {t.title}
          </button>
          <TaskChecklist task={t} />
        </section>
      ))}
      <p data-testid="order">{q.tasks.map((t) => t.title).join(",")}</p>
      <CelebrationOverlay />
    </div>
  );
}

function renderWith(data: QuestData) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  render(
    <QuestProvider>
      <Harness />
    </QuestProvider>,
  );
}

const card = (title: string) => screen.getByRole("region", { name: title });
/** The action toast (the completion reward toast is a status region too). */
const toast = () => {
  const el = screen.getAllByRole("status").find((s) => s.classList.contains("action-toast"));
  if (!el) throw new Error("no action toast");
  return el;
};
const noToast = () => document.querySelector(".action-toast") === null;

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("undoTaskChange (store)", () => {
  it("puts a deleted task back in its old place, with its running timer", () => {
    const before = baseData([task("a", "A"), task("b", "B"), task("c", "C")], {
      activeTimer: { taskId: "b", startedAtTimestamp: 1_000 },
    });
    const after = actions.deleteTask(before, "b");
    const undo = captureTaskUndo(before, after, "b")!;
    const restored = actions.undoTaskChange(after, undo);
    expect(restored.tasks.map((t) => t.id)).toEqual(["a", "b", "c"]);
    expect(restored.activeTimer).toEqual({ taskId: "b", startedAtTimestamp: 1_000 });
  });

  it("reverts the day-won mark set by the completion it undoes", () => {
    const before = baseData([task("a", "A")]);
    const after = actions.complete(before, "a", Date.now());
    expect(after.dayWonOn).toBe(today());
    const restored = actions.undoTaskChange(after, captureTaskUndo(before, after, "a")!);
    expect(restored.tasks[0]?.done).toBe(false);
    expect(restored.tasks[0]?.completedOn).toBeUndefined();
    expect(restored.dayWonOn).toBeUndefined();
  });

  it("keeps the logged time and the current timer when the timer changed since", () => {
    const start = Date.now() - 600_000;
    const before = baseData([task("a", "A"), task("b", "B")], {
      activeTimer: { taskId: "a", startedAtTimestamp: start },
    });
    const after = actions.complete(before, "a", Date.now());
    const meanwhile = actions.startTimer(after, "b", Date.now());
    const restored = actions.undoTaskChange(meanwhile, captureTaskUndo(before, after, "a")!);
    expect(restored.activeTimer.taskId).toBe("b");
    expect(restored.tasks.find((t) => t.id === "a")?.elapsedSeconds).toBeGreaterThanOrEqual(600);
  });

  it("refuses when the day has no room for the task any more", () => {
    const before = baseData([
      task("a", "A"),
      task("b", "B"),
      task("c", "C"),
      task("d", "D"),
      task("e", "E"),
    ]);
    const after = actions.deleteTask(before, "e");
    const refilled = actions.addTask(
      after,
      { id: "f", title: "F", scheduledDate: today(), questId: "north-1" },
      "bottom",
      today(),
    );
    const restored = actions.undoTaskChange(refilled, captureTaskUndo(before, after, "e")!);
    expect(restored).toBe(refilled);
  });
});

describe("action toast", () => {
  it("offers the next task after a completion, and Start starts it", async () => {
    renderWith(
      baseData([task("a", "Write intro"), task("b", "Send draft")], {
        activeTimer: { taskId: "a", startedAtTimestamp: null },
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "complete Write intro" }));
    expect(toast()).toHaveTextContent("Next: Send draft");
    expect(toast()).toHaveTextContent("Done: Write intro");
    expect(within(toast()).getByRole("button", { name: /Start/ })).toHaveTextContent("Space");
    fireEvent.click(within(toast()).getByRole("button", { name: /Start/ }));
    expect(card("Send draft")).toHaveTextContent("running");
    expect(noToast()).toBe(true);
  });

  it("undoes a completion", async () => {
    renderWith(baseData([task("a", "Write intro"), task("b", "Send draft")]));
    fireEvent.click(await screen.findByRole("button", { name: "complete Write intro" }));
    expect(card("Write intro")).toHaveTextContent("done");
    fireEvent.click(within(toast()).getByRole("button", { name: "Undo" }));
    expect(card("Write intro")).toHaveTextContent("open");
  });

  it('says "Task completed" when nothing is left on Today', async () => {
    renderWith(baseData([task("a", "Write intro")]));
    fireEvent.click(await screen.findByRole("button", { name: "complete Write intro" }));
    expect(toast()).toHaveTextContent("Task completed");
    expect(within(toast()).queryByRole("button", { name: /Start/ })).not.toBeInTheDocument();
  });

  it("undoes a delete with Ctrl+Z, back in the same place", async () => {
    renderWith(baseData([task("a", "A"), task("b", "B"), task("c", "C")]));
    fireEvent.click(await screen.findByRole("button", { name: "delete B" }));
    expect(toast()).toHaveTextContent("Task deleted");
    expect(screen.getByTestId("order")).toHaveTextContent("A,C");
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(screen.getByTestId("order")).toHaveTextContent("A,B,C");
  });

  it("undoes a move to another day, but stays quiet for a move within the same day", async () => {
    renderWith(baseData([task("a", "A"), task("b", "B")]));
    fireEvent.click(await screen.findByRole("button", { name: "today A" }));
    expect(noToast()).toBe(true);
    const orderBefore = screen.getByTestId("order").textContent;
    fireEvent.click(screen.getByRole("button", { name: "tomorrow A" }));
    expect(toast()).toHaveTextContent("Moved to Tomorrow");
    fireEvent.click(within(toast()).getByRole("button", { name: "Undo" }));
    expect(card("A")).toHaveTextContent(today());
    expect(screen.getByTestId("order").textContent).toBe(orderBefore);
  });

  it("closes on its own, but not while the pointer is over it", async () => {
    renderWith(baseData([task("a", "A"), task("b", "B")]));
    await screen.findByRole("button", { name: "delete A" });
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "delete A" }));
    fireEvent.mouseEnter(toast());
    act(() => vi.advanceTimersByTime(ACTION_TOAST_MS + 1000));
    expect(toast()).toBeInTheDocument();
    fireEvent.mouseLeave(toast());
    act(() => vi.advanceTimersByTime(ACTION_TOAST_MS + 10));
    expect(noToast()).toBe(true);
  });
});

describe("checklist momentum", () => {
  const withSteps = () =>
    baseData([
      task("a", "Write intro", {
        checklist: [
          { id: "s1", title: "Outline", done: true },
          { id: "s2", title: "First draft", done: false },
        ],
      }),
    ]);

  it("offers to complete the task when its last step is ticked", async () => {
    renderWith(withSteps());
    fireEvent.click(await screen.findByRole("button", { name: "Complete sub-step First draft" }));
    expect(toast()).toHaveTextContent("All steps done");
    fireEvent.click(within(toast()).getByRole("button", { name: "Complete task" }));
    expect(card("Write intro")).toHaveTextContent("done");
  });

  it("renames a step on double-click; Escape keeps the old name", async () => {
    renderWith(withSteps());
    fireEvent.doubleClick(await screen.findByText("First draft"));
    const field = screen.getByRole("textbox", { name: "Rename sub-step First draft" });
    fireEvent.change(field, { target: { value: "Rough draft" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(screen.getByText("Rough draft")).toBeInTheDocument();

    fireEvent.doubleClick(screen.getByText("Rough draft"));
    const again = screen.getByRole("textbox", { name: "Rename sub-step Rough draft" });
    fireEvent.change(again, { target: { value: "Something else" } });
    fireEvent.keyDown(again, { key: "Escape" });
    expect(screen.getByText("Rough draft")).toBeInTheDocument();
    expect(screen.queryByText("Something else")).not.toBeInTheDocument();
  });
});
