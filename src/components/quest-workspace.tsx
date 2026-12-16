import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  CornerDownLeft,
  Download,
  FolderOpen,
  Ellipsis,
  Filter,
  GripVertical,
  Lock,
  Moon,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useLiveElapsed, useQuest } from "@/components/quest-state";
import { QuickRankDialog } from "@/components/QuickRankDialog";
import { RoutineDialog, RoutinesSection } from "@/components/RoutinesSection";
import { ChecklistPill, TaskChecklist } from "@/components/TaskChecklist";
import { getFocusDesktop, type DesktopSettings } from "@/lib/desktop-bridge";
import { secondsByQuest, weekDaysFrom } from "@/lib/analytics";
import {
  addDaysISO,
  checklistProgress,
  computeQuestEffortMetrics,
  DEFAULT_DAY_START_HOUR,
  formatCompletedHours,
  formatCompletedSteps,
  formatEffortTooltip,
  formatLongDate,
  formatPlanDayParts,
  formatRoutineSchedule,
  formatShortDateLabel,
  formatTime,
  formatWeekHeading,
  getDaySelectOptions,
  getWeekDaysISO,
  getTaskTimeByDate,
  getWeekStartISO,
  isRoutineScheduledOnDate,
  MAX_NORTH_STARS,
  MAX_OPEN_TASKS_PER_DAY,
  parseDuration,
  parseInlineQuestTag,
  questColors,
  sortRoutinesByTime,
  upNext,
  type Quest,
  type QuestColor,
  type Routine,
  type Task,
} from "@/lib/quest-model";

const questStyle = (q?: Quest) =>
  ({ "--quest-color": `var(--${q?.color ?? "glacier"})` }) as React.CSSProperties;

type DropIndicator = { id: string; position: "before" | "after" } | null;

