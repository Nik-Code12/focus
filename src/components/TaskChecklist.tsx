import { useState, type MouseEvent } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { useQuest } from '@/components/quest-state';
import { checklistProgress, type Task } from '@/lib/quest-model';

/** Tiny frosted SVG progress ring pill shown on TaskCard. */
export function ChecklistPill({
  task,
  expanded,
  onToggle,
}: {
  task: Task;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { done, total } = checklistProgress(task);
  const pct = total > 0 ? done / total : 0;
  const r = 5.5;
  const c = 2 * Math.PI * r;
  const allDone = total > 0 && done === total;

  return (
    <button
      type="button"
      className={`checklist-pill ${allDone ? 'is-complete' : ''} ${total === 0 ? 'is-empty' : ''} ${expanded ? 'is-open' : ''}`}
      aria-expanded={expanded}
      aria-label={
        total > 0
          ? `${done} of ${total} sub-steps done. Toggle checklist`
          : `Add sub-steps to ${task.title}`
      }
      title={total > 0 ? `${done}/${total} steps` : 'Add mini checklist'}
      onClick={e => {
        e.stopPropagation();
        onToggle();
      }}
    >
      <svg className="checklist-ring" viewBox="0 0 14 14" aria-hidden="true">
        <circle className="checklist-ring-bg" cx="7" cy="7" r={r} />
        {total > 0 && (
          <circle
            className="checklist-ring-fill"
            cx="7"
            cy="7"
            r={r}
            strokeDasharray={c}
            strokeDashoffset={c * (1 - pct)}
          />
        )}
      </svg>
      <span className="tabular-nums">{total > 0 ? `${done}/${total}` : '+ Steps'}</span>
    </button>
  );
}

/** Inline mini checklist used inside expanded TaskCards and inside the Focus Pod. */
export function TaskChecklist({
  task,
  mode = 'card',
}: {
  task: Task;
  mode?: 'card' | 'focus';
}) {
  const { addChecklistItem, toggleChecklistItem, removeChecklistItem, renameChecklistItem, questOf } =
    useQuest();
  const [draft, setDraft] = useState('');
  // The step being renamed (double-click its title) and the text typed so far.
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);

  const finishRename = () => {
    if (!editing) return;
    const item = items.find(i => i.id === editing.id);
    // An emptied title removes the step, as the store does for any blank rename.
    if (item && editing.title.trim() !== item.title) {
      renameChecklistItem(task.id, editing.id, editing.title);
    }
    setEditing(null);
  };
  const items = task.checklist ?? [];
  const quest = questOf(task.questId);
  const { done, total } = checklistProgress(task);

  const submit = () => {
    const clean = draft.trim();
    if (!clean) return;
    addChecklistItem(task.id, clean);
    setDraft('');
  };

  const handleToggle = (itemId: string, e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    toggleChecklistItem(task.id, itemId, {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    });
  };

  return (
    <div
      className={`task-checklist mode-${mode}`}
      style={{ '--quest-color': `var(--${quest?.color ?? 'glacier'})` } as React.CSSProperties}
      onClick={e => e.stopPropagation()}
    >
      {mode === 'focus' && total > 0 && (
        <div className="focus-checklist-header">
          <span>Sub-steps</span>
          <span className="tabular-nums">
            {done}/{total}
          </span>
        </div>
      )}
      {items.length > 0 && (
        <ul className="checklist-items">
          {items.map(item => (
            <li key={item.id} className={`checklist-item ${item.done ? 'is-done' : ''}`}>
              <button
                type="button"
                className={`checklist-check ${item.done ? 'checked' : ''}`}
                aria-label={`${item.done ? 'Uncheck' : 'Complete'} sub-step ${item.title}`}
                aria-pressed={item.done}
                onClick={e => handleToggle(item.id, e)}
              >
                <Check />
              </button>
              {editing?.id === item.id ? (
                <input
                  type="text"
                  className="checklist-item-edit"
                  value={editing.title}
                  aria-label={`Rename sub-step ${item.title}`}
                  autoFocus
                  onChange={e => setEditing({ id: item.id, title: e.target.value })}
                  onBlur={finishRename}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      finishRename();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setEditing(null);
                    }
                  }}
                />
              ) : (
                <span
                  className="checklist-item-title"
                  title={task.done ? undefined : 'Double-click to rename'}
                  onDoubleClick={
                    task.done ? undefined : () => setEditing({ id: item.id, title: item.title })
                  }
                >
                  {item.title}
                </span>
              )}
              {!task.done && (
                <button
                  type="button"
                  className="checklist-remove"
                  aria-label={`Remove sub-step ${item.title}`}
                  onClick={() => removeChecklistItem(task.id, item.id)}
                >
                  <X />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!task.done && (
        <div className="checklist-add-row">
          <Plus aria-hidden="true" />
          <input
            type="text"
            value={draft}
            aria-label={`Add sub-step to ${task.title}`}
            placeholder={items.length === 0 ? 'Add a sub-step...' : 'Add another step...'}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submit();
              } else if (
                e.key === 'Backspace' &&
                !e.repeat &&
                draft === '' &&
                items.length > 0
              ) {
                // Only a fresh press removes the last step: holding Backspace to clear the
                // draft must not keep deleting steps once the field is empty.
                const last = items[items.length - 1];
                if (last) removeChecklistItem(task.id, last.id);
              }
            }}
          />
          {draft.trim() && (
            <button type="button" className="checklist-add-btn" onClick={submit}>
              Add
            </button>
          )}
        </div>
      )}
    </div>
  );
}
