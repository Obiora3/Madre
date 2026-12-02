// Subtasks (tasks.checklist: [{ id, text, done }], shared with v2) and the small badges task cards show.
import { useRef, useState } from "react";
import { Button } from "./ui.jsx";
import { CheckCircleIcon, ChecklistIcon, CircleIcon, CloseIcon, RepeatIcon, TimerIcon } from "./icons.jsx";
import { REPEATS, byId, checklistProgress, formatMinutes } from "../lib/constants.js";

/** Steps inside a task. `onChange(next)` saves (or, for a task not created yet, just keeps them). */
export function Subtasks({ items, onChange }) {
  const [text, setText] = useState("");
  const inputRef = useRef(null);
  const done = items.filter((i) => i.done).length;

  function add(e) {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    onChange([...items, { id: crypto.randomUUID(), text: value, done: false }]);
    setText("");
    inputRef.current?.focus();
  }

  return (
    <section className="mt-5 border-t border-line pt-4" aria-label="Subtasks">
      <div className="mb-2 flex items-center gap-3">
        <h3 className="text-sm font-semibold">Subtasks</h3>
        {items.length > 0 && (
          <>
            <span className="text-xs text-muted">{done}/{items.length}</span>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
              <span className="block h-full rounded-full bg-success transition-[width]" style={{ width: `${(done / items.length) * 100}%` }} />
            </span>
          </>
        )}
      </div>
      {items.length > 0 && (
        <ul className="space-y-0.5">
          {items.map((it) => (
            <li key={it.id} className="group flex items-center gap-2 rounded-md px-1 py-1 hover:bg-surface-2">
              <button
                type="button"
                onClick={() => onChange(items.map((x) => (x.id === it.id ? { ...x, done: !x.done } : x)))}
                aria-label={it.done ? `Untick "${it.text}"` : `Tick "${it.text}"`}
                aria-pressed={it.done}
                className={it.done ? "text-success" : "text-faint hover:text-success"}
              >
                {it.done ? <CheckCircleIcon className="size-[18px]" /> : <CircleIcon className="size-[18px]" />}
              </button>
              <span className={`flex-1 text-sm ${it.done ? "text-muted line-through" : ""}`}>{it.text}</span>
              <button
                type="button"
                onClick={() => onChange(items.filter((x) => x.id !== it.id))}
                aria-label={`Remove "${it.text}"`}
                className="rounded p-0.5 text-faint opacity-0 transition hover:text-danger focus:opacity-100 group-hover:opacity-100"
              >
                <CloseIcon className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="mt-2 flex gap-2">
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add a step, e.g. Draft captions"
          aria-label="New subtask"
          className="p-input h-9"
        />
        <Button type="submit" size="sm" variant="secondary" disabled={!text.trim()}>Add</Button>
      </form>
    </section>
  );
}

/** "2/4" for subtasks and "Weekly" for a repeating task, shown on task rows and cards. */
export function TaskBadges({ task }) {
  const { done, total } = checklistProgress(task);
  const repeat = task?.recurrence ? byId(REPEATS, task.recurrence) : null;
  const estimate = task?.estimate_minutes;
  if (!total && !repeat && !estimate) return null;
  return (
    <>
      {total > 0 && (
        <span
          className={`inline-flex shrink-0 items-center gap-0.5 text-xs ${done === total ? "text-success" : "text-muted"}`}
          title={`${done} of ${total} subtasks done`}
        >
          <ChecklistIcon className="size-3.5" />{done}/{total}
        </span>
      )}
      {estimate > 0 && (
        <span className="inline-flex shrink-0 items-center gap-0.5 text-xs text-muted" title={`Estimate: ${formatMinutes(estimate)}`}>
          <TimerIcon className="size-3.5" />{formatMinutes(estimate)}
        </span>
      )}
      {repeat && (
        <span className="inline-flex shrink-0 items-center gap-0.5 text-xs text-muted" title={`Repeats: ${repeat.label.toLowerCase()}`}>
          <RepeatIcon className="size-3.5" />{repeat.short}
        </span>
      )}
    </>
  );
}
