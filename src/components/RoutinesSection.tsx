import { useEffect, useId, useMemo, useState } from "react";
import { Check, ChevronDown, Clock, Pencil, Plus, Repeat, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useQuest } from "@/components/quest-state";
import { QuestBadge } from "@/components/quest-workspace";
import {
  addDaysISO,
  DEFAULT_ROUTINE_MINUTES,
  formatRoutineSchedule,
  formatShortDateLabel,
  getNextScheduledDates,
  isRoutineScheduledOnDate,
  isValidDateISO,
  isValidTimeHHMM,
  routineWeeklyProgress,
  sortRoutinesByTime,
  type Routine,
  type RoutineIntervalUnit,
  type RoutineSchedule,
  type WeekdayIndex,
} from "@/lib/quest-model";

const WEEKDAY_CHOICES: Array<{ day: WeekdayIndex; short: string; full: string }> = [
  { day: 1, short: "M", full: "Monday" },
  { day: 2, short: "T", full: "Tuesday" },
  { day: 3, short: "W", full: "Wednesday" },
  { day: 4, short: "T", full: "Thursday" },
  { day: 5, short: "F", full: "Friday" },
  { day: 6, short: "S", full: "Saturday" },
  { day: 0, short: "S", full: "Sunday" },
];

const QUICK_MINUTE_PRESETS = [10, 15, 20, 30, 45, 60];
const INTERVAL_PRESETS: Array<{ label: string; every: number; unit: RoutineIntervalUnit }> = [
  { label: "Every 2 days", every: 2, unit: "days" },
  { label: "Every 3 days", every: 3, unit: "days" },
  { label: "Every 2 weeks", every: 2, unit: "weeks" },
  { label: "Monthly", every: 1, unit: "months" },
];

