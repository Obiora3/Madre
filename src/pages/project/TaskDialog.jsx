import { useEffect, useRef, useState } from "react";
import { Button, Field, Input, Select, Textarea } from "../../components/ui.jsx";
import { ConfirmDialog, Modal } from "../../components/controls.jsx";
import { CommentThread } from "../../components/Comments.jsx";
import { CheckCircleIcon, CircleIcon, CloseIcon, TrashIcon } from "../../components/icons.jsx";
import { toast } from "../../components/toast.jsx";
import { PRIORITIES, TASK_STATUSES } from "../../lib/constants.js";
import { formatDate } from "../../lib/format.js";

const STAGES = TASK_STATUSES.filter((s) => s.id !== "blocked");
const blank = { title: "", description: "", assignee_id: "", status: "todo", priority: "medium", due_date: "", blocked: false, blocked_reason: "" };

/**
 * Full task editor with the task's checklist and comments. `task` null + open = new task.
 * Blocked is a flag with a reason: the task keeps its stage (To do, In progress, In review).
 */
export function TaskDialog({ open, task, members, onClose, onSave, onChecklist, onDelete, saving, deleting, comments = [], commentHandlers }) {
  const [form, setForm] = useState(blank);
  const [confirming, setConfirming] = useState(false);
  // The blocked flag and checklist need the latest database update; before it, Blocked stays a status.
  const hasFlag = Boolean(task && "blocked_from" in task);
  const hasChecklist = Boolean(task && "checklist" in task && onChecklist);

  useEffect(() => {
    if (!open) return;
    setConfirming(false);
    if (!task) { setForm(blank); return; }
    const blocked = task.status === "blocked";
    setForm({
      title: task.title ?? "", description: task.description ?? "", assignee_id: task.assignee_id ?? "",
      priority: task.priority ?? "medium", due_date: task.due_date ?? "",
      status: hasFlag && blocked ? task.blocked_from ?? "in_progress" : task.status,
      blocked: hasFlag && blocked, blocked_reason: task.blocked_reason ?? "",
    });
  }, [open, task?.id]); // only on open or a different task, so ticking a checklist step keeps unsaved edits // eslint-disable-line react-hooks/exhaustive-deps

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  async function submit(e) {
    e.preventDefault();
    const fields = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      assignee_id: form.assignee_id || null,
      due_date: form.due_date || null,
      priority: form.priority,
      status: form.status,
    };
    if (hasFlag) {
      const blocked = form.blocked && form.status !== "done";
      Object.assign(fields, blocked
        ? { status: "blocked", blocked_from: form.status, blocked_reason: form.blocked_reason.trim() || null }
        : { blocked_from: null, blocked_reason: null });
    }
    try {
      await onSave(task ? { id: task.id, ...fields } : fields);
      toast(task ? "Task updated" : "Task added");
      onClose();
    } catch {
      // shown as a toast
    }
  }

  async function remove() {
    try {
      await onDelete(task.id);
      toast("Task deleted");
      onClose();
    } catch {
      setConfirming(false);
    }
  }

  return (
    <>
      <Modal
        open={open && !confirming}
        onClose={onClose}
        title={task ? "Edit task" : "New task"}
        size={task ? "lg" : "md"}
        footer={
          <>
            {task && (
              <Button variant="ghost" onClick={() => setConfirming(true)} className="mr-auto text-danger hover:text-danger">
                <TrashIcon className="size-4" />Delete
              </Button>
            )}
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" form="task-form" loading={saving}>{task ? "Save" : "Add task"}</Button>
          </>
        }
      >
        <form id="task-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="Task">
              <Input value={form.title} onChange={set("title")} required autoFocus={!task} placeholder="What needs doing?" />
            </Field>
          </div>
          <Field label="Assignee">
            <Select value={form.assignee_id} onChange={set("assignee_id")}>
              <option value="">Unassigned</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </Field>
          <Field label="Due date">
            <Input type="date" value={form.due_date} onChange={set("due_date")} />
          </Field>
          <Field label={hasFlag ? "Stage" : "Status"}>
            <Select value={form.status} onChange={set("status")}>
              {(hasFlag ? STAGES : TASK_STATUSES).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </Select>
          </Field>
          <Field label="Priority">
            <Select value={form.priority} onChange={set("priority")}>
              {PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </Select>
          </Field>
          {hasFlag && form.status !== "done" && (
            <div className={`sm:col-span-2 rounded-lg border px-3 py-2.5 ${form.blocked ? "border-danger/50 bg-danger/10" : "border-line"}`}>
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-ink-strong">
                <input type="checkbox" checked={form.blocked} onChange={set("blocked")} className="size-4 accent-[var(--danger)]" />
                Blocked — something is stopping this task
              </label>
              {form.blocked && (
                <Input
                  className="mt-2"
                  value={form.blocked_reason}
                  onChange={set("blocked_reason")}
                  placeholder="What's it waiting on? e.g. client sign-off"
                  aria-label="Why it's blocked"
                />
              )}
              {form.blocked && <p className="mt-1.5 text-xs text-muted">The project owner gets an alert. The card stays in its list with a red Blocked label.</p>}
            </div>
          )}
          <div className="sm:col-span-2">
            <Field label="Notes">
              <Textarea value={form.description} onChange={set("description")} rows={3} placeholder="Details, links, acceptance criteria…" />
            </Field>
          </div>
          {task && (
            <p className="text-xs text-faint sm:col-span-2">
              Created {formatDate(task.created_at, { year: true })}
              {task.completed_at && ` · Completed ${formatDate(task.completed_at, { year: true })}`}
            </p>
          )}
        </form>

        {hasChecklist && <Checklist task={task} onChange={(items) => onChecklist(task.id, items)} />}

        {task && commentHandlers && (
          <section className="mt-5 border-t border-line pt-4">
            <h3 className="mb-3 text-sm font-semibold">
              Comments {comments.length > 0 && <span className="font-normal text-muted">{comments.length}</span>}
            </h3>
            <CommentThread comments={comments} members={members} {...commentHandlers} placeholder="Comment on this task… type @ to mention someone" />
          </section>
        )}
      </Modal>

      <ConfirmDialog
        open={open && confirming}
        onClose={() => setConfirming(false)}
        onConfirm={remove}
        busy={deleting}
        title="Delete task?"
      >
        “{task?.title}” will be permanently deleted.
      </ConfirmDialog>
    </>
  );
}

/** Steps inside a task. Every change saves at once; the card shows "3/5". */
function Checklist({ task, onChange }) {
  const [items, setItems] = useState(() => (Array.isArray(task.checklist) ? task.checklist : []));
  const [text, setText] = useState("");
  const inputRef = useRef(null);
  useEffect(() => { setItems(Array.isArray(task.checklist) ? task.checklist : []); }, [task.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (next) => {
    const prev = items;
    setItems(next);
    Promise.resolve(onChange(next)).catch(() => setItems(prev)); // roll back if the save fails
  };
  const done = items.filter((i) => i.done).length;

  function add(e) {
    e.preventDefault();
    if (!text.trim()) return;
    save([...items, { id: crypto.randomUUID(), text: text.trim(), done: false }]);
    setText("");
    inputRef.current?.focus();
  }

  return (
    <section className="mt-5 border-t border-line pt-4" aria-label="Checklist">
      <div className="mb-2 flex items-center gap-3">
        <h3 className="text-sm font-semibold">Checklist</h3>
        {items.length > 0 && (
          <>
            <span className="text-xs text-muted">{done}/{items.length}</span>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
              <span className="block h-full rounded-full bg-success transition-[width]" style={{ width: `${(done / items.length) * 100}%` }} />
            </span>
          </>
        )}
      </div>
      <ul className="space-y-1">
        {items.map((it) => (
          <li key={it.id} className="group flex items-center gap-2 rounded-md px-1 py-1 hover:bg-surface-2">
            <button
              type="button"
              onClick={() => save(items.map((x) => (x.id === it.id ? { ...x, done: !x.done } : x)))}
              aria-label={it.done ? `Untick "${it.text}"` : `Tick "${it.text}"`}
              className={it.done ? "" : "text-faint hover:text-success"}
            >
              {it.done ? <CheckCircleIcon className="size-4" /> : <CircleIcon className="size-4" />}
            </button>
            <span className={`flex-1 text-sm ${it.done ? "text-muted line-through" : "text-ink-strong"}`}>{it.text}</span>
            <button
              type="button"
              onClick={() => save(items.filter((x) => x.id !== it.id))}
              aria-label={`Remove "${it.text}"`}
              className="rounded p-0.5 text-faint opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-danger"
            >
              <CloseIcon className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="mt-2 flex gap-2">
        <Input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a step" aria-label="New checklist step" className="h-8" />
        <Button type="submit" size="sm" variant="secondary" disabled={!text.trim()}>Add</Button>
      </form>
    </section>
  );
}
