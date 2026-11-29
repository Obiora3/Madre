// "Create → Task" from the top bar: a task in any project, from any page.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { Button, Field, Input, Select } from "./ui.jsx";
import { Modal } from "./controls.jsx";
import { toast } from "./toast.jsx";
import { PRIORITIES } from "../lib/constants.js";
import { useCreateTask, useMembers, useProjects } from "../lib/queries.js";

export function CreateTaskDialog({ open, onClose, defaultProjectId }) {
  const { me } = useAuth();
  const navigate = useNavigate();
  const projects = (useProjects().data ?? []).filter((p) => p.status !== "done" && !p.archived_at);
  const members = useMembers().data ?? [];
  const create = useCreateTask();
  const [form, setForm] = useState(null);

  useEffect(() => {
    if (open) setForm({ title: "", project_id: defaultProjectId ?? "", assignee_id: me.id, priority: "medium", due_date: "" });
  }, [open, defaultProjectId, me.id]);

  if (!form) return null;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const projectId = form.project_id || projects[0]?.id;

  async function submit(e) {
    e.preventDefault();
    if (!form.title.trim() || !projectId) return;
    try {
      const row = await create.mutateAsync({
        project_id: projectId, title: form.title.trim(), status: "todo", priority: form.priority,
        assignee_id: form.assignee_id || null, due_date: form.due_date || null,
      });
      toast("Task added");
      onClose();
      navigate(`/projects/${row.project_id}?task=${row.id}`);
    } catch { /* shown as a toast */ }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New task"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="create-task" loading={create.isPending} disabled={!form.title.trim() || !projectId}>Add task</Button>
        </>
      }
    >
      <form id="create-task" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Task"><Input value={form.title} onChange={set("title")} autoFocus required placeholder="What needs doing?" /></Field></div>
        <div className="sm:col-span-2">
          <Field label="Project">
            <Select value={projectId ?? ""} onChange={set("project_id")} required>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Assignee">
          <Select value={form.assignee_id} onChange={set("assignee_id")}>
            <option value="">Unassigned</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.id === me.id ? `${m.name} (you)` : m.name}</option>)}
          </Select>
        </Field>
        <Field label="Due date"><Input type="date" value={form.due_date} onChange={set("due_date")} /></Field>
        <Field label="Priority">
          <Select value={form.priority} onChange={set("priority")}>
            {PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </Select>
        </Field>
      </form>
    </Modal>
  );
}