function formatCompactMinutes(seconds: number): string {
  const mins = Math.max(0, Math.round(seconds / 60));
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${mins}m`;
}

export function RoutineDialog({
  routine,
  open,
  onOpenChange,
}: {
  routine?: Routine | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const {
    activeQuests,
    quests,
    todayISO,
    addRoutine,
    updateRoutine,
    deleteRoutine,
    lastSelectedQuestId,
  } = useQuest();
  const [title, setTitle] = useState("");
  const [questId, setQuestId] = useState("");
  const [scheduleType, setScheduleType] = useState<RoutineSchedule["type"]>("daily");
  const [customDays, setCustomDays] = useState<WeekdayIndex[]>([1, 3, 5]);
  const [intervalEvery, setIntervalEvery] = useState("2");
  const [intervalUnit, setIntervalUnit] = useState<RoutineIntervalUnit>("days");
  const [intervalStartDate, setIntervalStartDate] = useState(todayISO);
  const [scheduledTime, setScheduledTime] = useState("");
  const [minutesInput, setMinutesInput] = useState(String(DEFAULT_ROUTINE_MINUTES));

  const titleId = useId();
  const questIdField = useId();
  const timeId = useId();
  const minutesId = useId();
  const everyId = useId();
  const unitId = useId();
  const startDateId = useId();

  useEffect(() => {
    if (!open) return;
    setTitle(routine?.title ?? "");
    const defaultQuest = activeQuests.some((q) => q.id === lastSelectedQuestId)
      ? lastSelectedQuestId
      : (activeQuests[0]?.id ?? "");
    setQuestId(routine?.questId ?? defaultQuest);
    setScheduleType(routine?.schedule.type ?? "daily");
    setCustomDays(
      routine?.schedule.type === "days" && routine.schedule.days.length > 0
        ? routine.schedule.days
        : [1, 3, 5],
    );
    if (routine?.schedule.type === "interval") {
      setIntervalEvery(String(routine.schedule.every));
      setIntervalUnit(routine.schedule.unit);
      setIntervalStartDate(routine.schedule.startDate);
    } else {
      setIntervalEvery("2");
      setIntervalUnit("days");
      setIntervalStartDate(todayISO);
    }
    setScheduledTime(routine?.scheduledTime ?? "");
    setMinutesInput(String(routine?.estimatedMinutes ?? DEFAULT_ROUTINE_MINUTES));
  }, [open, routine, todayISO]); // eslint-disable-line react-hooks/exhaustive-deps

  const availableQuests = useMemo(
    () => quests.filter((q) => !q.archived || q.id === routine?.questId),
    [quests, routine?.questId],
  );

  const parsedMinutes = Number(minutesInput);
  const minutesInvalid =
    !Number.isFinite(parsedMinutes) || parsedMinutes < 0 || minutesInput.trim() === "";
  const timeInvalid = scheduledTime.trim() !== "" && !isValidTimeHHMM(scheduledTime);
  const daysInvalid = scheduleType === "days" && customDays.length === 0;
  const parsedEvery = Number(intervalEvery);
  const intervalInvalid =
    scheduleType === "interval" &&
    (!Number.isFinite(parsedEvery) ||
      !Number.isInteger(parsedEvery) ||
      parsedEvery < 1 ||
      parsedEvery > 365 ||
      !isValidDateISO(intervalStartDate));
  const canSubmit =
    Boolean(title.trim()) && !minutesInvalid && !timeInvalid && !daysInvalid && !intervalInvalid;

  const toggleDay = (day: WeekdayIndex) => {
    setCustomDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));
  };

  const buildSchedule = (): RoutineSchedule => {
    if (scheduleType === "weekdays") return { type: "weekdays" };
    if (scheduleType === "days") return { type: "days", days: customDays };
    if (scheduleType === "interval") {
      return {
        type: "interval",
        every: Math.max(1, Math.min(365, Math.floor(parsedEvery || 2))),
        unit: intervalUnit,
        startDate: isValidDateISO(intervalStartDate) ? intervalStartDate : todayISO,
      };
    }
    return { type: "daily" };
  };

  const previewDates = useMemo(() => {
    if (scheduleType !== "interval" || intervalInvalid) return [];
    const sched: RoutineSchedule = {
      type: "interval",
      every: Math.max(1, Math.min(365, Math.floor(parsedEvery))),
      unit: intervalUnit,
      startDate: intervalStartDate,
    };
    return getNextScheduledDates(sched, intervalStartDate, 3);
  }, [scheduleType, intervalInvalid, parsedEvery, intervalUnit, intervalStartDate]);

  const submit = () => {
    if (!canSubmit) return;
    const schedule = buildSchedule();
    const mins = Math.round(parsedMinutes);
    const normalizedTime = scheduledTime.trim();
    if (routine) {
      updateRoutine(routine.id, {
        title: title.trim(),
        questId,
        schedule,
        scheduledTime: normalizedTime,
        estimatedMinutes: mins,
      });
    } else {
      addRoutine(title.trim(), questId, schedule, mins, normalizedTime || undefined);
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-dialog routine-dialog">
        <DialogHeader>
          <DialogTitle>{routine ? "Edit recurring task" : "New recurring task"}</DialogTitle>
        </DialogHeader>
        <form
          className="menu-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <label htmlFor={titleId}>
            Title
            <input
              id={titleId}
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Daily Anki review, Morning run"
            />
          </label>
          <div className="menu-row">
            <label htmlFor={questIdField}>
              North Star
              <select
                id={questIdField}
                value={questId}
                onChange={(e) => setQuestId(e.target.value)}
              >
                {availableQuests.length === 0 && <option value="">No North Star</option>}
                {availableQuests.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.name}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor={timeId}>
              Set time (optional)
              <input
                id={timeId}
                type="time"
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                aria-invalid={timeInvalid}
              />
            </label>
          </div>
          <label htmlFor={minutesId}>
            Rough time (min)
            <input
              id={minutesId}
              type="number"
              min={0}
              max={480}
              step={5}
              value={minutesInput}
              onChange={(e) => setMinutesInput(e.target.value)}
              aria-invalid={minutesInvalid}
            />
          </label>

          <fieldset className="routine-schedule-fieldset">
            <legend>Repeat schedule</legend>
            <div className="routine-schedule-tabs" role="radiogroup" aria-label="Repeat frequency">
              {(
                [
                  ["daily", "Every day"],
                  ["weekdays", "Weekdays"],
                  ["days", "Specific days"],
                  ["interval", "Every N"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  role="radio"
                  aria-checked={scheduleType === val}
                  className={scheduleType === val ? "active" : ""}
                  onClick={() => setScheduleType(val)}
                >
                  {label}
                </button>
              ))}
            </div>
            {scheduleType === "days" && (
              <div className="routine-weekday-row" role="group" aria-label="Days of the week">
                {WEEKDAY_CHOICES.map(({ day, short, full }) => {
                  const active = customDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-label={full}
                      aria-pressed={active}
                      className={`routine-weekday-pill ${active ? "selected" : ""}`}
                      onClick={() => toggleDay(day)}
                    >
                      {short}
                    </button>
                  );
                })}
              </div>
            )}
            {scheduleType === "interval" && (
              <div className="routine-interval-panel">
                <div
                  className="routine-interval-presets"
                  role="group"
                  aria-label="Interval presets"
                >
                  {INTERVAL_PRESETS.map((preset) => {
                    const selected = parsedEvery === preset.every && intervalUnit === preset.unit;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        className={`routine-interval-preset ${selected ? "selected" : ""}`}
                        onClick={() => {
                          setIntervalEvery(String(preset.every));
                          setIntervalUnit(preset.unit);
                        }}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <div className="routine-interval-row">
                  <label htmlFor={everyId}>
                    Every
                    <input
                      id={everyId}
                      type="number"
                      min={1}
                      max={365}
                      step={1}
                      value={intervalEvery}
                      onChange={(e) => setIntervalEvery(e.target.value)}
                      aria-invalid={intervalInvalid}
                    />
                  </label>
                  <label htmlFor={unitId}>
                    Unit
                    <select
                      id={unitId}
                      value={intervalUnit}
                      onChange={(e) => setIntervalUnit(e.target.value as RoutineIntervalUnit)}
                    >
                      <option value="days">days</option>
                      <option value="weeks">weeks</option>
                      <option value="months">months</option>
                    </select>
                  </label>
                  <label htmlFor={startDateId}>
                    Anchor date
                    <input
                      id={startDateId}
                      type="date"
                      value={intervalStartDate}
                      onChange={(e) => setIntervalStartDate(e.target.value)}
                    />
                  </label>
                </div>
                {previewDates.length > 0 && (
                  <p className="routine-preview-line tabular-nums">
                    Sequence: {previewDates.map((d) => formatShortDateLabel(d)).join(" · ")}
                  </p>
                )}
              </div>
            )}
          </fieldset>

          <DialogFooter>
            {routine && (
              <Button
                type="button"
                variant="ghost"
                className="danger-action"
                onClick={() => {
                  deleteRoutine(routine.id);
                  onOpenChange(false);
                }}
              >
                <Trash2 />
                Delete
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {routine ? "Save" : "Add recurring task"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RoutineTimePopover({
  routine,
  todayISO,
  loggedSeconds,
  isDone,
}: {
  routine: Routine;
  todayISO: string;
  loggedSeconds: number;
  isDone: boolean;
}) {
  const { setRoutineDayMinutes } = useQuest();
  const [open, setOpen] = useState(false);
  const currentMins = isDone ? Math.round(loggedSeconds / 60) : routine.estimatedMinutes;
  const [draft, setDraft] = useState(String(currentMins));

  useEffect(() => {
    if (open) setDraft(String(currentMins));
  }, [open, currentMins]);

  const parsed = Number(draft);
  const invalid = !Number.isFinite(parsed) || parsed < 0 || draft.trim() === "";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`routine-time-pill tabular-nums ${isDone ? "is-logged" : ""}`}
          aria-label={`Adjust rough time for ${routine.title}`}
          title={
            isDone
              ? `Logged ${formatCompactMinutes(loggedSeconds)} today — click to adjust`
              : `Default ~${routine.estimatedMinutes}m — click to log custom minutes`
          }
        >
          <Clock aria-hidden="true" />
          <span>
            {isDone
              ? formatCompactMinutes(loggedSeconds)
              : `~${formatCompactMinutes(routine.estimatedMinutes * 60)}`}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        side="bottom"
        sideOffset={6}
        collisionPadding={12}
        className="glass-popover routine-time-popover"
      >
        <div className="routine-preset-grid" role="group" aria-label="Quick minutes">
          {QUICK_MINUTE_PRESETS.map((mins) => (
            <button
              key={mins}
              type="button"
              className="routine-preset-btn tabular-nums"
              onClick={() => {
                setRoutineDayMinutes(routine.id, mins, todayISO);
                setOpen(false);
              }}
            >
              {mins}m
            </button>
          ))}
        </div>
        <form
          className="routine-time-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (invalid) return;
            setRoutineDayMinutes(routine.id, Math.round(parsed), todayISO);
            setOpen(false);
          }}
        >
          <input
            type="number"
            min={0}
            max={480}
            aria-label={`Minutes spent on ${routine.title} today`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-invalid={invalid}
            autoFocus
          />
          <Button type="submit" size="sm" disabled={invalid}>
            Log min
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

export function RoutinesSection({ activeFilterQuest }: { activeFilterQuest: string }) {
  const { activeRoutines, todayISO, weekDays, toggleRoutineDone, updateRoutine } = useQuest();
  const [expanded, setExpanded] = useState(true);
  const [showOffDay, setShowOffDay] = useState(false);
  const [dialog, setDialog] = useState<{ open: boolean; routine?: Routine }>({ open: false });

  const filteredActive = useMemo(
    () =>
      activeRoutines.filter((r) => activeFilterQuest === "all" || r.questId === activeFilterQuest),
    [activeRoutines, activeFilterQuest],
  );

  const todayRoutines = useMemo(
    () =>
      sortRoutinesByTime(
        filteredActive.filter(
          (r) => isRoutineScheduledOnDate(r, todayISO) || Boolean(r.logsByDate[todayISO]?.done),
        ),
      ),
    [filteredActive, todayISO],
  );

  const offDayRoutines = useMemo(
    () =>
      sortRoutinesByTime(
        filteredActive.filter(
          (r) => !isRoutineScheduledOnDate(r, todayISO) && !r.logsByDate[todayISO]?.done,
        ),
      ),
    [filteredActive, todayISO],
  );

  const doneCount = todayRoutines.filter((r) => r.logsByDate[todayISO]?.done).length;
  const tomorrowISO = addDaysISO(todayISO, 1);

  return (
    <section className="routines-section" aria-label="Fixed recurring tasks">
      <div className="routines-heading-row">
        <button
          type="button"
          className="routines-heading-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          <span className="routines-heading-title">
            <Repeat aria-hidden="true" />
            FIXED / ROUTINES
            <span className="routine-uncapped-chip">Not counted in 5-task cap</span>
          </span>
          <span className="routines-heading-meta tabular-nums">
            {todayRoutines.length > 0 ? `${doneCount}/${todayRoutines.length} today` : "None today"}
            <ChevronDown className={`done-chevron ${expanded ? "expanded" : ""}`} />
          </span>
        </button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="routine-add-btn"
          aria-label="Add recurring task"
          onClick={() => setDialog({ open: true })}
        >
          <Plus />
          Add
        </Button>
      </div>

      {expanded && todayRoutines.length > 0 && (
        <div className="routine-list">
          {todayRoutines.map((routine) => {
            const log = routine.logsByDate[todayISO];
            const isDone = Boolean(log?.done);
            const loggedSeconds = log?.seconds ?? 0;
            const progress = routineWeeklyProgress(routine, weekDays);
            const isOffDayCompletion = !isRoutineScheduledOnDate(routine, todayISO) && isDone;

            return (
              <article key={routine.id} className={`routine-card ${isDone ? "is-done" : ""}`}>
                <Button
                  variant="ghost"
                  size="icon"
                  className={`task-check routine-check ${isDone ? "checked" : ""}`}
                  aria-label={`${isDone ? "Uncheck" : "Complete"} recurring task ${routine.title}`}
                  onClick={() => toggleRoutineDone(routine.id, todayISO)}
                >
                  <Check />
                </Button>
                <div className="routine-card-body">
                  <div className="routine-card-top">
                    <Repeat className="routine-kind-icon" aria-hidden="true" />
                    {routine.scheduledTime && (
                      <span
                        className="routine-set-time tabular-nums"
                        aria-label={`Scheduled at ${routine.scheduledTime}`}
                      >
                        {routine.scheduledTime}
                      </span>
                    )}
                    <h4>{routine.title}</h4>
                  </div>
                  <div className="routine-card-meta">
                    <QuestBadge
                      questId={routine.questId}
                      onChange={(nextQuestId) =>
                        updateRoutine(routine.id, { questId: nextQuestId })
                      }
                    />
                    <span className="routine-schedule-chip">
                      {formatRoutineSchedule(routine.schedule)}
                    </span>
                    {isOffDayCompletion && (
                      <span
                        className="routine-early-chip"
                        title="Completed early on an off-day without changing your recurring anchor sequence"
                      >
                        Early · off-day
                      </span>
                    )}
                    <span className="routine-week-chip tabular-nums" title="Completions this week">
                      {progress.done}/{progress.scheduled} wk
                    </span>
                  </div>
                </div>
                <div className="routine-card-actions">
                  <RoutineTimePopover
                    routine={routine}
                    todayISO={todayISO}
                    loggedSeconds={loggedSeconds}
                    isDone={isDone}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="routine-edit-btn"
                    aria-label={`Edit recurring task ${routine.title}`}
                    onClick={() => setDialog({ open: true, routine })}
                  >
                    <Pencil />
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {expanded && offDayRoutines.length > 0 && (
        <div className="routine-offday-section">
          <button
            type="button"
            className="routine-offday-toggle"
            aria-expanded={showOffDay}
            onClick={() => setShowOffDay((v) => !v)}
          >
            <span>
              Off-day routines · {offDayRoutines.length} (do early without shifting schedule)
            </span>
            <ChevronDown className={`done-chevron ${showOffDay ? "expanded" : ""}`} />
          </button>
          {showOffDay && (
            <div className="routine-list routine-offday-list">
              {offDayRoutines.map((routine) => {
                const nextDate = getNextScheduledDates(routine.schedule, tomorrowISO, 1)[0];
                return (
                  <article key={routine.id} className="routine-card is-offday">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="task-check routine-check"
                      aria-label={`Complete recurring task ${routine.title} early today`}
                      title="Do early today (keeps recurring anchor sequence unchanged)"
                      onClick={() => toggleRoutineDone(routine.id, todayISO)}
                    >
                      <Check />
                    </Button>
                    <div className="routine-card-body">
                      <div className="routine-card-top">
                        <Repeat className="routine-kind-icon" aria-hidden="true" />
                        {routine.scheduledTime && (
                          <span className="routine-set-time tabular-nums">
                            {routine.scheduledTime}
                          </span>
                        )}
                        <h4>{routine.title}</h4>
                      </div>
                      <div className="routine-card-meta">
                        <QuestBadge
                          questId={routine.questId}
                          onChange={(nextQuestId) =>
                            updateRoutine(routine.id, { questId: nextQuestId })
                          }
                        />
                        <span className="routine-schedule-chip">
                          {formatRoutineSchedule(routine.schedule)}
                        </span>
                        {nextDate && (
                          <span className="routine-week-chip tabular-nums">
                            Next: {formatShortDateLabel(nextDate)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="routine-card-actions">
                      <RoutineTimePopover
                        routine={routine}
                        todayISO={todayISO}
                        loggedSeconds={0}
                        isDone={false}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="routine-edit-btn"
                        aria-label={`Edit recurring task ${routine.title}`}
                        onClick={() => setDialog({ open: true, routine })}
                      >
                        <Pencil />
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      <RoutineDialog
        open={dialog.open}
        routine={dialog.routine}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
      />
    </section>
  );
}