type CardDragProps = {
  draggable: boolean;
  isDragging: boolean;
  dropPosition: "before" | "after" | null;
  onDragStart: (e: DragEvent<HTMLElement>) => void;
  onDragOver: (e: DragEvent<HTMLElement>) => void;
  onDragLeave: (e: DragEvent<HTMLElement>) => void;
  onDrop: (e: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
};

function QuestPicker({
  value,
  onChange,
  trigger,
  ariaLabel = "Select North Star",
  align = "start",
  side = "bottom",
  onOpenChange,
}: {
  value: string;
  onChange: (questId: string) => void;
  trigger: ReactNode;
  ariaLabel?: string;
  align?: "start" | "center" | "end";
  side?: "top" | "bottom";
  onOpenChange?: (open: boolean) => void;
}) {
  const { activeQuests } = useQuest();
  const [open, setOpen] = useState(false);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align={align}
        side={side}
        sideOffset={6}
        collisionPadding={12}
        className="glass-popover quest-picker-popover"
        onClick={(e) => e.stopPropagation()}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          const selectedIdx = activeQuests.findIndex((q) => q.id === value);
          const targetIdx = selectedIdx >= 0 ? selectedIdx : 0;
          optionRefs.current[targetIdx]?.focus();
        }}
      >
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="quest-picker-list"
          onKeyDown={(e) => {
            if (activeQuests.length === 0) return;
            const currentIdx = optionRefs.current.findIndex((el) => el === document.activeElement);
            let nextIdx = -1;
            if (e.key === "ArrowDown") {
              nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % activeQuests.length;
            } else if (e.key === "ArrowUp") {
              nextIdx =
                currentIdx < 0
                  ? activeQuests.length - 1
                  : (currentIdx - 1 + activeQuests.length) % activeQuests.length;
            } else if (e.key === "Home") {
              nextIdx = 0;
            } else if (e.key === "End") {
              nextIdx = activeQuests.length - 1;
            }
            if (nextIdx >= 0) {
              e.preventDefault();
              optionRefs.current[nextIdx]?.focus();
            }
          }}
        >
          {activeQuests.length === 0 ? (
            <p className="quest-picker-empty">No active North Stars</p>
          ) : (
            activeQuests.map((q, idx) => {
              const selected = q.id === value;
              return (
                <button
                  key={q.id}
                  ref={(el) => {
                    optionRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`quest-picker-option ${selected ? "selected" : ""}`}
                  style={questStyle(q)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange(q.id);
                    handleOpenChange(false);
                  }}
                >
                  <span className="quest-dot" />
                  <span className="quest-picker-name">{q.name}</span>
                  {selected && <Check className="quest-picker-check" />}
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function QuestBadge({
  questId,
  onChange,
}: {
  questId: string;
  onChange?: (questId: string) => void;
}) {
  const { questOf } = useQuest();
  const q = questOf(questId);
  if (!onChange) {
    return (
      <span className="quest-badge" style={questStyle(q)}>
        <span className="quest-dot" />
        {q?.name ?? "No North Star"}
      </span>
    );
  }
  return (
    <QuestPicker
      value={questId}
      onChange={onChange}
      ariaLabel={`Change North Star for task`}
      trigger={
        <button
          type="button"
          className="quest-badge quest-badge-interactive"
          style={questStyle(q)}
          aria-label={`Change North Star: ${q?.name ?? "No North Star"}`}
          title="Click to change North Star"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="quest-dot" />
          <span>{q?.name ?? "No North Star"}</span>
        </button>
      }
    />
  );
}

/** Day-start hours offered in the palette (cycles on each press). */
const DAY_START_CHOICES = [0, 3, 4, 5, 6];
const formatDayStart = (hour: number) => (hour === 0 ? "midnight" : `${hour}:00`);

function CommandPalette({ onClose }: { onClose: () => void }) {
  const {
    data,
    tasks,
    startTimer,
    addTask,
    activeQuests,
    todayISO,
    canScheduleOnDate,
    clearAllData,
    importBackup,
    setRankDialogOpen,
    settings,
    setSettings,
  } = useQuest();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [desktopSettings, setDesktopSettings] = useState<DesktopSettings | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const desktop = getFocusDesktop();
    if (!desktop?.getDesktopSettings) return;
    let active = true;
    void desktop.getDesktopSettings().then((s) => {
      if (active) setDesktopSettings(s);
    });
    return () => {
      active = false;
    };
  }, []);

  const exportBackup = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `focus-backup-${todayISO}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const views = (
      [
        ["/", "Today"],
        ["/plan", "Plan"],
        ["/quests", "North Stars"],
        ["/review", "Review"],
        ["/focus", "Full focus mode"],
      ] as const
    )
      .filter(([, l]) => !q || l.toLowerCase().includes(q))
      .map(([to, label]) => ({
        key: to,
        group: "Go to",
        label,
        icon: <ArrowUpRight />,
        closeOnRun: true,
        run: () => navigate({ to }),
      }));
    const found = tasks
      .filter((t) => !t.done && (!q || t.title.toLowerCase().includes(q)))
      .slice(0, 6)
      .map((t) => ({
        key: t.id,
        group: "Tasks",
        label: t.title,
        icon: <Play />,
        closeOnRun: true,
        run: () => {
          // Start it and show it in Today's Focus Pod; full focus mode is opt-in.
          startTimer(t.id);
          navigate({ to: "/" });
        },
      }));
    const todayFull = !canScheduleOnDate(todayISO);
    const create = q
      ? [
          {
            key: "create",
            group: "Create",
            label: todayFull
              ? `Today full (${MAX_OPEN_TASKS_PER_DAY}/${MAX_OPEN_TASKS_PER_DAY}) — add “${query.trim()}” to Backlog`
              : `Create task “${query.trim()}” for today`,
            icon: <Plus />,
            closeOnRun: true,
            run: () =>
              addTask(query, todayFull ? null : todayISO, "top", activeQuests[0]?.id ?? ""),
          },
        ]
      : [];
    const todayPendingCount = tasks.filter((t) => !t.done && t.scheduledDate === todayISO).length;
    const focusActions = [
      ...(!q || "close out daily review evening prime tomorrow".includes(q)
        ? [
            {
              key: "daily-closeout",
              group: "Focus actions",
              label: "Close out today & prime tomorrow",
              icon: <Moon />,
              closeOnRun: true,
              run: () => navigate({ to: "/review" }),
            },
          ]
        : []),
      ...(todayPendingCount >= 2 &&
      (!q ||
        "prioritize today rank decide next order".includes(q) ||
        "prioritize today’s tasks".includes(q))
        ? [
            {
              key: "rank-today",
              group: "Focus actions",
              label: "Prioritize today’s tasks (A vs B)",
              icon: <ArrowUpDown />,
              closeOnRun: true,
              run: () => {
                navigate({ to: "/" });
                setRankDialogOpen(true);
              },
            },
          ]
        : []),
    ];
    const desktop = getFocusDesktop();
    const prefActions = [
      {
        key: "toggle-sound",
        group: "Preferences",
        label: `Completion sounds: ${settings.sound ? "On" : "Off"}`,
        icon: settings.sound ? <Volume2 /> : <VolumeX />,
        closeOnRun: false,
        run: () => setSettings({ sound: !settings.sound }),
      },
      {
        key: "day-start-hour",
        group: "Preferences",
        label: `New day starts at: ${formatDayStart(settings.dayStartHour)}${
          settings.dayStartHour > 0 ? " (later work counts toward the day before)" : ""
        }`,
        icon: <Clock />,
        closeOnRun: false,
        run: () => {
          const idx = DAY_START_CHOICES.indexOf(settings.dayStartHour);
          const nextHour = DAY_START_CHOICES[(idx + 1) % DAY_START_CHOICES.length] ?? 0;
          setSettings({ dayStartHour: nextHour });
        },
      },
      ...(desktop?.isElectron && desktop.openQuickCapture
        ? [
            {
              key: "quick-capture",
              group: "Preferences",
              label: `Quick capture idea (${desktopSettings?.hotkey ?? "Ctrl+Shift+Space"})`,
              icon: <Zap />,
              closeOnRun: true,
              run: () => desktop.openQuickCapture?.(),
            },
          ]
        : []),
      ...(desktop?.isElectron && desktop.setDesktopSettings && desktopSettings
        ? [
            {
              key: "toggle-login-launch",
              group: "Preferences",
              label: `Start in background at login: ${desktopSettings.launchAtLogin ? "On" : "Off"}`,
              icon: <Compass />,
              closeOnRun: false,
              run: () => {
                const nextVal = !desktopSettings.launchAtLogin;
                void desktop.setDesktopSettings?.({ launchAtLogin: nextVal }).then((updated) => {
                  setDesktopSettings(updated);
                });
              },
            },
          ]
        : []),
    ].filter((a) => !q || a.label.toLowerCase().includes(q) || a.group.toLowerCase().includes(q));
    const dataActions = [
      {
        key: "export-backup",
        group: "Data & Backup",
        label: "Export JSON Backup",
        icon: <Download />,
        closeOnRun: true,
        run: () => exportBackup(),
      },
      {
        key: "import-backup",
        group: "Data & Backup",
        label: "Import JSON Backup",
        icon: <Upload />,
        closeOnRun: false,
        run: () => fileInputRef.current?.click(),
      },
      ...(getFocusDesktop()?.openDataFolder
        ? [
            {
              key: "open-data-folder",
              group: "Data & Backup",
              label: "Open data folder",
              icon: <FolderOpen />,
              closeOnRun: true,
              run: () => getFocusDesktop()?.openDataFolder?.(),
            },
          ]
        : []),
      {
        key: "erase-all-data",
        group: "Data & Backup",
        label: "Erase all data / Start fresh",
        icon: <Trash2 />,
        closeOnRun: true,
        run: () => {
          const ok = window.confirm(
            `Erase everything in Focus?\n\nThis deletes all ${tasks.length} tasks, your North Stars, routines and daily reviews. ` +
              "On desktop, a safety copy of the current data is kept in the backups of the data folder (Ctrl+K → Open data folder).",
          );
          if (ok) clearAllData();
        },
      },
    ].filter((a) => !q || a.label.toLowerCase().includes(q) || a.group.toLowerCase().includes(q));
    return [...views, ...focusActions, ...found, ...create, ...prefActions, ...dataActions];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    query,
    tasks,
    navigate,
    startTimer,
    addTask,
    activeQuests,
    todayISO,
    data,
    clearAllData,
    setRankDialogOpen,
    settings,
    setSettings,
    desktopSettings,
  ]);

  useEffect(() => setIndex(0), [query]);

  const run = (i: number) => {
    const item = items[i];
    if (item) {
      item.run();
      if (item.closeOnRun) onClose();
    }
  };

  return (
    <div className="search-overlay" onClick={onClose}>
      <section
        className="search-dialog"
        role="dialog"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          aria-label="Import JSON Backup file"
          style={{ display: "none" }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            // Reset so choosing the same file again still fires onChange.
            e.target.value = "";
            const ok = window.confirm(
              `Replace all current Focus data with “${file.name}”?\n\n` +
                "On desktop, a safety copy of the current data is kept in the backups of the data folder (Ctrl+K → Open data folder).",
            );
            if (!ok) return;
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result === "string" && importBackup(reader.result)) {
                onClose();
              } else {
                window.alert("That file is not a valid Focus backup. Nothing was changed.");
              }
            };
            reader.readAsText(file);
          }}
        />
        <div className="search-dialog-input">
          <Search />
          <input
            autoFocus
            placeholder="Search tasks, jump to a view, or create a task..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex((i) => Math.min(items.length - 1, i + 1));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => Math.max(0, i - 1));
              }
              if (e.key === "Enter") {
                e.preventDefault();
                run(index);
              }
            }}
          />
          <Button variant="ghost" size="icon" aria-label="Close search" onClick={onClose}>
            <X />
          </Button>
        </div>
        <div className="search-results">
          {items.map((item, i) => (
            <div key={item.key}>
              {(i === 0 || items[i - 1]?.group !== item.group) && (
                <p className="palette-group">{item.group}</p>
              )}
              <Button
                variant="ghost"
                className={`search-result ${i === index ? "highlighted" : ""}`}
                onMouseEnter={() => setIndex(i)}
                onClick={() => run(i)}
              >
                <span>{item.label}</span>
                {i === index ? <CornerDownLeft /> : item.icon}
              </Button>
            </div>
          ))}
          {items.length === 0 && <p>No results.</p>}
        </div>
      </section>
    </div>
  );
}

/** Shown only when disk persistence is not working, so a failed read or write is never silent. */
function DiskStatusBanner() {
  const { diskStatus, diskError, diskWriteFailed, retryDisk } = useQuest();
  const readFailed = diskStatus === "error";
  const writeFailed = diskStatus === "ready" && diskWriteFailed;
  if (!readFailed && !writeFailed) return null;
  return (
    <div className="disk-status-banner" role="alert">
      <span>
        {readFailed ? (
          <>
            <strong>Focus couldn’t load your data file.</strong> {diskError} Changes stay in this
            window and are not written to disk, so the file can’t be overwritten.
          </>
        ) : (
          <>
            <strong>Your last change wasn’t saved to disk.</strong> It’s kept here and will be saved
            with your next change.
          </>
        )}
      </span>
      <Button type="button" size="sm" variant="outline" onClick={retryDisk}>
        Retry
      </Button>
    </div>
  );
}

const subscribeNever = () => () => {};

export function WorkspaceHeader() {
  const [open, setOpen] = useState(false);
  const { running } = useQuest();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // The app serves the pre-rendered start page for every address, and React keeps
  // pre-rendered attributes it disagrees with when it takes over. Re-mounting the header
  // once after that makes the highlighted tab match the actual page.
  const hydrated = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  const isFocusView = pathname === "/focus";
  // The palette opens with Ctrl+K, or Cmd+K on a Mac (known only once running in the browser).
  const shortcutLabel =
    hydrated && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)
      ? "⌘ K"
      : "Ctrl K";

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const navClasses = isFocusView
    ? running
      ? "workspace-nav zen-nav-running opacity-0 pointer-events-none -translate-y-2 transition-all duration-300 group-hover:opacity-100 group-hover:pointer-events-auto group-hover:translate-y-0"
      : "workspace-nav zen-nav-paused opacity-60 hover:opacity-100 group-hover:opacity-100 transition-all duration-300"
    : "workspace-nav";

  const headerNode = (
    <header key={hydrated ? "client" : "prerendered"} className={navClasses}>
      <Link to="/" className="wordmark">
        <span className="quest-logo" />
        Focus
      </Link>
      <nav className="view-tabs" aria-label="Main navigation">
        {(
          [
            { to: "/", label: "Today" },
            { to: "/plan", label: "Plan" },
            { to: "/quests", label: "North Stars" },
            { to: "/review", label: "Review" },
          ] as const
        ).map((item) => (
          <Button
            key={item.to}
            variant="ghost"
            asChild
            className={
              // Full focus mode is part of Today, so Today stays highlighted there.
              pathname === item.to || (item.to === "/" && isFocusView)
                ? "view-tab selected"
                : "view-tab"
            }
          >
            <Link to={item.to}>{item.label}</Link>
          </Button>
        ))}
      </nav>
      <Button variant="ghost" className="search-trigger" onClick={() => setOpen(true)}>
        <Search />
        <span>Search or jump...</span>
        <kbd>{shortcutLabel}</kbd>
      </Button>
    </header>
  );

  return (
    <>
      {isFocusView ? (
        <div className="focus-nav-zone fixed top-0 left-0 right-0 h-20 z-50 group">
          {headerNode}
        </div>
      ) : (
        headerNode
      )}
      <DiskStatusBanner />
      {open && <CommandPalette onClose={() => setOpen(false)} />}
    </>
  );
}

export function WorkTracker() {
  const {
    todayHours,
    weekHours,
    weeklyFloorGoal,
    setWeeklyFloorGoal,
    dailyFloorGoal,
    setDailyFloorGoal,
    todayScorecard,
  } = useQuest();
  const [open, setOpen] = useState(false);
  const [dailyOpen, setDailyOpen] = useState(false);
  const [goalInput, setGoalInput] = useState(String(weeklyFloorGoal));
  const [dailyInput, setDailyInput] = useState(String(dailyFloorGoal));
  const goalFieldId = useId();
  const dailyFieldId = useId();

  useEffect(() => {
    if (open) setGoalInput(String(weeklyFloorGoal));
  }, [open, weeklyFloorGoal]);

  useEffect(() => {
    if (dailyOpen) setDailyInput(String(dailyFloorGoal));
  }, [dailyOpen, dailyFloorGoal]);

  const parsedGoal = Number(goalInput);
  const goalInvalid = !Number.isFinite(parsedGoal) || parsedGoal <= 0;
  const parsedDaily = Number(dailyInput);
  const dailyInvalid = !Number.isFinite(parsedDaily) || parsedDaily <= 0 || parsedDaily > 24;
  const pct = weeklyFloorGoal > 0 ? Math.min(100, (weekHours / weeklyFloorGoal) * 100) : 0;

  const ringRadius = 17;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const dayPct = Math.min(100, Math.max(0, todayScorecard.score));

  return (
    <div className="work-tracker">
      <div className="day-ring-wrap" title={`Today's score: ${dayPct}/100`}>
        <svg className="day-ring-svg" viewBox="0 0 42 42" aria-hidden="true">
          <circle className="day-ring-bg" cx="21" cy="21" r={ringRadius} />
          <circle
            className={`day-ring-fill ${dayPct >= 80 ? "is-strong" : ""}`}
            cx="21"
            cy="21"
            r={ringRadius}
            strokeDasharray={ringCircumference}
            strokeDashoffset={ringCircumference * (1 - dayPct / 100)}
          />
        </svg>
        <span className="day-ring-value tabular-nums">{dayPct}</span>
      </div>
      <div className="today-hours">
        <strong>
          {todayHours.toFixed(1)}
          <span>h</span>
        </strong>
        <span>
          today{" "}
          <Popover open={dailyOpen} onOpenChange={setDailyOpen}>
            <PopoverTrigger asChild>
              <button type="button" className="floor-target-btn" aria-label="Edit daily floor goal">
                / {dailyFloorGoal}h
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              side="bottom"
              collisionPadding={12}
              className="glass-popover floor-popover"
            >
              <form
                className="menu-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (dailyInvalid) return;
                  setDailyFloorGoal(parsedDaily);
                  setDailyOpen(false);
                }}
              >
                <label htmlFor={dailyFieldId}>
                  Daily focus floor (hours)
                  <input
                    id={dailyFieldId}
                    type="number"
                    min={0.5}
                    max={24}
                    step="0.5"
                    value={dailyInput}
                    onChange={(e) => setDailyInput(e.target.value)}
                    aria-invalid={dailyInvalid}
                    autoFocus
                  />
                </label>
                <div className="menu-actions">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setDailyOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={dailyInvalid}>
                    Save
                  </Button>
                </div>
              </form>
            </PopoverContent>
          </Popover>
        </span>
      </div>
      <div className="week-tracker">
        <div className="progress-track">
          <span style={{ width: `${pct}%` }} />
        </div>
        <span>
          <b>{weekHours.toFixed(1)}h</b> this week{" "}
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="floor-target floor-target-btn"
                aria-label="Edit weekly floor goal"
              >
                / {weeklyFloorGoal}h floor
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              side="bottom"
              collisionPadding={12}
              className="glass-popover floor-popover"
            >
              <form
                className="menu-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (goalInvalid) return;
                  setWeeklyFloorGoal(parsedGoal);
                  setOpen(false);
                }}
              >
                <label htmlFor={goalFieldId}>
                  Weekly floor goal (hours)
                  <input
                    id={goalFieldId}
                    type="number"
                    min={1}
                    step="0.5"
                    value={goalInput}
                    onChange={(e) => setGoalInput(e.target.value)}
                    aria-invalid={goalInvalid}
                    autoFocus
                  />
                </label>
                <div className="menu-actions">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={goalInvalid}>
                    Save
                  </Button>
                </div>
              </form>
            </PopoverContent>
          </Popover>
        </span>
      </div>
    </div>
  );
}

