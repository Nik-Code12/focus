import { useEffect, useId, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CornerDownLeft,
  Download,
  Ellipsis,
  Filter,
  GripVertical,
  Layers3,
  Lock,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useQuest } from '@/components/quest-state';
import { QuickRankDialog } from '@/components/QuickRankDialog';
import { RoutineDialog, RoutinesSection } from '@/components/RoutinesSection';
import {
  addDaysISO,
  computeQuestEffortMetrics,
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
  isRoutineScheduledOnDate,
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
} from '@/lib/quest-model';

const questStyle = (q?: Quest) =>
  ({ '--quest-color': `var(--${q?.color ?? 'glacier'})` }) as React.CSSProperties;

type DropIndicator = { id: string; position: 'before' | 'after' } | null;

type CardDragProps = {
  draggable: boolean;
  isDragging: boolean;
  dropPosition: 'before' | 'after' | null;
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
  ariaLabel = 'Select quest',
  align = 'start',
  side = 'bottom',
  onOpenChange,
}: {
  value: string;
  onChange: (questId: string) => void;
  trigger: ReactNode;
  ariaLabel?: string;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'bottom';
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
        onClick={e => e.stopPropagation()}
        onOpenAutoFocus={e => {
          e.preventDefault();
          const selectedIdx = activeQuests.findIndex(q => q.id === value);
          const targetIdx = selectedIdx >= 0 ? selectedIdx : 0;
          optionRefs.current[targetIdx]?.focus();
        }}
      >
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="quest-picker-list"
          onKeyDown={e => {
            if (activeQuests.length === 0) return;
            const currentIdx = optionRefs.current.findIndex(el => el === document.activeElement);
            let nextIdx = -1;
            if (e.key === 'ArrowDown') {
              nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % activeQuests.length;
            } else if (e.key === 'ArrowUp') {
              nextIdx =
                currentIdx < 0
                  ? activeQuests.length - 1
                  : (currentIdx - 1 + activeQuests.length) % activeQuests.length;
            } else if (e.key === 'Home') {
              nextIdx = 0;
            } else if (e.key === 'End') {
              nextIdx = activeQuests.length - 1;
            }
            if (nextIdx >= 0) {
              e.preventDefault();
              optionRefs.current[nextIdx]?.focus();
            }
          }}
        >
          {activeQuests.length === 0 ? (
            <p className="quest-picker-empty">No active quests</p>
          ) : (
            activeQuests.map((q, idx) => {
              const selected = q.id === value;
              return (
                <button
                  key={q.id}
                  ref={el => {
                    optionRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`quest-picker-option ${selected ? 'selected' : ''}`}
                  style={questStyle(q)}
                  onClick={e => {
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
        {q?.name ?? 'No quest'}
      </span>
    );
  }
  return (
    <QuestPicker
      value={questId}
      onChange={onChange}
      ariaLabel={`Change quest for task`}
      trigger={
        <button
          type="button"
          className="quest-badge quest-badge-interactive"
          style={questStyle(q)}
          aria-label={`Change quest: ${q?.name ?? 'No quest'}`}
          title="Click to change quest"
          onClick={e => e.stopPropagation()}
        >
          <span className="quest-dot" />
          <span>{q?.name ?? 'No quest'}</span>
        </button>
      }
    />
  );
}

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
  } = useQuest();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const exportBackup = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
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
        ['/', 'Home'],
        ['/plan', 'Plan'],
        ['/focus', 'Focus'],
        ['/quests', 'Quests'],
        ['/overview', 'Overview'],
        ['/review', 'Review'],
      ] as const
    )
      .filter(([, l]) => !q || l.toLowerCase().includes(q))
      .map(([to, label]) => ({
        key: to,
        group: 'Go to',
        label,
        icon: <ArrowUpRight />,
        closeOnRun: true,
        run: () => navigate({ to }),
      }));
    const found = tasks
      .filter(t => !t.done && (!q || t.title.toLowerCase().includes(q)))
      .slice(0, 6)
      .map(t => ({
        key: t.id,
        group: 'Tasks',
        label: t.title,
        icon: <Play />,
        closeOnRun: true,
        run: () => {
          startTimer(t.id);
          navigate({ to: '/focus' });
        },
      }));
    const todayFull = !canScheduleOnDate(todayISO);
    const create = q
      ? [
          {
            key: 'create',
            group: 'Create',
            label: todayFull
              ? `Today full (${MAX_OPEN_TASKS_PER_DAY}/${MAX_OPEN_TASKS_PER_DAY}) — add “${query.trim()}” to Backlog`
              : `Create task “${query.trim()}” for today`,
            icon: <Plus />,
            closeOnRun: true,
            run: () =>
              addTask(query, todayFull ? null : todayISO, 'top', activeQuests[0]?.id ?? ''),
          },
        ]
      : [];
    const todayPendingCount = tasks.filter(t => !t.done && t.scheduledDate === todayISO).length;
    const rankAction =
      todayPendingCount >= 2 &&
      (!q ||
        'prioritize today rank decide next order'.includes(q) ||
        'prioritize today’s tasks'.includes(q))
        ? [
            {
              key: 'rank-today',
              group: 'Focus actions',
              label: 'Prioritize today’s tasks (A vs B)',
              icon: <ArrowUpDown />,
              closeOnRun: true,
              run: () => {
                navigate({ to: '/' });
                setRankDialogOpen(true);
              },
            },
          ]
        : [];
    const dataActions = [
      {
        key: 'export-backup',
        group: 'Data & Backup',
        label: 'Export JSON Backup',
        icon: <Download />,
        closeOnRun: true,
        run: () => exportBackup(),
      },
      {
        key: 'import-backup',
        group: 'Data & Backup',
        label: 'Import JSON Backup',
        icon: <Upload />,
        closeOnRun: false,
        run: () => fileInputRef.current?.click(),
      },
      {
        key: 'clear-demo-data',
        group: 'Data & Backup',
        label: 'Clear Demo Data / Start Fresh',
        icon: <Trash2 />,
        closeOnRun: true,
        run: () => clearAllData(),
      },
    ].filter(a => !q || a.label.toLowerCase().includes(q) || a.group.toLowerCase().includes(q));
    return [...views, ...rankAction, ...found, ...create, ...dataActions];
  }, [query, tasks, navigate, startTimer, addTask, activeQuests, todayISO, data, clearAllData, setRankDialogOpen]); // eslint-disable-line react-hooks/exhaustive-deps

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
        onClick={e => e.stopPropagation()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          aria-label="Import JSON Backup file"
          style={{ display: 'none' }}
          onChange={e => {
            const file = e.target.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result === 'string' && importBackup(reader.result)) {
                onClose();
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
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIndex(i => Math.min(items.length - 1, i + 1));
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIndex(i => Math.max(0, i - 1));
              }
              if (e.key === 'Enter') {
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
                className={`search-result ${i === index ? 'highlighted' : ''}`}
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

export function WorkspaceHeader() {
  const [open, setOpen] = useState(false);
  const { running } = useQuest();
  const pathname = useRouterState({ select: s => s.location.pathname });
  const isFocusView = pathname === '/focus';

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(v => !v);
      }
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const navClasses = isFocusView
    ? running
      ? 'workspace-nav zen-nav-running opacity-0 pointer-events-none -translate-y-2 transition-all duration-300 group-hover:opacity-100 group-hover:pointer-events-auto group-hover:translate-y-0'
      : 'workspace-nav zen-nav-paused opacity-60 hover:opacity-100 group-hover:opacity-100 transition-all duration-300'
    : 'workspace-nav';

  const headerNode = (
    <header className={navClasses}>
      <Link to="/" className="wordmark">
        <span className="quest-logo" />
        Focus
      </Link>
      <nav className="view-tabs" aria-label="Main navigation">
        {(
          [
            { to: '/', label: 'Home' },
            { to: '/plan', label: 'Plan' },
            { to: '/focus', label: 'Focus' },
            { to: '/quests', label: 'Quests' },
            { to: '/overview', label: 'Overview' },
            { to: '/review', label: 'Review' },
          ] as const
        ).map(item => (
          <Button
            key={item.to}
            variant="ghost"
            asChild
            className={pathname === item.to ? 'view-tab selected' : 'view-tab'}
          >
            <Link to={item.to}>{item.label}</Link>
          </Button>
        ))}
      </nav>
      <Button variant="ghost" className="search-trigger" onClick={() => setOpen(true)}>
        <Search />
        <span>Search or jump...</span>
        <kbd>⌘ K</kbd>
      </Button>
      <span className="profile-avatar">N</span>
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
      {open && <CommandPalette onClose={() => setOpen(false)} />}
    </>
  );
}

export function WorkTracker() {
  const { todayHours, weekHours, weeklyFloorGoal, setWeeklyFloorGoal } = useQuest();
  const [open, setOpen] = useState(false);
  const [goalInput, setGoalInput] = useState(String(weeklyFloorGoal));
  const goalFieldId = useId();

  useEffect(() => {
    if (open) setGoalInput(String(weeklyFloorGoal));
  }, [open, weeklyFloorGoal]);

  const parsedGoal = Number(goalInput);
  const goalInvalid = !Number.isFinite(parsedGoal) || parsedGoal <= 0;
  const pct = weeklyFloorGoal > 0 ? Math.min(100, (weekHours / weeklyFloorGoal) * 100) : 0;

  return (
    <div className="work-tracker">
      <div className="today-hours">
        <strong>
          {todayHours.toFixed(1)}
          <span>h</span>
        </strong>
        <span>today</span>
      </div>
      <div className="week-tracker">
        <div className="progress-track">
          <span style={{ width: `${pct}%` }} />
        </div>
        <span>
          <b>{weekHours.toFixed(1)}h</b> this week{' '}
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
                onSubmit={e => {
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
                    onChange={e => setGoalInput(e.target.value)}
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

function QuestPill({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { activeQuests, questOf } = useQuest();
  const selectedQuest = questOf(value);
  return (
    <label
      className="quest-pill"
      style={questStyle(selectedQuest)}
      title={selectedQuest?.name ?? 'No quest'}
    >
      <span className="quest-dot" />
      <select
        aria-label="Quest for new task"
        value={value}
        onChange={e => onChange(e.target.value)}
      >
        {activeQuests.length === 0 && <option value="">No quest</option>}
        {activeQuests.map(q => (
          <option key={q.id} value={q.id}>
            {q.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function TaskInput({
  scheduledDate,
  compact = false,
  questId,
  variant = compact ? 'compact' : 'default',
}: {
  scheduledDate?: string | null;
  compact?: boolean;
  questId?: string;
  variant?: 'default' | 'compact' | 'quest';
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
  const [title, setTitle] = useState('');
  const [placement, setPlacement] = useState<'top' | 'bottom'>('bottom');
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
  const resolvedStoredQuest = activeQuests.some(q => q.id === lastSelectedQuestId)
    ? lastSelectedQuestId
    : (activeQuests[0]?.id ?? '');
  const quest = questId ?? inlineTag.quest?.id ?? resolvedStoredQuest;
  const selectedQuestObj = questOf(quest);
  const fixedQuestName = questId ? questOf(questId)?.name : undefined;

  const isCompact = variant === 'compact';
  const isQuestInline = variant === 'quest';
  const isExpanded = isCompact && (focused || openPickerCount > 0 || title.trim().length > 0);

  const handlePickerOpenChange = (open: boolean) => {
    setOpenPickerCount(count => Math.max(0, count + (open ? 1 : -1)));
  };

  const handleSelectQuest = (nextId: string) => {
    setLastSelectedQuestId(nextId);
  };

  const ariaLabel = isQuestInline
    ? `Add task to ${fixedQuestName ?? 'quest'}`
    : targetDate === null
      ? 'Add task to backlog'
      : isCompact
        ? `Add task for ${formatShortDateLabel(targetDate)}`
        : 'Add quest work';

  const placeholder =
    isDayFull && useBacklogFallback
      ? 'Add task to Backlog...'
      : isQuestInline
        ? 'Add task to this quest'
        : isCompact
          ? 'Add task...'
          : 'Add quest work...';

  const submitForm = () => {
    const cleanTitle = questId ? title.trim() : inlineTag.cleanTitle;
    if (!cleanTitle) return;
    if (targetDate !== null && !canScheduleOnDate(targetDate)) return;
    addTask(cleanTitle, targetDate, placement, quest);
    setTitle('');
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
        className={`task-input is-capped ${isQuestInline ? 'quest-inline' : ''}`}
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
        className={`task-input compact ${isExpanded ? 'is-expanded' : ''} ${inlineTag.quest ? 'has-tag-match' : ''}`}
        onFocusCapture={() => setFocused(true)}
        onBlurCapture={e => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setFocused(false);
          }
        }}
        onSubmit={e => {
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
            onChange={e => setTitle(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && e.nativeEvent.isComposing) {
                e.preventDefault();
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
                  ariaLabel="Quest for new task"
                  align="end"
                  trigger={
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className={`compact-quest-dot-btn ${inlineTag.quest ? 'is-tag-matched' : ''}`}
                        style={questStyle(selectedQuestObj)}
                        aria-label={`Quest for new task (${selectedQuestObj?.name ?? 'No quest'})`}
                        title={selectedQuestObj?.name ?? 'No quest'}
                      >
                        <span className="quest-dot" />
                      </button>
                    </TooltipTrigger>
                  }
                />
                <TooltipContent side="top" sideOffset={6} className="glass-tooltip">
                  {selectedQuestObj?.name ?? 'No quest'}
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
              ariaLabel="Choose quest category"
              trigger={
                <button
                  type="button"
                  className={`compact-quest-pill ${inlineTag.quest ? 'is-tag-matched' : ''}`}
                  style={questStyle(selectedQuestObj)}
                  aria-label={`Selected quest: ${selectedQuestObj?.name ?? 'No quest'}`}
                >
                  <span className="quest-dot" />
                  <span className="compact-quest-pill-name">
                    {selectedQuestObj?.name ?? 'No quest'}
                  </span>
                  <ChevronDown className="compact-quest-pill-chevron" />
                </button>
              }
            />
            <div className="compact-quest-dots" role="group" aria-label="Quick quest dots">
              {activeQuests.map(q => (
                <button
                  key={q.id}
                  type="button"
                  className={`compact-quick-dot ${q.id === quest ? 'selected' : ''}`}
                  style={questStyle(q)}
                  aria-label={`Select quest ${q.name}`}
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
      className={`task-input ${isQuestInline ? 'quest-inline' : ''} ${inlineTag.quest ? 'has-tag-match' : ''}`}
      onSubmit={e => {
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
        onChange={e => setTitle(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && e.nativeEvent.isComposing) {
            e.preventDefault();
          }
        }}
      />
      {!questId && <QuestPill value={quest} onChange={handleSelectQuest} />}
      {variant === 'default' && (
        <div className="placement-controls">
          <Button
            variant="ghost"
            size="sm"
            type="button"
            title="Add to top"
            aria-label="Place at top"
            aria-pressed={placement === 'top'}
            className={placement === 'top' ? 'placement active' : 'placement'}
            onClick={() => setPlacement('top')}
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
            aria-pressed={placement === 'bottom'}
            className={placement === 'bottom' ? 'placement active' : 'placement'}
            onClick={() => setPlacement('bottom')}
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
  const {
    quests,
    todayISO,
    updateTask,
    moveTaskToDate,
    deleteTask,
    elapsedOf,
    canScheduleOnDate,
  } = useQuest();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [questId, setQuestId] = useState(task.questId);
  const [day, setDay] = useState(task.scheduledDate ?? 'backlog');
  const [elapsedInput, setElapsedInput] = useState('');
  const [initialElapsedStr, setInitialElapsedStr] = useState('');
  const titleId = useId();
  const questSelectId = useId();
  const daySelectId = useId();
  const elapsedInputId = useId();

  useEffect(() => {
    if (open) {
      const formattedElapsed = formatTime(elapsedOf(task));
      setTitle(task.title);
      setQuestId(task.questId);
      setDay(task.scheduledDate ?? 'backlog');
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
    () => quests.filter(q => !q.archived || q.id === task.questId),
    [quests, task.questId],
  );
  const questMissing = !questId || !availableQuests.some(q => q.id === questId);

  const save = () => {
    if (!title.trim() || elapsedInvalid) return;
    const patch: Partial<Omit<Task, 'id'>> = {
      title: title.trim(),
      questId,
      scheduledDate: day === 'backlog' ? null : day,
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
          onSubmit={e => {
            e.preventDefault();
            save();
          }}
          className="menu-form"
        >
          <label htmlFor={titleId}>
            Title
            <input id={titleId} value={title} onChange={e => setTitle(e.target.value)} autoFocus />
          </label>
          <div className="menu-row">
            <label htmlFor={questSelectId}>
              Quest
              <select
                id={questSelectId}
                value={questId}
                onChange={e => setQuestId(e.target.value)}
              >
                {questMissing && <option value={questId}>No quest</option>}
                {availableQuests.map(q => (
                  <option key={q.id} value={q.id}>
                    {q.name}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor={daySelectId}>
              Day
              <select id={daySelectId} value={day} onChange={e => setDay(e.target.value)}>
                <option value="backlog">Backlog</option>
                {dayOptions.map(d => {
                  const full = !task.done && d !== task.scheduledDate && !canScheduleOnDate(d, task.id);
                  return (
                    <option key={d} value={d} disabled={full}>
                      {formatShortDateLabel(d)}
                      {d === todayISO ? ' · Today' : ''}
                      {full ? ` · Full (${MAX_OPEN_TASKS_PER_DAY}/${MAX_OPEN_TASKS_PER_DAY})` : ''}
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
              onChange={e => setElapsedInput(e.target.value)}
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
                    : '→ Tomorrow'}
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
  const active = task.id === activeId && !task.done;
  const elapsed = elapsedOf(task);
  const showTimePill = elapsed > 0 || (active && running);
  const reopenBlocked = task.done && !canScheduleOnDate(task.scheduledDate, task.id);

  const dropClass =
    dragProps?.dropPosition === 'before'
      ? 'drop-before'
      : dragProps?.dropPosition === 'after'
        ? 'drop-after'
        : '';

  return (
    <article
      draggable={dragProps?.draggable ?? false}
      onDragStart={dragProps?.onDragStart}
      onDragOver={dragProps?.onDragOver}
      onDragLeave={dragProps?.onDragLeave}
      onDrop={dragProps?.onDrop}
      onDragEnd={dragProps?.onDragEnd}
      className={`task-card ${active ? 'is-active' : ''} ${task.done ? 'is-done' : ''} ${compact ? 'compact-card' : ''} ${dragProps?.draggable ? 'is-draggable' : ''} ${dragProps?.isDragging ? 'is-dragging' : ''} ${dropClass}`}
    >
      <div className="task-title-row">
        {rank !== undefined && !task.done && (
          <span
            className={`task-rank ${rank === 1 ? 'is-top' : ''}`}
            aria-label={`Priority rank ${rank}`}
          >
            #{rank}
          </span>
        )}
        <h3>{task.title}</h3>
        {active && !compact && (
          <span className="active-caption">
            <span />
            {running ? 'In focus' : 'Paused'}
          </span>
        )}
        <TaskMenu task={task} />
      </div>
      <div className="task-details">
        <Button
          variant="ghost"
          size="icon"
          className={`task-check ${task.done ? 'checked' : ''}`}
          disabled={reopenBlocked}
          title={
            reopenBlocked
              ? `Day is full (${MAX_OPEN_TASKS_PER_DAY}/${MAX_OPEN_TASKS_PER_DAY}) — complete or defer a task to reopen`
              : undefined
          }
          aria-label={`${task.done ? 'Reopen' : 'Complete'} ${task.title}`}
          onClick={() => complete(task.id)}
        >
          <Check />
        </Button>
        <QuestBadge
          questId={task.questId}
          onChange={nextQuestId => updateTask(task.id, { questId: nextQuestId })}
        />
        <div className="inline-timer">
          {showTimePill && <span>{formatTime(elapsed)}</span>}
          {!task.done && (
            <Button
              variant="ghost"
              size="icon"
              className="inline-play"
              aria-label={`${active && running ? 'Pause' : 'Start'} ${task.title}`}
              onClick={() => {
                if (active && running) {
                  toggleTimer(task.id);
                } else {
                  startTimer(task.id);
                  navigate({ to: '/focus' });
                }
              }}
            >
              {active && running ? <Pause /> : <Play />}
            </Button>
          )}
        </div>
        {!compact && !task.done && <GripVertical className="task-grip" />}
      </div>
    </article>
  );
}

export function FocusPod({ full = false }: { full?: boolean }) {
  const { tasks, activeId, running, toggleTimer, startTimer, complete, elapsedOf } = useQuest();
  const navigate = useNavigate();
  const active = tasks.find(t => t.id === activeId && !t.done);

  return (
    <section className={`focus-pod ${full ? 'full-pod' : ''}`}>
      <div className="pod-topline">
        <span>
          <span className={`status-dot ${running ? 'running' : ''}`} />
          {running ? 'RUNNING' : 'PAUSED'}
        </span>
        <Sparkles />
      </div>
      <div className="pod-content">
        {active ? (
          <>
            <QuestBadge questId={active.questId} />
            <div className="stopwatch">{formatTime(elapsedOf(active))}</div>
            <h2>{active.title}</h2>
            <div className="pod-controls">
              <Button
                className="pod-play"
                aria-label={running ? 'Pause focus timer' : 'Start focus timer'}
                onClick={() => {
                  if (running) {
                    toggleTimer(active.id);
                  } else {
                    startTimer(active.id);
                    if (!full) navigate({ to: '/focus' });
                  }
                }}
              >
                {running ? <Pause /> : <Play />}
              </Button>
              <Button
                variant="outline"
                className="pod-complete-btn"
                aria-label={`Complete ${active.title}`}
                onClick={() => complete(active.id)}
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

    window.addEventListener('dragover', handleDragOver, { passive: true });
    window.addEventListener('drop', stopTracking);
    window.addEventListener('dragend', stopTracking);
    rafIdRef.current = window.requestAnimationFrame(step);

    return () => {
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', stopTracking);
      window.removeEventListener('dragend', stopTracking);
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
    window.addEventListener('dragend', clearDrag);
    return () => window.removeEventListener('dragend', clearDrag);
  }, [draggingId]);

  const makeCardDragProps = (task: Task, allowDrag = true): CardDragProps => ({
    draggable: allowDrag,
    isDragging: draggingId === task.id,
    dropPosition: dropIndicator?.id === task.id ? dropIndicator.position : null,
    onDragStart: e => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', task.id);
      setDraggingId(task.id);
    },
    onDragOver: e => {
      if (draggingId === task.id) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const rect = e.currentTarget.getBoundingClientRect();
      const position = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
      setDropIndicator(prev =>
        prev?.id === task.id && prev.position === position ? prev : { id: task.id, position },
      );
    },
    onDragLeave: e => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        setDropIndicator(prev => (prev?.id === task.id ? null : prev));
      }
    },
    onDrop: e => {
      e.preventDefault();
      e.stopPropagation();
      const draggedId = e.dataTransfer.getData('text/plain') || draggingId;
      const rect = e.currentTarget.getBoundingClientRect();
      const position = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
      if (draggedId && draggedId !== task.id) {
        moveTaskToTarget(draggedId, task.id, position, promoteTopIfPaused);
      }
      clearDrag();
    },
    onDragEnd: clearDrag,
  });

  return { draggingId, clearDrag, makeCardDragProps };
}

export function HomeView() {
  const { tasks, activeQuests, todayISO, rankDialogOpen, setRankDialogOpen } = useQuest();
  const [filter, setFilter] = useState(false);
  const [quest, setQuest] = useState('all');
  const [doneExpanded, setDoneExpanded] = useState(true);
  const { makeCardDragProps } = useTaskDragAndDrop({ promoteTopIfPaused: true });

  const activeFilterQuest =
    quest === 'all' || activeQuests.some(q => q.id === quest) ? quest : 'all';
  const allTodayPending = tasks.filter(t => !t.done && t.scheduledDate === todayISO);
  const todayRankMap = useMemo(
    () => new Map(allTodayPending.map((t, idx) => [t.id, idx + 1])),
    [allTodayPending],
  );
  const rankedTodayCount = allTodayPending.filter(t => t.rankedOn === todayISO).length;
  const unrankedTodayCount = allTodayPending.length - rankedTodayCount;
  const showNewBadge = rankedTodayCount > 0 && unrankedTodayCount > 0;
  const rankButtonText = showNewBadge
    ? `Rank · ${unrankedTodayCount} new`
    : rankedTodayCount > 0
      ? 'Re-rank'
      : 'Decide #1';

  const todayTasks = tasks.filter(
    t =>
      t.scheduledDate === todayISO &&
      (activeFilterQuest === 'all' || t.questId === activeFilterQuest),
  );
  const pending = todayTasks.filter(t => !t.done);
  const completed = todayTasks.filter(t => t.done);

  return (
    <main className="main-content">
      <div className="page-heading">
        <div>
          <h1 suppressHydrationWarning>{formatLongDate(todayISO)}</h1>
        </div>
        <WorkTracker />
      </div>
      <div className="home-grid">
        <section className="work-queue">
          <div className="section-heading">
            <h2>
              QUEST WORK{' '}
              <span
                className={
                  allTodayPending.length >= MAX_OPEN_TASKS_PER_DAY
                    ? 'cap-pill is-full tabular-nums'
                    : 'cap-pill tabular-nums'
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
                  className={`rank-trigger-btn ${showNewBadge ? 'has-new' : ''}`}
                  onClick={() => setRankDialogOpen(true)}
                >
                  <ArrowUpDown />
                  {rankButtonText}
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                aria-label="Filter quest work"
                className={filter ? 'filter-button selected' : 'filter-button'}
                onClick={() => setFilter(!filter)}
              >
                <Filter />
              </Button>
            </div>
          </div>
          {filter && (
            <select
              className="quest-filter"
              aria-label="Filter by quest"
              value={activeFilterQuest}
              onChange={e => setQuest(e.target.value)}
            >
              <option value="all">All quests</option>
              {activeQuests.map(q => (
                <option key={q.id} value={q.id}>
                  {q.name}
                </option>
              ))}
            </select>
          )}
          <TaskInput scheduledDate={todayISO} />
          <div className="task-list">
            {pending.map(t => (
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
            onClick={() => setDoneExpanded(v => !v)}
          >
            <span>
              <Check /> FLOOR / DONE
            </span>
            <span className="done-heading-meta">
              {completed.length} completed
              <ChevronDown className={`done-chevron ${doneExpanded ? 'expanded' : ''}`} />
            </span>
          </button>
          {doneExpanded && (
            <div className="task-list done-list">
              {completed.map(t => (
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
      <WorkspaceFooter />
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
        <ChevronDown className={`plan-done-chevron ${expanded ? 'expanded' : ''}`} />
      </button>
      {expanded && (
        <ul className="plan-done-list">
          {tasks.map(t => {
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
                  title={quest?.name ?? 'No quest'}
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
  const [dropDay, setDropDay] = useState<string | null | 'backlog'>(null);
  const [dropWeekShift, setDropWeekShift] = useState<-7 | 7 | null>(null);
  const [dockHover, setDockHover] = useState<'backlog' | 'next-week' | null>(null);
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
  const backlog = tasks.filter(t => t.scheduledDate === null);
  const backlogPending = backlog.filter(t => !t.done);
  const backlogDone = backlog.filter(t => t.done);

  const isDrawerExpanded = (key: string) => doneOverrides[key] ?? showAllDone;
  const toggleDrawer = (key: string) =>
    setDoneOverrides(prev => ({ ...prev, [key]: !(prev[key] ?? showAllDone) }));
  const toggleShowAllDone = () => {
    setShowAllDone(v => !v);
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
      onDragOver: e => {
        base.onDragOver(e);
        setDropDay(task.scheduledDate ?? 'backlog');
      },
      onDrop: e => {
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
            className={dropWeekShift === -7 ? 'week-drop-active' : ''}
            onClick={() => setWeekOffset(v => v - 1)}
            onDragOver={e => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              setDropWeekShift(-7);
            }}
            onDragLeave={() => setDropWeekShift(prev => (prev === -7 ? null : prev))}
            onDrop={e => {
              e.preventDefault();
              const draggedId = e.dataTransfer.getData('text/plain') || draggingId;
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
            className={dropWeekShift === 7 ? 'week-drop-active' : ''}
            onClick={() => setWeekOffset(v => v + 1)}
            onDragOver={e => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              setDropWeekShift(7);
            }}
            onDragLeave={() => setDropWeekShift(prev => (prev === 7 ? null : prev))}
            onDrop={e => {
              e.preventDefault();
              const draggedId = e.dataTransfer.getData('text/plain') || draggingId;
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
            className={`plan-show-done-btn ${showAllDone ? 'active' : ''}`}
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
        {weekDays.map(dateISO => {
          const { weekday, dayNumber } = formatPlanDayParts(dateISO);
          const isToday = dateISO === todayISO;
          const isPast = dateISO < todayISO;
          const isColumnDrop = dropDay === dateISO;
          const dayTasks = tasks.filter(t => t.scheduledDate === dateISO);
          const pendingTasks = dayTasks.filter(t => !t.done);
          const doneTasks = dayTasks.filter(t => t.done);
          const dayRoutines = sortRoutinesByTime(
            activeRoutines.filter(
              r => isRoutineScheduledOnDate(r, dateISO) || Boolean(r.logsByDate[dateISO]?.done),
            ),
          );
          const draggedTask = draggingId ? tasks.find(t => t.id === draggingId) : undefined;
          const isDropBlocked =
            isColumnDrop &&
            Boolean(draggedTask) &&
            !draggedTask!.done &&
            !canScheduleOnDate(dateISO, draggedTask!.id);
          return (
            <section
              key={dateISO}
              className={`day-column ${isPast ? 'past-day' : ''} ${isToday ? 'current-day' : ''} ${isColumnDrop && !isDropBlocked ? 'is-drop-target' : ''} ${isDropBlocked ? 'is-drop-blocked' : ''}`}
              onDragOver={e => {
                e.preventDefault();
                const dragged = draggingId ? tasks.find(t => t.id === draggingId) : undefined;
                const blocked =
                  Boolean(dragged) && !dragged!.done && !canScheduleOnDate(dateISO, dragged!.id);
                e.dataTransfer.dropEffect = blocked ? 'none' : 'move';
                setDropDay(dateISO);
              }}
              onDragLeave={e => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setDropDay(prev => (prev === dateISO ? null : prev));
                }
              }}
              onDrop={e => {
                e.preventDefault();
                const draggedId = e.dataTransfer.getData('text/plain') || draggingId;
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
                      className={`day-cap-count tabular-nums ${pendingTasks.length >= MAX_OPEN_TASKS_PER_DAY ? 'is-full' : ''}`}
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
                {pendingTasks.map(t => (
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
                    {dayRoutines.map(r => {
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
                          className={`plan-routine-card ${isDone ? 'is-done' : ''}`}
                          style={questStyle(rQuest)}
                        >
                          <div className="plan-routine-top">
                            <span
                              className={`plan-routine-time tabular-nums ${r.scheduledTime ? 'has-time' : 'is-anytime'}`}
                            >
                              <Clock aria-hidden="true" />
                              {r.scheduledTime ?? 'Anytime'}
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
                              className={`task-check plan-routine-check ${isDone ? 'checked' : ''}`}
                              aria-label={`${isDone ? 'Uncheck' : 'Complete'} recurring task ${r.title} on ${formatShortDateLabel(dateISO)}`}
                              onClick={() => toggleRoutineDone(r.id, dateISO)}
                            >
                              <Check />
                            </button>
                            <button
                              type="button"
                              className="plan-routine-title-btn"
                              title={`Edit ${r.title} (${rQuest?.name ?? 'No category'})`}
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
        className={`backlog ${dropDay === 'backlog' ? 'is-drop-target' : ''}`}
        onDragOver={e => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          setDropDay('backlog');
        }}
        onDragLeave={e => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDropDay(prev => (prev === 'backlog' ? null : prev));
          }
        }}
        onDrop={e => {
          e.preventDefault();
          const draggedId = e.dataTransfer.getData('text/plain') || draggingId;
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
          {backlogPending.map(t => (
            <TaskCard key={t.id} task={t} compact dragProps={makeCardProps(t)} />
          ))}
        </div>
        <PlanCompletedDrawer
          tasks={backlogDone}
          expanded={isDrawerExpanded('backlog')}
          onToggle={() => toggleDrawer('backlog')}
        />
      </section>
      {draggingId !== null && (
        <div className="plan-drop-dock" role="region" aria-label="Quick drop dock">
          <div
            className={`plan-dock-zone ${dockHover === 'backlog' ? 'is-over' : ''}`}
            onDragOver={e => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              setDockHover('backlog');
            }}
            onDragLeave={e => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setDockHover(prev => (prev === 'backlog' ? null : prev));
              }
            }}
            onDrop={e => {
              e.preventDefault();
              e.stopPropagation();
              const draggedId = e.dataTransfer.getData('text/plain') || draggingId;
              if (draggedId) moveTaskToDate(draggedId, null, false);
              resetAllDrag();
            }}
          >
            Drop here → Backlog
          </div>
          <div
            className={`plan-dock-zone ${dockHover === 'next-week' ? 'is-over' : ''}`}
            onDragOver={e => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              setDockHover('next-week');
            }}
            onDragLeave={e => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setDockHover(prev => (prev === 'next-week' ? null : prev));
              }
            }}
            onDrop={e => {
              e.preventDefault();
              e.stopPropagation();
              const draggedId = e.dataTransfer.getData('text/plain') || draggingId;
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
        onOpenChange={open => setRoutineDialog(d => ({ ...d, open }))}
      />
      <WorkspaceFooter />
    </main>
  );
}

export function FocusView() {
  const { tasks, activeId, todayISO, running } = useQuest();
  const next = upNext(tasks, activeId, todayISO);
  const upNextClasses = running
    ? 'up-next zen-upnext-running opacity-0 hover:opacity-100 transition-opacity duration-300'
    : 'up-next zen-upnext-paused opacity-60 hover:opacity-100 transition-opacity duration-300';
  const headingClasses = running
    ? 'focus-page-heading zen-heading-running opacity-0 transition-opacity duration-300'
    : 'focus-page-heading zen-heading-paused opacity-60 transition-opacity duration-300';

  return (
    <main className="focus-page focus-zen-page">
      <div className={headingClasses}>
        <h1>Focus</h1>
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
            {next.map(t => (
              <TaskCard key={t.id} task={t} compact />
            ))}
          </div>
        </section>
      )}
      <div
        className={
          running
            ? 'zen-footer-running opacity-0 hover:opacity-100 transition-opacity duration-300'
            : 'zen-footer-paused opacity-60 hover:opacity-100 transition-opacity duration-300'
        }
      >
        <WorkspaceFooter />
      </div>
    </main>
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
  const [name, setName] = useState('');
  const [color, setColor] = useState<QuestColor>('glacier');

  useEffect(() => {
    if (open) {
      setName(quest?.name ?? '');
      setColor(quest?.color ?? 'glacier');
    }
  }, [open, quest]);

  const submit = () => {
    if (!name.trim()) return;
    if (quest) updateQuest(quest.id, { name: name.trim(), color });
    else addQuest(name, color);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-dialog">
        <DialogHeader>
          <DialogTitle>{quest ? 'Edit quest' : 'New quest'}</DialogTitle>
        </DialogHeader>
        <form
          className="menu-form"
          onSubmit={e => {
            e.preventDefault();
            submit();
          }}
        >
          <label>
            Title
            <input
              autoFocus
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Learn Spanish"
            />
          </label>
          <fieldset>
            <legend>Color</legend>
            <div className="color-dots">
              {questColors.map(c => (
                <button
                  type="button"
                  key={c}
                  aria-label={c}
                  aria-pressed={color === c}
                  className={color === c ? 'color-dot selected' : 'color-dot'}
                  style={{ '--quest-color': `var(--${c})` } as React.CSSProperties}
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
              {quest ? 'Save' : 'Create quest'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function QuestsView() {
  const { tasks, routines, activeRoutines, quests, activeQuests, updateQuest, todayISO } =
    useQuest();
  const [dialog, setDialog] = useState<{ open: boolean; quest?: Quest }>({ open: false });
  const archived = quests.filter(q => q.archived);
  const effortMetrics = useMemo(
    () => computeQuestEffortMetrics(activeQuests, tasks, routines),
    [activeQuests, tasks, routines],
  );

  return (
    <main className="main-content">
      <div className="page-heading">
        <div>
          <h1>Your quests</h1>
        </div>
        <div className="quests-actions">
          <span className="quiet-label">
            {activeQuests.length} {activeQuests.length === 1 ? 'thing' : 'things'} worth showing up
            for
          </span>
          <Button onClick={() => setDialog({ open: true })}>
            <Plus />
            New Quest
          </Button>
        </div>
      </div>
      <TooltipProvider delayDuration={150}>
        <div className="quests-grid">
          {activeQuests.map(quest => {
            const related = tasks.filter(t => t.questId === quest.id);
            const metrics = effortMetrics.get(quest.id) ?? {
              completedSteps: 0,
              completedSeconds: 0,
              sharePercent: 0,
            };
            const completedHoursLabel = formatCompletedHours(metrics.completedSeconds);
            const tooltipText = formatEffortTooltip(metrics.completedSteps, metrics.sharePercent);

            return (
              <section className="quest-overview" style={questStyle(quest)} key={quest.id}>
                <div className="quest-overview-top">
                  <div className="quest-overview-icon">
                    <Layers3 />
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Edit ${quest.name}`}
                    onClick={() => setDialog({ open: true, quest })}
                  >
                    <Pencil />
                  </Button>
                </div>
                <h2>{quest.name}</h2>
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
                    .filter(t => !t.done)
                    .map(t => (
                      <TaskCard key={t.id} task={t} compact />
                    ))}
                  {sortRoutinesByTime(activeRoutines.filter(r => r.questId === quest.id)).map(
                    r => (
                      <div key={r.id} className="quest-routine-row">
                        <Repeat className="routine-kind-icon" aria-hidden="true" />
                        {r.scheduledTime && (
                          <span className="routine-set-time tabular-nums">{r.scheduledTime}</span>
                        )}
                        <span className="quest-routine-title">{r.title}</span>
                        <span className="routine-schedule-chip">
                          {formatRoutineSchedule(r.schedule)}
                        </span>
                        <span className="quest-routine-time tabular-nums">~{r.estimatedMinutes}m</span>
                      </div>
                    ),
                  )}
                  <TaskInput scheduledDate={todayISO} questId={quest.id} variant="quest" />
                </div>
              </section>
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
          {archived.map(q => (
            <div className="archived-row" key={q.id}>
              <span className="quest-badge" style={questStyle(q)}>
                <span className="quest-dot" />
                {q.name}
              </span>
              <Button
                variant="ghost"
                size="sm"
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
        onOpenChange={open => setDialog(d => ({ ...d, open }))}
      />
      <WorkspaceFooter />
    </main>
  );
}

export function WorkspaceFooter() {
  return (
    <footer className="workspace-footer">
      <span>
        <span className="mini-logo" /> Focus
      </span>
    </footer>
  );
}
