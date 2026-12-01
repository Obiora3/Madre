import { useEffect, useState } from "react";
import { Button, Field, Input, Select, Textarea } from "../../components/ui.jsx";
import { ConfirmDialog, Modal } from "../../components/controls.jsx";
import { CommentThread } from "../../components/Comments.jsx";
import { TrashIcon } from "../../components/icons.jsx";
import { toast } from "../../components/toast.jsx";
import { toastTrashed } from "../../components/trashToast.js";
import { useQueryClient } from "@tanstack/react-query";
import { PRIORITIES, TASK_STATUSES } from "../../lib/constants.js";
import { formatDate } from "../../lib/format.js";

const blank = { title: "", description: "", assignee_id: "", status: "todo", priority: "medium", due_date: "", project_id: "" };

/**
 * Full task editor with the task's comments. `task` null + open = new task.
 * Pass `projects` to show a Project field (the Tasks page works across projects);
 * `defaults` pre-fills a new task (e.g. the column's status).
 */
export function TaskDialog({ open, task, members, projects, defaults, onClose, onSave, onDelete, saving, deleting, comments = [], commentHandlers }) {
  const [form, setForm] = useState(blank);
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!open) return;
    setConfirming(false);
    setForm(task ? Object.fromEntries(Object.keys(blank).map((k) => [k, task[k] ?? ""])) : { ...blank, ...defaults });
  }, [open, task]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    const fields = {
      ...form,
      title: form.title.trim(),
      description: form.description.trim() || null,
      assignee_id: form.assignee_id || null,
      due_date: form.due_date || null,
    };
    // A task's project is chosen when it is created; moving it would strand its comments.
    if (projects && !task) { if (!fields.project_id) return; } else delete fields.project_id;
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
      const result = await onDelete(task.id);
      toastTrashed(queryClient, "task", task.id, result, "Task");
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
          {projects && !task && (
            <div className="sm:col-span-2">
              <Field label="Project">
                <Select value={form.project_id} onChange={set("project_id")} required>
                  <option value="" disabled>Choose a project</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </Select>
              </Field>
            </div>
          )}
          <Field label="Assignee">
            <Select value={form.assignee_id} onChange={set("assignee_id")}>
              <option value="">Unassigned</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </Field>
          <Field label="Due date">
            <Input type="date" value={form.due_date} onChange={set("due_date")} />
          </Field>
          <Field label="Status">
            <Select value={form.status} onChange={set("status")}>
              {TASK_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </Select>
          </Field>
          <Field label="Priority">
            <Select value={form.priority} onChange={set("priority")}>
              {PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Notes">
              <Textarea value={form.description} onChange={set("description")} rows={4} placeholder="Details, links, acceptance criteria…" />
            </Field>
          </div>
          {task && (
            <p className="text-xs text-faint sm:col-span-2">
              Created {formatDate(task.created_at, { year: true })}
              {task.completed_at && ` · Completed ${formatDate(task.completed_at, { year: true })}`}
            </p>
          )}
        </form>
        {task && commentHandlers && (
          <section className="mt-5 border-t border-line pt-4">
            <h3 className="mb-3 text-sm font-semibold">
              Comments {comments.length > 0 && <span className="font-normal text-muted">{comments.length}</span>}
            </h3>
            <CommentThread comments={comments} members={members} {...commentHandlers} placeholder="Comment on this task…" />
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
        “{task?.title}” will move to the Trash. You can restore it for 30 days.
      </ConfirmDialog>
    </>
  );
}