function NorthStarDots({
  value,
  onChange,
  matchedByTag = false,
}: {
  value: string;
  onChange: (id: string) => void;
  matchedByTag?: boolean;
}) {
  const { activeQuests } = useQuest();
  if (activeQuests.length === 0) return null;
  return (
    <div
      className={`north-star-dots ${matchedByTag ? "is-tag-matched" : ""}`}
      role="radiogroup"
      aria-label="North Star for new task"
    >
      {activeQuests.slice(0, MAX_NORTH_STARS).map((q, idx) => {
        const selected = q.id === value;
        return (
          <button
            key={q.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`${q.name} (shortcut #${idx + 1})`}
            title={`${q.name} · press #${idx + 1} or Alt+${idx + 1}`}
            className={`north-star-dot-pill ${selected ? "selected" : ""}`}
            style={questStyle(q)}
            onClick={() => onChange(q.id)}
          >
            <span className="quest-dot" />
            {selected && <span className="north-star-dot-name">{q.name}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function TaskInput({
  scheduledDate,
  compact = false,
  questId,
  variant = compact ? "compact" : "default",
}: {
  scheduledDate?: string | null;
  compact?: boolean;
  questId?: string;
  variant?: "default" | "compact" | "quest";
}) {
  const {
    addTask,
    activeQuests,
    todayISO,
    questOf,
    openCountForDate,
    canScheduleOnDate,
    lastSelectedQuestId,
    setLastSelectedQuestId,
  } = useQuest();
  const [title, setTitle] = useState("");
  const [placement, setPlacement] = useState<"top" | "bottom">("bottom");
  const [focused, setFocused] = useState(false);
  const [openPickerCount, setOpenPickerCount] = useState(0);
  const [useBacklogFallback, setUseBacklogFallback] = useState(false);

  const baseTargetDate = scheduledDate === undefined ? todayISO : scheduledDate;
  const openCount = openCountForDate(baseTargetDate);
  const isDayFull = baseTargetDate !== null && !canScheduleOnDate(baseTargetDate);

  useEffect(() => {
    if (!isDayFull && useBacklogFallback) {
      setUseBacklogFallback(false);
    }
  }, [isDayFull, useBacklogFallback]);

  const targetDate = isDayFull && useBacklogFallback ? null : baseTargetDate;
  const inlineTag = useMemo(
    () => (questId ? { quest: null, cleanTitle: title } : parseInlineQuestTag(title, activeQuests)),
    [questId, title, activeQuests],
  );
  const resolvedStoredQuest = activeQuests.some((q) => q.id === lastSelectedQuestId)
    ? lastSelectedQuestId
    : (activeQuests[0]?.id ?? "");
  const quest = questId ?? inlineTag.quest?.id ?? resolvedStoredQuest;
  const selectedQuestObj = questOf(quest);
  const fixedQuestName = questId ? questOf(questId)?.name : undefined;

  const isCompact = variant === "compact";
  const isQuestInline = variant === "quest";
  const isExpanded = isCompact && (focused || openPickerCount > 0 || title.trim().length > 0);

  const handlePickerOpenChange = (open: boolean) => {
    setOpenPickerCount((count) => Math.max(0, count + (open ? 1 : -1)));
  };

  const handleSelectQuest = (nextId: string) => {
    setLastSelectedQuestId(nextId);
  };

  const ariaLabel = isQuestInline
    ? `Add task to ${fixedQuestName ?? "North Star"}`
    : targetDate === null
      ? "Add task to backlog"
      : isCompact
        ? `Add task for ${formatShortDateLabel(targetDate)}`
        : "Add North Star work";

  const placeholder =
    isDayFull && useBacklogFallback
      ? "Add task to Backlog..."
      : isQuestInline
        ? "Add task to this North Star"
        : isCompact
          ? "Add task..."
          : "Add a task... (or #1 #2 #3)";

  const submitForm = () => {
    const cleanTitle = questId ? title.trim() : inlineTag.cleanTitle;
    if (!cleanTitle) return;
    if (targetDate !== null && !canScheduleOnDate(targetDate)) return;
    addTask(cleanTitle, targetDate, placement, quest);
    setTitle("");
    if (useBacklogFallback) setUseBacklogFallback(false);
  };

  if (isDayFull && !useBacklogFallback) {
    if (isCompact) {
      return (
        <div
          className="task-input compact is-capped"
          role="status"
          aria-label={`Day full: ${openCount} of ${MAX_OPEN_TASKS_PER_DAY} open tasks`}
        >
          <Lock className="cap-lock-icon" aria-hidden="true" />
          <span className="cap-locked-text tabular-nums">
            Day full · {openCount}/{MAX_OPEN_TASKS_PER_DAY}
          </span>
        </div>
      );
    }

    return (
      <div
        className={`task-input is-capped ${isQuestInline ? "quest-inline" : ""}`}
        role="status"
        aria-label={`Daily limit reached: ${openCount} of ${MAX_OPEN_TASKS_PER_DAY} open tasks`}
      >
        <Lock className="cap-lock-icon" aria-hidden="true" />
        <span className="cap-locked-text">
          {openCount}/{MAX_OPEN_TASKS_PER_DAY} open tasks — complete or defer one to add more
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="cap-backlog-btn"
          onClick={() => setUseBacklogFallback(true)}
        >
          Add to Backlog
        </Button>
      </div>
    );
  }

  if (isCompact) {
    return (
      <form
        className={`task-input compact ${isExpanded ? "is-expanded" : ""} ${inlineTag.quest ? "has-tag-match" : ""}`}
        onFocusCapture={() => setFocused(true)}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setFocused(false);
          }
        }}
        onSubmit={(e) => {
          e.preventDefault();
          submitForm();
        }}
      >
        <div className="compact-input-row">
          <Plus className="compact-plus" aria-hidden="true" />
          <input
            aria-label={ariaLabel}
            placeholder={placeholder}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && e.nativeEvent.isComposing) {
                e.preventDefault();
                return;
              }
              if (e.altKey && !questId && (e.key === "1" || e.key === "2" || e.key === "3")) {
                const picked = activeQuests[Number(e.key) - 1];
                if (picked) {
                  e.preventDefault();
                  handleSelectQuest(picked.id);
                }
              }
            }}
          />
          {!questId && (
            <TooltipProvider delayDuration={150}>
              <Tooltip>
                <QuestPicker
                  value={quest}
                  onChange={handleSelectQuest}
                  onOpenChange={handlePickerOpenChange}
                  ariaLabel="North Star for new task"
                  align="end"
                  trigger={
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className={`compact-quest-dot-btn ${inlineTag.quest ? "is-tag-matched" : ""}`}
                        style={questStyle(selectedQuestObj)}
                        aria-label={`North Star for new task (${selectedQuestObj?.name ?? "No North Star"})`}
                        title={selectedQuestObj?.name ?? "No North Star"}
                      >
                        <span className="quest-dot" />
                      </button>
                    </TooltipTrigger>
                  }
                />
                <TooltipContent side="top" sideOffset={6} className="glass-tooltip">
                  {selectedQuestObj?.name ?? "No North Star"}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
        </div>
        {isExpanded && !questId && (
          <div className="compact-quest-row">
            <QuestPicker
              value={quest}
              onChange={handleSelectQuest}
              onOpenChange={handlePickerOpenChange}
              ariaLabel="Choose North Star"
              trigger={
                <button
                  type="button"
                  className={`compact-quest-pill ${inlineTag.quest ? "is-tag-matched" : ""}`}
                  style={questStyle(selectedQuestObj)}
                  aria-label={`Selected North Star: ${selectedQuestObj?.name ?? "No North Star"}`}
                >
                  <span className="quest-dot" />
                  <span className="compact-quest-pill-name">
                    {selectedQuestObj?.name ?? "No North Star"}
                  </span>
                  <ChevronDown className="compact-quest-pill-chevron" />
                </button>
              }
            />
            <div className="compact-quest-dots" role="group" aria-label="Quick North Star dots">
              {activeQuests.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  className={`compact-quick-dot ${q.id === quest ? "selected" : ""}`}
                  style={questStyle(q)}
                  aria-label={`Select North Star ${q.name}`}
                  aria-pressed={q.id === quest}
                  title={q.name}
                  onClick={() => handleSelectQuest(q.id)}
                />
              ))}
            </div>
          </div>
        )}
      </form>
    );
  }

  return (
    <form
      className={`task-input ${isQuestInline ? "quest-inline" : ""} ${inlineTag.quest ? "has-tag-match" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        submitForm();
      }}
    >
      <Plus />
      {isDayFull && useBacklogFallback && (
        <span className="cap-backlog-chip">
          Backlog
          <button
            type="button"
            aria-label="Cancel Backlog mode"
            onClick={() => setUseBacklogFallback(false)}
          >
            <X />
          </button>
        </span>
      )}
      <input
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={title}
        autoFocus={isDayFull && useBacklogFallback}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.nativeEvent.isComposing) {
            e.preventDefault();
            return;
          }
          if (e.altKey && !questId && (e.key === "1" || e.key === "2" || e.key === "3")) {
            const picked = activeQuests[Number(e.key) - 1];
            if (picked) {
              e.preventDefault();
              handleSelectQuest(picked.id);
            }
          }
        }}
      />
      {!questId && (
        <NorthStarDots
          value={quest}
          onChange={handleSelectQuest}
          matchedByTag={Boolean(inlineTag.quest)}
        />
      )}
      {variant === "default" && (
        <div className="placement-controls">
          <Button
            variant="ghost"
            size="sm"
            type="button"
            title="Add to top"
            aria-label="Place at top"
            aria-pressed={placement === "top"}
            className={placement === "top" ? "placement active" : "placement"}
            onClick={() => setPlacement("top")}
          >
            <ArrowUp />
            Top
          </Button>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            title="Add to bottom"
            aria-label="Place at bottom"
            aria-pressed={placement === "bottom"}
            className={placement === "bottom" ? "placement active" : "placement"}
            onClick={() => setPlacement("bottom")}
          >
            <ArrowDown />
            Bottom
          </Button>
        </div>
      )}
    </form>
  );
}

function TaskMenu({ task }: { task: Task }) {
  const { quests, todayISO, updateTask, moveTaskToDate, deleteTask, elapsedOf, canScheduleOnDate } =
    useQuest();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [questId, setQuestId] = useState(task.questId);
  const [day, setDay] = useState(task.scheduledDate ?? "backlog");
  const [elapsedInput, setElapsedInput] = useState("");
  const [initialElapsedStr, setInitialElapsedStr] = useState("");
  const titleId = useId();
  const questSelectId = useId();
  const daySelectId = useId();
  const elapsedInputId = useId();

  useEffect(() => {
    if (open) {
      const formattedElapsed = formatTime(elapsedOf(task));
      setTitle(task.title);
      setQuestId(task.questId);
      setDay(task.scheduledDate ?? "backlog");
      setElapsedInput(formattedElapsed);
      setInitialElapsedStr(formattedElapsed);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const parsedElapsed = parseDuration(elapsedInput);
  const elapsedInvalid = parsedElapsed === null;
  const tomorrowISO = addDaysISO(todayISO, 1);
  const dayOptions = useMemo(
    () => getDaySelectOptions(todayISO, task.scheduledDate),
    [todayISO, task.scheduledDate],
  );
  const availableQuests = useMemo(
    () => quests.filter((q) => !q.archived || q.id === task.questId),
    [quests, task.questId],
  );
  const questMissing = !questId || !availableQuests.some((q) => q.id === questId);

  const save = () => {
    if (!title.trim() || elapsedInvalid) return;
    const patch: Partial<Omit<Task, "id">> = {
      title: title.trim(),
      questId,
      scheduledDate: day === "backlog" ? null : day,
    };
    if (elapsedInput.trim() !== initialElapsedStr) {
      patch.elapsedSeconds = parsedElapsed;
    }
    updateTask(task.id, patch);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="task-menu-trigger"
          aria-label={`Options for ${task.title}`}
        >
          <Ellipsis />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" side="bottom" collisionPadding={12} className="glass-popover">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
          className="menu-form"
        >
          <label htmlFor={titleId}>
            Title
            <input
              id={titleId}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
            />
          </label>
          <div className="menu-row">
            <label htmlFor={questSelectId}>
              North Star
              <select
                id={questSelectId}
                value={questId}
                onChange={(e) => setQuestId(e.target.value)}
              >
                {questMissing && <option value={questId}>No North Star</option>}
                {availableQuests.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.name}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor={daySelectId}>
              Day
              <select id={daySelectId} value={day} onChange={(e) => setDay(e.target.value)}>
                <option value="backlog">Backlog</option>
                {dayOptions.map((d) => {
                  const full =
                    !task.done && d !== task.scheduledDate && !canScheduleOnDate(d, task.id);
                  return (
                    <option key={d} value={d} disabled={full}>
                      {formatShortDateLabel(d)}
                      {d === todayISO ? " · Today" : ""}
                      {full ? ` · Full (${MAX_OPEN_TASKS_PER_DAY}/${MAX_OPEN_TASKS_PER_DAY})` : ""}
                    </option>
                  );
                })}
              </select>
            </label>
          </div>
          <label htmlFor={elapsedInputId}>
            Logged time
            <input
              id={elapsedInputId}
              value={elapsedInput}
              onChange={(e) => setElapsedInput(e.target.value)}
              placeholder="mm:ss, h:mm:ss, or minutes"
              aria-invalid={elapsedInvalid}
            />
          </label>
          <div className="menu-quick-moves">
            {(() => {
              const tomorrowFull =
                !task.done &&
                task.scheduledDate !== tomorrowISO &&
                !canScheduleOnDate(tomorrowISO, task.id);
              return (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="menu-quick-btn"
                  disabled={task.scheduledDate === tomorrowISO || tomorrowFull}
                  onClick={() => {
                    moveTaskToDate(task.id, tomorrowISO, false);
                    setOpen(false);
                  }}
                >
                  {tomorrowFull
                    ? `Tomorrow full (${MAX_OPEN_TASKS_PER_DAY}/${MAX_OPEN_TASKS_PER_DAY})`
                    : "→ Tomorrow"}
                </Button>
              );
            })()}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="menu-quick-btn"
              disabled={task.scheduledDate === null}
              onClick={() => {
                moveTaskToDate(task.id, null, false);
                setOpen(false);
              }}
            >
              → Backlog
            </Button>
          </div>
          <div className="menu-actions">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="danger-action"
              onClick={() => {
                deleteTask(task.id);
                setOpen(false);
              }}
            >
              <Trash2 />
              Delete
            </Button>
            <Button type="submit" size="sm" disabled={!title.trim() || elapsedInvalid}>
              Save
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

export function TaskCard({
  task,
  compact = false,
  rank,
  dragProps,
}: {
  task: Task;
  compact?: boolean;
  rank?: number | undefined;
  dragProps?: CardDragProps;
}) {
  const {
    activeId,
    running,
    complete,
    toggleTimer,
    startTimer,
    updateTask,
    elapsedOf,
    canScheduleOnDate,
  } = useQuest();
  const navigate = useNavigate();
  const [checklistOpen, setChecklistOpen] = useState(false);
  const active = task.id === activeId && !task.done;
  const elapsed = elapsedOf(task);
  const showTimePill = elapsed > 0 || (active && running);
  const reopenBlocked = task.done && !canScheduleOnDate(task.scheduledDate, task.id);
  const { total: checklistTotal } = checklistProgress(task);

  const handleCompleteClick = (e: MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    complete(task.id, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  };

  const dropClass =
    dragProps?.dropPosition === "before"
      ? "drop-before"
      : dragProps?.dropPosition === "after"
        ? "drop-after"
        : "";

  return (
    <article
      draggable={dragProps?.draggable ?? false}
      onDragStart={dragProps?.onDragStart}
      onDragOver={dragProps?.onDragOver}
      onDragLeave={dragProps?.onDragLeave}
      onDrop={dragProps?.onDrop}
      onDragEnd={dragProps?.onDragEnd}
      className={`task-card ${active ? "is-active" : ""} ${task.done ? "is-done" : ""} ${compact ? "compact-card" : ""} ${dragProps?.draggable ? "is-draggable" : ""} ${dragProps?.isDragging ? "is-dragging" : ""} ${dropClass}`}
    >
      <div className="task-title-row">
        {rank !== undefined && !task.done && (
          <span
            className={`task-rank ${rank === 1 ? "is-top" : ""}`}
            aria-label={`Priority rank ${rank}`}
          >
            #{rank}
          </span>
        )}
        <h3>{task.title}</h3>
        {active && !compact && (
          <span className="active-caption">
            <span />
            {running ? "In focus" : "Paused"}
          </span>
        )}
        <TaskMenu task={task} />
      </div>
      <div className="task-details">
        <Button
          variant="ghost"
          size="icon"
          className={`task-check ${task.done ? "checked" : ""}`}
          disabled={reopenBlocked}
          title={
            reopenBlocked
              ? `Day is full (${MAX_OPEN_TASKS_PER_DAY}/${MAX_OPEN_TASKS_PER_DAY}) — complete or defer a task to reopen`
              : undefined
          }
          aria-label={`${task.done ? "Reopen" : "Complete"} ${task.title}`}
          onClick={handleCompleteClick}
        >
          <Check />
        </Button>
        <QuestBadge
          questId={task.questId}
          onChange={(nextQuestId) => updateTask(task.id, { questId: nextQuestId })}
        />
        {(!compact || checklistTotal > 0) && (
          <ChecklistPill
            task={task}
            expanded={checklistOpen}
            onToggle={() => setChecklistOpen((v) => !v)}
          />
        )}
        <div className="inline-timer">
          {showTimePill &&
            (active && running ? (
              <LiveElapsedText task={task} />
            ) : (
              <span>{formatTime(elapsed)}</span>
            ))}
          {!task.done && (
            <Button
              variant="ghost"
              size="icon"
              className="inline-play"
              aria-label={`${active && running ? "Pause" : "Start"} ${task.title}`}
              onClick={() => {
                if (active && running) {
                  toggleTimer(task.id);
                } else {
                  startTimer(task.id);
                }
              }}
            >
              {active && running ? <Pause /> : <Play />}
            </Button>
          )}
        </div>
        {!compact && !task.done && <GripVertical className="task-grip" />}
      </div>
      {checklistOpen && <TaskChecklist task={task} mode="card" />}
    </article>
  );
}

/** A running task's time, the only part of a task card that redraws on each clock tick. */
function LiveElapsedText({ task }: { task: Task }) {
  return <span>{formatTime(useLiveElapsed(task))}</span>;
}

const SPRINT_PRESETS: Array<{ label: string; minutes: number | null }> = [
  { label: "Open", minutes: null },
  { label: "25m", minutes: 25 },
  { label: "45m", minutes: 45 },
  { label: "60m", minutes: 60 },
];

const TEXT_ENTRY =
  'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select, [contenteditable="true"], [contenteditable=""]';
const CONTROL =
  "button, a[href], summary, input, [role=button], [role=checkbox], [role=radio], [role=switch], [role=tab], [role=option], [role=menuitem], [role=slider]";

/**
 * Space starts or pauses the Focus Pod's task, wherever the pod is shown (Today and full
 * focus mode). It leaves Space alone while typing, while a dialog is open, and on a control
 * reached with the keyboard (where Space activates it). A control that only has focus from
 * a mouse click doesn't take Space: it loses focus and the timer toggles instead.
 */
function useSpaceToToggleTimer(onToggle: (() => void) | null) {
  const toggleRef = useRef(onToggle);
  toggleRef.current = onToggle;
  const enabled = onToggle !== null;
  useEffect(() => {
    if (!enabled) return;
    // Whether focus last moved by pointer (click/tap) or by keyboard navigation.
    let pointerFocus = false;
    const onPointerDown = () => {
      pointerFocus = true;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== " ") {
        if (e.key === "Tab" || e.key.startsWith("Arrow")) pointerFocus = false;
        return;
      }
      if (e.repeat || e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(TEXT_ENTRY)) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const control = target?.closest(CONTROL);
      if (control && !pointerFocus) return;
      e.preventDefault();
      if (control instanceof HTMLElement) control.blur();
      toggleRef.current?.();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [enabled]);
}

export function FocusPod({ full = false }: { full?: boolean }) {
  const {
    tasks,
    activeId,
    running,
    toggleTimer,
    startTimer,
    complete,
    questOf,
    sprint,
    setSprint,
    registerFocusPod,
  } = useQuest();
  useEffect(() => registerFocusPod(), [registerFocusPod]);
  const navigate = useNavigate();
  const active = tasks.find((t) => t.id === activeId && !t.done);
  // The pod is one of the few places that redraws on every clock tick.
  const liveElapsed = useLiveElapsed(active);
  // The sprint lives in the app state, so leaving the page doesn't reset it; it still
  // resets when a different task enters the pod.
  const sprintMinutes = sprint?.minutes ?? null;
  const sprintBaseSeconds = sprint?.baseSeconds ?? 0;

  const elapsed = liveElapsed;
  const sprintTargetSeconds = sprintMinutes ? sprintMinutes * 60 : 0;
  const sprintProgressSeconds = sprintMinutes ? Math.max(0, elapsed - sprintBaseSeconds) : 0;
  const sprintPct =
    sprintTargetSeconds > 0
      ? Math.min(100, (sprintProgressSeconds / sprintTargetSeconds) * 100)
      : 0;
  const sprintDone = sprintTargetSeconds > 0 && sprintProgressSeconds >= sprintTargetSeconds;

  const activeChecklist = active ? checklistProgress(active) : { done: 0, total: 0 };
  const checklistAllDone =
    activeChecklist.total > 0 && activeChecklist.done === activeChecklist.total;
  const activeQuest = active ? questOf(active.questId) : undefined;

  const togglePlay = active
    ? () => {
        if (running) {
          toggleTimer(active.id);
        } else {
          startTimer(active.id);
        }
      }
    : null;
  useSpaceToToggleTimer(togglePlay);

  return (
    <section className={`focus-pod ${full ? "full-pod" : ""}`} style={questStyle(activeQuest)}>
      <div className="pod-topline">
        <span>
          <span className={`status-dot ${running ? "running" : ""}`} />
          {running ? "RUNNING" : "PAUSED"}
        </span>
        {active && (
          <div className="sprint-presets" role="group" aria-label="Sprint target">
            {SPRINT_PRESETS.map((p) => {
              const selected = sprintMinutes === p.minutes;
              return (
                <button
                  key={p.label}
                  type="button"
                  aria-pressed={selected}
                  className={`sprint-pill ${selected ? "selected" : ""}`}
                  onClick={() => {
                    if (!active || p.minutes === null) setSprint(null);
                    else setSprint({ taskId: active.id, minutes: p.minutes, baseSeconds: elapsed });
                  }}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        )}
        <Sparkles />
      </div>
      <div className="pod-content">
        {active ? (
          <>
            <QuestBadge questId={active.questId} />
            <div className="stopwatch">{formatTime(elapsed)}</div>
            {sprintMinutes !== null && (
              <div className={`sprint-bar-wrap ${sprintDone ? "is-done" : ""}`}>
                <div className="sprint-bar-track" aria-hidden="true">
                  <span style={{ width: `${sprintPct}%` }} />
                </div>
                <span className="sprint-bar-label tabular-nums">
                  {sprintDone
                    ? `${sprintMinutes}m sprint reached`
                    : `${formatTime(Math.max(0, sprintTargetSeconds - sprintProgressSeconds))} left in ${sprintMinutes}m sprint`}
                </span>
              </div>
            )}
            <h2>{active.title}</h2>
            {(full || activeChecklist.total > 0) && <TaskChecklist task={active} mode="focus" />}
            <div className="pod-controls">
              <Button
                className="pod-play"
                aria-label={running ? "Pause focus timer" : "Start focus timer"}
                aria-keyshortcuts="Space"
                title={running ? "Pause (Space)" : "Start (Space)"}
                onClick={() => togglePlay?.()}
              >
                {running ? <Pause /> : <Play />}
              </Button>
              <Button
                variant="outline"
                className={`pod-complete-btn ${checklistAllDone ? "is-ready" : ""}`}
                aria-label={`Complete ${active.title}`}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  complete(active.id, {
                    x: rect.left + rect.width / 2,
                    y: rect.top + rect.height / 2,
                  });
                }}
              >
                <Check />
                Complete Task
              </Button>
            </div>
          </>
        ) : (
          <>
            <Sparkles className="empty-focus" />
            <h2>No task selected</h2>
            <p className="pod-subtitle">Press play on any task to start.</p>
          </>
        )}
      </div>
      {!full && (
        <Button variant="ghost" asChild className="full-focus-link">
          <Link to="/focus">
            Enter full focus mode <ArrowUpRight />
          </Link>
        </Button>
      )}
    </section>
  );
}

function useDragEdgeAutoScroll(isDragging: boolean) {
  const pointerYRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isDragging) {
      pointerYRef.current = null;
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      return;
    }

    const edgeThreshold = 88;

    const handleDragOver = (e: globalThis.DragEvent) => {
      pointerYRef.current = e.clientY;
    };

    const stopTracking = () => {
      pointerYRef.current = null;
    };

    const step = () => {
      const y = pointerYRef.current;
      if (y !== null) {
        const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
        if (y >= 0 && y < edgeThreshold) {
          const intensity = (edgeThreshold - y) / edgeThreshold;
          window.scrollBy(0, -Math.ceil(4 + intensity * 14));
        } else if (viewportHeight > 0 && y > viewportHeight - edgeThreshold) {
          const intensity = (y - (viewportHeight - edgeThreshold)) / edgeThreshold;
          window.scrollBy(0, Math.ceil(4 + intensity * 14));
        }
      }
      rafIdRef.current = window.requestAnimationFrame(step);
    };

    window.addEventListener("dragover", handleDragOver, { passive: true });
    window.addEventListener("drop", stopTracking);
    window.addEventListener("dragend", stopTracking);
    rafIdRef.current = window.requestAnimationFrame(step);

    return () => {
      window.removeEventListener("dragover", handleDragOver);
      window.removeEventListener("drop", stopTracking);
      window.removeEventListener("dragend", stopTracking);
      pointerYRef.current = null;
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [isDragging]);
}

function useTaskDragAndDrop({ promoteTopIfPaused }: { promoteTopIfPaused: boolean }) {
  const { moveTaskToTarget } = useQuest();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropIndicator, setDropIndicator] = useState<DropIndicator>(null);

  const clearDrag = () => {
    setDraggingId(null);
    setDropIndicator(null);
  };

  useDragEdgeAutoScroll(draggingId !== null);

  useEffect(() => {
    if (draggingId === null) return;
    window.addEventListener("dragend", clearDrag);
    return () => window.removeEventListener("dragend", clearDrag);
  }, [draggingId]);

  const makeCardDragProps = (task: Task, allowDrag = true): CardDragProps => ({
    draggable: allowDrag,
    isDragging: draggingId === task.id,
    dropPosition: dropIndicator?.id === task.id ? dropIndicator.position : null,
    onDragStart: (e) => {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", task.id);
      setDraggingId(task.id);
    },
    onDragOver: (e) => {
      if (draggingId === task.id) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const rect = e.currentTarget.getBoundingClientRect();
      const position = e.clientY < rect.top + rect.height / 2 ? "before" : "after";
      setDropIndicator((prev) =>
        prev?.id === task.id && prev.position === position ? prev : { id: task.id, position },
      );
    },
    onDragLeave: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        setDropIndicator((prev) => (prev?.id === task.id ? null : prev));
      }
    },
    onDrop: (e) => {
      e.preventDefault();
      e.stopPropagation();
      const draggedId = e.dataTransfer.getData("text/plain") || draggingId;
      const rect = e.currentTarget.getBoundingClientRect();
      const position = e.clientY < rect.top + rect.height / 2 ? "before" : "after";
      if (draggedId && draggedId !== task.id) {
        moveTaskToTarget(draggedId, task.id, position, promoteTopIfPaused);
      }
      clearDrag();
    },
    onDragEnd: clearDrag,
  });

  return { draggingId, clearDrag, makeCardDragProps };
}

/**
 * Yesterday's closeout locked in a First Move that is open and on today's list, and nothing
 * has been started today yet. Returns that task, or null once the day is under way.
 */
function useFirstMoveToStart(): Task | null {
  const { tasks, todayISO, dailyReviews, running } = useQuest();
  if (running) return null;
  const id = dailyReviews[addDaysISO(todayISO, -1)]?.firstMoveTaskId;
  const task = id ? tasks.find((t) => t.id === id) : undefined;
  if (!task || task.done || task.scheduledDate !== todayISO) return null;
  const startedToday = tasks.some((t) => (getTaskTimeByDate(t)[todayISO] ?? 0) > 0);
  return startedToday ? null : task;
}

function FirstMoveCard({ task }: { task: Task }) {
  const { activeId, startTimer, questOf } = useQuest();
  // Space starts the Focus Pod's task; only advertise it when that is the First Move.
  const spaceStartsIt = activeId === task.id;
  return (
    <section
      className="first-move-card"
      style={questStyle(questOf(task.questId))}
      aria-label="First move"
    >
      <Star className="first-move-star" aria-hidden="true" />
      <div className="first-move-copy">
        <span className="first-move-label">First move · locked in last night</span>
        <strong>{task.title}</strong>
      </div>
      <QuestBadge questId={task.questId} />
      <Button
        size="sm"
        className="first-move-start"
        aria-label={`Start first move: ${task.title}`}
        onClick={() => startTimer(task.id)}
      >
        <Play /> Start
        {spaceStartsIt && <kbd>Space</kbd>}
      </Button>
    </section>
  );
}

export function HomeView() {
  const {
    tasks,
    activeQuests,
    todayISO,
    rankDialogOpen,
    setRankDialogOpen,
    dayWon,
    dayWonBannerDismissed,
    dismissDayWonBanner,
    dailyReviews,
    settings,
  } = useQuest();
  const navigate = useNavigate();
  const firstMove = useFirstMoveToStart();
  const [filter, setFilter] = useState(false);
  const [quest, setQuest] = useState("all");
  const [doneExpanded, setDoneExpanded] = useState(true);
  const { makeCardDragProps } = useTaskDragAndDrop({ promoteTopIfPaused: true });

  const todayLocked = Boolean(dailyReviews[todayISO]?.lockedAt);
  // Evening runs from 18:00 until the new day starts (4:00 by default), so working past
  // midnight still counts as this evening.
  const hour = new Date().getHours();
  const isEvening = hour >= 18 || hour < (settings?.dayStartHour ?? DEFAULT_DAY_START_HOUR);
  const showEveningNudge = isEvening && !todayLocked;
  const showDayWonBanner = dayWon && !dayWonBannerDismissed && !todayLocked;

  const activeFilterQuest =
    quest === "all" || activeQuests.some((q) => q.id === quest) ? quest : "all";
  const allTodayPending = tasks.filter((t) => !t.done && t.scheduledDate === todayISO);
  const todayRankMap = useMemo(
    () => new Map(allTodayPending.map((t, idx) => [t.id, idx + 1])),
    [allTodayPending],
  );
  const rankedTodayCount = allTodayPending.filter((t) => t.rankedOn === todayISO).length;
  const unrankedTodayCount = allTodayPending.length - rankedTodayCount;
  const showNewBadge = rankedTodayCount > 0 && unrankedTodayCount > 0;
  const rankButtonText = showNewBadge
    ? `Rank · ${unrankedTodayCount} new`
    : rankedTodayCount > 0
      ? "Re-rank"
      : "Decide #1";

  const todayTasks = tasks.filter(
    (t) =>
      t.scheduledDate === todayISO &&
      (activeFilterQuest === "all" || t.questId === activeFilterQuest),
  );
  const pending = todayTasks.filter((t) => !t.done);
  const completed = todayTasks.filter((t) => t.done);

  return (
    <main className="main-content">
      <div className="page-heading">
        <div className="home-heading-left">
          <h1 suppressHydrationWarning>{formatLongDate(todayISO)}</h1>
          {showEveningNudge && (
            <button
              type="button"
              className="evening-nudge-pill"
              onClick={() => navigate({ to: "/review" })}
            >
              <Moon aria-hidden="true" />
              Close out your day · 90s
            </button>
          )}
          {todayLocked && (
            <button
              type="button"
              className="evening-nudge-pill is-locked"
              onClick={() => navigate({ to: "/review" })}
            >
              <Lock aria-hidden="true" />
              Tomorrow locked in
            </button>
          )}
        </div>
        <WorkTracker />
      </div>
      {showDayWonBanner && (
        <div className="day-won-banner" role="status">
          <div className="day-won-banner-copy">
            <Sparkles aria-hidden="true" />
            <div>
              <strong>Day won.</strong>
              <span>
                Every planned task for today is done. Ready to close out &amp; prime tomorrow?
              </span>
            </div>
          </div>
          <div className="day-won-banner-actions">
            <Button size="sm" onClick={() => navigate({ to: "/review" })}>
              Close out day
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Dismiss day won banner"
              onClick={dismissDayWonBanner}
            >
              <X />
            </Button>
          </div>
        </div>
      )}
      {firstMove && <FirstMoveCard task={firstMove} />}
      {activeQuests.length === 0 && (
        <div className="north-star-setup" role="status">
          <Compass aria-hidden="true" />
          <div>
            <strong>Set your first North Star.</strong>
            <span>
              Every task points to one of up to three. Anything you add before then joins your first
              North Star.
            </span>
          </div>
          <Button size="sm" asChild>
            <Link to="/quests">Set North Stars</Link>
          </Button>
        </div>
      )}
      <div className="home-grid">
        <section className="work-queue">
          <div className="section-heading">
            <h2>
              NORTH STAR WORK{" "}
              <span
                className={
                  allTodayPending.length >= MAX_OPEN_TASKS_PER_DAY
                    ? "cap-pill is-full tabular-nums"
                    : "cap-pill tabular-nums"
                }
                aria-label={`${allTodayPending.length} of ${MAX_OPEN_TASKS_PER_DAY} open tasks today`}
              >
                {allTodayPending.length}/{MAX_OPEN_TASKS_PER_DAY}
              </span>
            </h2>
            <div className="section-heading-actions">
              {allTodayPending.length >= 2 && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Rank today's tasks"
                  className={`rank-trigger-btn ${showNewBadge ? "has-new" : ""}`}
                  onClick={() => setRankDialogOpen(true)}
                >
                  <ArrowUpDown />
                  {rankButtonText}
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                aria-label="Filter North Star work"
                className={filter ? "filter-button selected" : "filter-button"}
                onClick={() => setFilter(!filter)}
              >
                <Filter />
              </Button>
            </div>
          </div>
          {filter && (
            <select
              className="quest-filter"
              aria-label="Filter by North Star"
              value={activeFilterQuest}
              onChange={(e) => setQuest(e.target.value)}
            >
              <option value="all">All North Stars</option>
              {activeQuests.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name}
                </option>
              ))}
            </select>
          )}
          <TaskInput scheduledDate={todayISO} />
          <div className="task-list">
            {pending.map((t) => (
              <TaskCard
                key={t.id}
                task={t}
                rank={todayRankMap.get(t.id)}
                dragProps={makeCardDragProps(t, true)}
              />
            ))}
          </div>
          <RoutinesSection activeFilterQuest={activeFilterQuest} />
          <button
            type="button"
            className="done-heading done-heading-toggle"
            aria-expanded={doneExpanded}
            onClick={() => setDoneExpanded((v) => !v)}
          >
            <span>
              <Check /> FLOOR / DONE
            </span>
            <span className="done-heading-meta">
              {completed.length} completed
              <ChevronDown className={`done-chevron ${doneExpanded ? "expanded" : ""}`} />
            </span>
          </button>
          {doneExpanded && (
            <div className="task-list done-list">
              {completed.map((t) => (
                <TaskCard key={t.id} task={t} />
              ))}
            </div>
          )}
        </section>
        <aside className="focus-column">
          <div className="section-heading">
            <h2>SINGLE-TASK FOCUS</h2>
          </div>
          <FocusPod />
        </aside>
      </div>
      <QuickRankDialog open={rankDialogOpen} onOpenChange={setRankDialogOpen} />
    </main>
  );
}

function PlanCompletedDrawer({
  tasks,
  expanded,
  onToggle,
}: {
  tasks: Task[];
  expanded: boolean;
  onToggle: () => void;
}) {
  const { complete, questOf, canScheduleOnDate } = useQuest();
  if (tasks.length === 0) return null;

  return (
    <div className="plan-done-drawer">
      <button
        type="button"
        className="plan-done-toggle"
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <Check className="plan-done-check" />
        <span>{tasks.length} completed</span>
        <ChevronDown className={`plan-done-chevron ${expanded ? "expanded" : ""}`} />
      </button>
      {expanded && (
        <ul className="plan-done-list">
          {tasks.map((t) => {
            const quest = questOf(t.questId);
            const reopenBlocked = !canScheduleOnDate(t.scheduledDate, t.id);
            return (
              <li key={t.id} className="plan-done-item">
                <button
                  type="button"
                  className="task-check checked plan-done-reopen"
                  disabled={reopenBlocked}
                  title={
                    reopenBlocked
                      ? `Day is full (${MAX_OPEN_TASKS_PER_DAY}/${MAX_OPEN_TASKS_PER_DAY}) — complete or defer a task to reopen`
                      : undefined
                  }
                  aria-label={`Reopen ${t.title}`}
                  onClick={() => complete(t.id)}
                >
                  <Check />
                </button>
                <span className="plan-done-title" title={t.title}>
                  {t.title}
                </span>
                <span
                  className="quest-dot plan-done-dot"
                  style={questStyle(quest)}
                  title={quest?.name ?? "No quest"}
                />
                {t.elapsedSeconds > 0 && (
                  <span className="plan-done-time tabular-nums">
                    {formatTime(t.elapsedSeconds)}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function PlanView() {
  const {
    tasks,
    activeRoutines,
    todayISO,
    questOf,
    moveTaskToDate,
    shiftTaskWeek,
    canScheduleOnDate,
    toggleRoutineDone,
  } = useQuest();
  const [weekOffset, setWeekOffset] = useState(0);
  const [dropDay, setDropDay] = useState<string | null | "backlog">(null);
  const [dropWeekShift, setDropWeekShift] = useState<-7 | 7 | null>(null);
  const [dockHover, setDockHover] = useState<"backlog" | "next-week" | null>(null);
  const [showAllDone, setShowAllDone] = useState(false);
  const [doneOverrides, setDoneOverrides] = useState<Record<string, boolean>>({});
  const [routineDialog, setRoutineDialog] = useState<{ open: boolean; routine?: Routine }>({
    open: false,
  });
  const { draggingId, clearDrag, makeCardDragProps } = useTaskDragAndDrop({
    promoteTopIfPaused: false,
  });

  useEffect(() => {
    if (draggingId === null) {
      setDropDay(null);
      setDropWeekShift(null);
      setDockHover(null);
    }
  }, [draggingId]);

  const weekDays = useMemo(() => getWeekDaysISO(todayISO, weekOffset), [todayISO, weekOffset]);
  const backlog = tasks.filter((t) => t.scheduledDate === null);
  const backlogPending = backlog.filter((t) => !t.done);
  const backlogDone = backlog.filter((t) => t.done);

  const isDrawerExpanded = (key: string) => doneOverrides[key] ?? showAllDone;
  const toggleDrawer = (key: string) =>
    setDoneOverrides((prev) => ({ ...prev, [key]: !(prev[key] ?? showAllDone) }));
  const toggleShowAllDone = () => {
    setShowAllDone((v) => !v);
    setDoneOverrides({});
  };

  const resetAllDrag = () => {
    clearDrag();
    setDropDay(null);
    setDropWeekShift(null);
    setDockHover(null);
  };

  const makeCardProps = (task: Task): CardDragProps => {
    const base = makeCardDragProps(task, true);
    return {
      ...base,
      onDragOver: (e) => {
        base.onDragOver(e);
        setDropDay(task.scheduledDate ?? "backlog");
      },
      onDrop: (e) => {
        base.onDrop(e);
        setDropDay(null);
        setDropWeekShift(null);
        setDockHover(null);
      },
      onDragEnd: resetAllDrag,
    };
  };

  return (
    <main className="main-content plan-content">
      <div className="page-heading">
        <div>
          <h1>Plan the week</h1>
        </div>
        <div className="week-navigation">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous week"
            className={dropWeekShift === -7 ? "week-drop-active" : ""}
            onClick={() => setWeekOffset((v) => v - 1)}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              setDropWeekShift(-7);
            }}
            onDragLeave={() => setDropWeekShift((prev) => (prev === -7 ? null : prev))}
            onDrop={(e) => {
              e.preventDefault();
              const draggedId = e.dataTransfer.getData("text/plain") || draggingId;
              if (draggedId) shiftTaskWeek(draggedId, -7);
              resetAllDrag();
            }}
          >
            <ChevronLeft />
          </Button>
          <span suppressHydrationWarning>{formatWeekHeading(weekDays)}</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next week"
            className={dropWeekShift === 7 ? "week-drop-active" : ""}
            onClick={() => setWeekOffset((v) => v + 1)}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              setDropWeekShift(7);
            }}
            onDragLeave={() => setDropWeekShift((prev) => (prev === 7 ? null : prev))}
            onDrop={(e) => {
              e.preventDefault();
              const draggedId = e.dataTransfer.getData("text/plain") || draggingId;
              if (draggedId) shiftTaskWeek(draggedId, 7);
              resetAllDrag();
            }}
          >
            <ChevronRight />
          </Button>
          <Button variant="outline" onClick={() => setWeekOffset(0)}>
            Today
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={showAllDone}
            className={`plan-show-done-btn ${showAllDone ? "active" : ""}`}
            onClick={toggleShowAllDone}
          >
            Show done
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="plan-add-routine-btn"
            aria-label="Add recurring task"
            onClick={() => setRoutineDialog({ open: true })}
          >
            <Repeat />
            Add routine
          </Button>
        </div>
      </div>
      <div className="weekly-grid">
        {weekDays.map((dateISO) => {
          const { weekday, dayNumber } = formatPlanDayParts(dateISO);
          const isToday = dateISO === todayISO;
          const isPast = dateISO < todayISO;
          const isColumnDrop = dropDay === dateISO;
          const dayTasks = tasks.filter((t) => t.scheduledDate === dateISO);
          const pendingTasks = dayTasks.filter((t) => !t.done);
          const doneTasks = dayTasks.filter((t) => t.done);
          const dayRoutines = sortRoutinesByTime(
            activeRoutines.filter(
              (r) => isRoutineScheduledOnDate(r, dateISO) || Boolean(r.logsByDate[dateISO]?.done),
            ),
          );
          const draggedTask = draggingId ? tasks.find((t) => t.id === draggingId) : undefined;
          const isDropBlocked =
            isColumnDrop &&
            Boolean(draggedTask) &&
            !draggedTask!.done &&
            !canScheduleOnDate(dateISO, draggedTask!.id);
          return (
            <section
              key={dateISO}
              className={`day-column ${isPast ? "past-day" : ""} ${isToday ? "current-day" : ""} ${isColumnDrop && !isDropBlocked ? "is-drop-target" : ""} ${isDropBlocked ? "is-drop-blocked" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                const dragged = draggingId ? tasks.find((t) => t.id === draggingId) : undefined;
                const blocked =
                  Boolean(dragged) && !dragged!.done && !canScheduleOnDate(dateISO, dragged!.id);
                e.dataTransfer.dropEffect = blocked ? "none" : "move";
                setDropDay(dateISO);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setDropDay((prev) => (prev === dateISO ? null : prev));
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const draggedId = e.dataTransfer.getData("text/plain") || draggingId;
                if (draggedId) moveTaskToDate(draggedId, dateISO, false);
                resetAllDrag();
              }}
            >
              <div className="day-heading">
                <span suppressHydrationWarning>
                  {weekday} <b>{dayNumber}</b>
                </span>
                <div className="day-heading-badges">
                  {pendingTasks.length > 0 && (
                    <span
                      className={`day-cap-count tabular-nums ${pendingTasks.length >= MAX_OPEN_TASKS_PER_DAY ? "is-full" : ""}`}
                      title={`${pendingTasks.length} of ${MAX_OPEN_TASKS_PER_DAY} open tasks`}
                    >
                      {pendingTasks.length}/{MAX_OPEN_TASKS_PER_DAY}
                    </span>
                  )}
                  {isToday && <span className="today-chip">TODAY</span>}
                </div>
              </div>
              <TaskInput scheduledDate={dateISO} compact />
              <div className="task-list">
                {pendingTasks.map((t) => (
                  <TaskCard key={t.id} task={t} compact dragProps={makeCardProps(t)} />
                ))}
              </div>
              {dayRoutines.length > 0 && (
                <div
                  className="plan-routines-block"
                  aria-label={`Recurring tasks for ${formatShortDateLabel(dateISO)}`}
                >
                  <span className="plan-routines-label">
                    <Repeat aria-hidden="true" />
                    Fixed · {dayRoutines.length}
                  </span>
                  <div className="plan-routines-list">
                    {dayRoutines.map((r) => {
                      const log = r.logsByDate[dateISO];
                      const isDone = Boolean(log?.done);
                      const isEarlyOffDay = !isRoutineScheduledOnDate(r, dateISO) && isDone;
                      const mins = isDone
                        ? Math.max(0, Math.round((log?.seconds ?? 0) / 60))
                        : r.estimatedMinutes;
                      const rQuest = questOf(r.questId);
                      return (
                        <article
                          key={r.id}
                          className={`plan-routine-card ${isDone ? "is-done" : ""}`}
                          style={questStyle(rQuest)}
                        >
                          <div className="plan-routine-top">
                            <span
                              className={`plan-routine-time tabular-nums ${r.scheduledTime ? "has-time" : "is-anytime"}`}
                            >
                              <Clock aria-hidden="true" />
                              {r.scheduledTime ?? "Anytime"}
                            </span>
                            <span className="plan-routine-top-right">
                              {isEarlyOffDay && <span className="plan-routine-early">Early</span>}
                              <span className="plan-routine-duration tabular-nums">
                                {isDone ? `${mins}m` : `~${mins}m`}
                              </span>
                            </span>
                          </div>
                          <div className="plan-routine-main">
                            <button
                              type="button"
                              className={`task-check plan-routine-check ${isDone ? "checked" : ""}`}
                              aria-label={`${isDone ? "Uncheck" : "Complete"} recurring task ${r.title} on ${formatShortDateLabel(dateISO)}`}
                              onClick={() => toggleRoutineDone(r.id, dateISO)}
                            >
                              <Check />
                            </button>
                            <button
                              type="button"
                              className="plan-routine-title-btn"
                              title={`Edit ${r.title} (${rQuest?.name ?? "No category"})`}
                              onClick={() => setRoutineDialog({ open: true, routine: r })}
                            >
                              <span className="quest-dot plan-routine-dot" aria-hidden="true" />
                              <span className="plan-routine-title">{r.title}</span>
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}
              <PlanCompletedDrawer
                tasks={doneTasks}
                expanded={isDrawerExpanded(dateISO)}
                onToggle={() => toggleDrawer(dateISO)}
              />
            </section>
          );
        })}
      </div>
      <section
        className={`backlog ${dropDay === "backlog" ? "is-drop-target" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setDropDay("backlog");
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDropDay((prev) => (prev === "backlog" ? null : prev));
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          const draggedId = e.dataTransfer.getData("text/plain") || draggingId;
          if (draggedId) moveTaskToDate(draggedId, null, false);
          resetAllDrag();
        }}
      >
        <div className="section-heading">
          <h2>
            BACKLOG <span>{backlogPending.length}</span>
          </h2>
        </div>
        <TaskInput scheduledDate={null} compact />
        <div className="backlog-grid">
          {backlogPending.map((t) => (
            <TaskCard key={t.id} task={t} compact dragProps={makeCardProps(t)} />
          ))}
        </div>
        <PlanCompletedDrawer
          tasks={backlogDone}
          expanded={isDrawerExpanded("backlog")}
          onToggle={() => toggleDrawer("backlog")}
        />
      </section>
      {draggingId !== null && (
        <div className="plan-drop-dock" role="region" aria-label="Quick drop dock">
          <div
            className={`plan-dock-zone ${dockHover === "backlog" ? "is-over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              setDockHover("backlog");
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setDockHover((prev) => (prev === "backlog" ? null : prev));
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const draggedId = e.dataTransfer.getData("text/plain") || draggingId;
              if (draggedId) moveTaskToDate(draggedId, null, false);
              resetAllDrag();
            }}
          >
            Drop here → Backlog
          </div>
          <div
            className={`plan-dock-zone ${dockHover === "next-week" ? "is-over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              setDockHover("next-week");
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setDockHover((prev) => (prev === "next-week" ? null : prev));
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const draggedId = e.dataTransfer.getData("text/plain") || draggingId;
              if (draggedId) shiftTaskWeek(draggedId, 7);
              resetAllDrag();
            }}
          >
            → Next week
          </div>
        </div>
      )}
      <RoutineDialog
        open={routineDialog.open}
        routine={routineDialog.routine}
        onOpenChange={(open) => setRoutineDialog((d) => ({ ...d, open }))}
      />
    </main>
  );
}

export function FocusView() {
  const { tasks, activeId, todayISO, running } = useQuest();
  const navigate = useNavigate();
  const next = upNext(tasks, activeId, todayISO);

  // Esc leaves full focus mode (unless a dialog or a text field has the key).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      void navigate({ to: "/" });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate]);
  const upNextClasses = running
    ? "up-next zen-upnext-running opacity-0 hover:opacity-100 transition-opacity duration-300"
    : "up-next zen-upnext-paused opacity-60 hover:opacity-100 transition-opacity duration-300";
  const headingClasses = running
    ? "focus-page-heading zen-heading-running opacity-0 transition-opacity duration-300"
    : "focus-page-heading zen-heading-paused opacity-60 transition-opacity duration-300";

  return (
    <main className="focus-page focus-zen-page">
      <div className={headingClasses}>
        <h1>Focus</h1>
        <Button variant="ghost" size="sm" asChild className="focus-exit-link">
          <Link to="/" aria-label="Back to Today (Esc)">
            <ArrowLeft /> Back to Today <kbd>Esc</kbd>
          </Link>
        </Button>
      </div>
      <FocusPod full />
      {next.length > 0 && (
        <section className={upNextClasses}>
          <div className="section-heading">
            <h2>
              UP NEXT <span>{next.length}</span>
            </h2>
          </div>
          <div className="up-next-grid">
            {next.map((t) => (
              <TaskCard key={t.id} task={t} compact />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

function MiniTrend({ values }: { values: number[] }) {
  const max = Math.max(0, ...values);
  const pts = values
    .map(
      (v, i) =>
        `${(i / Math.max(1, values.length - 1)) * 64},${max > 0 ? 18 - (v / max) * 14 : 18}`,
    )
    .join(" ");
  return (
    <svg
      className="north-star-spark"
      viewBox="0 0 64 20"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polyline points={pts} />
    </svg>
  );
}

function QuestDialog({
  quest,
  open,
  onOpenChange,
}: {
  quest?: Quest | undefined;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { addQuest, updateQuest, deleteQuest } = useQuest();
  const [name, setName] = useState("");
  const [why, setWhy] = useState("");
  const [color, setColor] = useState<QuestColor>("glacier");

  useEffect(() => {
    if (open) {
      setName(quest?.name ?? "");
      setWhy(quest?.why ?? "");
      setColor(quest?.color ?? "glacier");
    }
  }, [open, quest]);

  const submit = () => {
    if (!name.trim()) return;
    if (quest) updateQuest(quest.id, { name: name.trim(), color, why });
    else addQuest(name, color, why);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-dialog">
        <DialogHeader>
          <DialogTitle>{quest ? "Edit North Star" : "Set North Star"}</DialogTitle>
        </DialogHeader>
        <form
          className="menu-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <label>
            Name
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. North Star 1"
            />
          </label>
          <label>
            Why it matters (optional)
            <input
              value={why}
              maxLength={140}
              onChange={(e) => setWhy(e.target.value)}
              placeholder="One line on where this direction takes you"
            />
          </label>
          <fieldset>
            <legend>Color</legend>
            <div className="color-dots">
              {questColors.map((c) => (
                <button
                  type="button"
                  key={c}
                  aria-label={c}
                  aria-pressed={color === c}
                  className={color === c ? "color-dot selected" : "color-dot"}
                  style={{ "--quest-color": `var(--${c})` } as React.CSSProperties}
                  onClick={() => setColor(c)}
                />
              ))}
            </div>
          </fieldset>
          <DialogFooter>
            {quest && (
              <Button
                type="button"
                variant="ghost"
                className="danger-action"
                onClick={() => {
                  updateQuest(quest.id, { archived: true });
                  onOpenChange(false);
                }}
              >
                <Archive />
                Archive
              </Button>
            )}
            {quest && (
              <Button
                type="button"
                variant="ghost"
                className="danger-action"
                onClick={() => {
                  if (window.confirm(`Delete "${quest.name}" and its tasks?`)) {
                    deleteQuest(quest.id);
                    onOpenChange(false);
                  }
                }}
              >
                <Trash2 />
                Delete
              </Button>
            )}
            <Button type="submit" disabled={!name.trim()}>
              {quest ? "Save" : "Set North Star"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function QuestsView() {
  const {
    tasks,
    routines,
    activeRoutines,
    quests,
    activeQuests,
    canAddNorthStar,
    updateQuest,
    todayISO,
  } = useQuest();
  const [dialog, setDialog] = useState<{ open: boolean; quest?: Quest }>({ open: false });
  const archived = quests.filter((q) => q.archived);
  const effortMetrics = useMemo(
    () => computeQuestEffortMetrics(activeQuests, tasks, routines),
    [activeQuests, tasks, routines],
  );
  const currentWeekStart = useMemo(() => getWeekStartISO(todayISO), [todayISO]);
  const fourWeekStarts = useMemo(
    () => Array.from({ length: 4 }, (_, i) => addDaysISO(currentWeekStart, (i - 3) * 7)),
    [currentWeekStart],
  );
  const emptySlots = Math.max(0, MAX_NORTH_STARS - activeQuests.length);

  return (
    <main className="main-content">
      <div className="page-heading">
        <div>
          <h1>North Stars</h1>
          <p className="analytics-sub">Three directions every task moves forward</p>
        </div>
        <div className="quests-actions">
          <span className="quiet-label">
            <span />
            {activeQuests.length} of {MAX_NORTH_STARS} directions active
          </span>
        </div>
      </div>
      <TooltipProvider delayDuration={150}>
        <div className="quests-grid north-stars-grid">
          {activeQuests.slice(0, MAX_NORTH_STARS).map((quest, idx) => {
            const related = tasks.filter((t) => t.questId === quest.id);
            const metrics = effortMetrics.get(quest.id) ?? {
              completedSteps: 0,
              completedSeconds: 0,
              sharePercent: 0,
            };
            const completedHoursLabel = formatCompletedHours(metrics.completedSeconds);
            const tooltipText = formatEffortTooltip(metrics.completedSteps, metrics.sharePercent);
            const trendValues = fourWeekStarts.map(
              (ws) =>
                secondsByQuest(tasks, weekDaysFrom(ws), [quest], routines).byQuest.get(quest.id) ??
                0,
            );

            return (
              <section
                className="quest-overview north-star-card"
                style={questStyle(quest)}
                key={quest.id}
              >
                <div className="quest-overview-top">
                  <div className="north-star-head-left">
                    <div className="quest-overview-icon">
                      <Compass />
                    </div>
                    <span className="north-star-index tabular-nums">#{idx + 1}</span>
                  </div>
                  <div className="north-star-head-right">
                    <MiniTrend values={trendValues} />
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Edit ${quest.name}`}
                      onClick={() => setDialog({ open: true, quest })}
                    >
                      <Pencil />
                    </Button>
                  </div>
                </div>
                <h2>{quest.name}</h2>
                {quest.why && <p className="north-star-why">{quest.why}</p>}
                <p className="quest-done-metric">
                  <span>{formatCompletedSteps(metrics.completedSteps)}</span>
                  {completedHoursLabel && (
                    <>
                      <span className="quest-metric-sep" aria-hidden="true">
                        ·
                      </span>
                      <span className="quest-metric-time">{completedHoursLabel}</span>
                    </>
                  )}
                </p>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <div
                      className="progress-track quest-effort-track"
                      role="meter"
                      tabIndex={0}
                      aria-label={tooltipText}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(metrics.sharePercent)}
                      data-tooltip={tooltipText}
                    >
                      <span style={{ width: `${metrics.sharePercent}%` }} />
                    </div>
                  </TooltipTrigger>
                  <TooltipContent side="top" sideOffset={6} className="glass-tooltip">
                    {tooltipText}
                  </TooltipContent>
                </Tooltip>
                <div className="quest-overview-tasks">
                  {related
                    .filter((t) => !t.done)
                    .map((t) => (
                      <TaskCard key={t.id} task={t} compact />
                    ))}
                  {sortRoutinesByTime(activeRoutines.filter((r) => r.questId === quest.id)).map(
                    (r) => (
                      <div key={r.id} className="quest-routine-row">
                        <Repeat className="routine-kind-icon" aria-hidden="true" />
                        {r.scheduledTime && (
                          <span className="routine-set-time tabular-nums">{r.scheduledTime}</span>
                        )}
                        <span className="quest-routine-title">{r.title}</span>
                        <span className="routine-schedule-chip">
                          {formatRoutineSchedule(r.schedule)}
                        </span>
                        <span className="quest-routine-time tabular-nums">
                          ~{r.estimatedMinutes}m
                        </span>
                      </div>
                    ),
                  )}
                  <TaskInput scheduledDate={todayISO} questId={quest.id} variant="quest" />
                </div>
              </section>
            );
          })}
          {Array.from({ length: emptySlots }, (_, i) => {
            const slotNumber = activeQuests.length + i + 1;
            return (
              <button
                key={`empty-slot-${slotNumber}`}
                type="button"
                className="north-star-empty-slot"
                onClick={() => setDialog({ open: true })}
              >
                <span className="north-star-empty-icon">
                  <Plus />
                </span>
                <strong>Set North Star {slotNumber}</strong>
                <span>Choose a direction and why it matters</span>
              </button>
            );
          })}
        </div>
      </TooltipProvider>
      {archived.length > 0 && (
        <section className="archived-quests">
          <div className="section-heading">
            <h2>
              ARCHIVED <span>{archived.length}</span>
            </h2>
          </div>
          {archived.map((q) => (
            <div className="archived-row" key={q.id}>
              <span className="quest-badge" style={questStyle(q)}>
                <span className="quest-dot" />
                {q.name}
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={!canAddNorthStar}
                title={
                  canAddNorthStar
                    ? `Restore ${q.name}`
                    : `All ${MAX_NORTH_STARS} North Star slots are full — archive one to restore`
                }
                onClick={() => updateQuest(q.id, { archived: false })}
              >
                <ArchiveRestore />
                Restore
              </Button>
            </div>
          ))}
        </section>
      )}
      <QuestDialog
        open={dialog.open}
        quest={dialog.quest}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
      />
    </main>
  );
}
