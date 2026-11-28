import { useEffect, useState } from "react";
import { Button, ErrorText, Field, Input, Select, Textarea } from "../../components/ui.jsx";
import { Modal } from "../../components/controls.jsx";
import { toast } from "../../components/toast.jsx";
import { PRIORITIES, PROJECT_STATUSES } from "../../lib/constants.js";
import { useClients, useMembers, useSaveProject } from "../../lib/queries.js";
import { useAuth } from "../../auth/AuthProvider.jsx";

const empty = (meId) => ({
  title: "", description: "", client_id: "", owner_id: meId ?? "", status: "active", priority: "medium",
  start_date: "", due_date: "", budget: "",
});

/** Create a project (no `project`) or edit one. Calls onSaved(row) after saving. */
export function ProjectForm({ open, onClose, project, onSaved, defaults }) {
  const { me } = useAuth();
  const members = useMembers();
  const clients = useClients();
  const save = useSaveProject();
  const [form, setForm] = useState(empty(me?.id));
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm(
      project
        ? Object.fromEntries(Object.keys(empty()).map((k) => [k, project[k] ?? ""]))
        : { ...empty(me?.id), ...defaults },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- defaults only matter when the form opens
  }, [open, project, me?.id]);

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    if (form.start_date && form.due_date && form.due_date < form.start_date) {
      setError(new Error("The due date can't be before the start date."));
      return;
    }
    const fields = {
      ...form,
      title: form.title.trim(),
      description: form.description.trim() || null,
      client_id: form.client_id || null,
      owner_id: form.owner_id || null,
      start_date: form.start_date || null,
      due_date: form.due_date || null,
      budget: form.budget === "" ? null : Number(form.budget),
    };
    try {
      const row = await save.mutateAsync(project ? { id: project.id, ...fields } : fields);
      toast(project ? "Project updated" : "Project created");
      onClose();
      onSaved?.(row);
    } catch {
      // The save error is shown as a toast (see main.jsx); keep the form open.
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={project ? "Edit project" : "New project"}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="project-form" loading={save.isPending}>
            {project ? "Save changes" : "Create project"}
          </Button>
        </>
      }
    >
      <form id="project-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Project name">
            <Input value={form.title} onChange={set("title")} required autoFocus placeholder="e.g. Jollof Fest Campaign" />
          </Field>
        </div>
        <Field label="Client">
          <Select value={form.client_id} onChange={set("client_id")}>
            <option value="">No client</option>
            {clients.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Owner">
          <Select value={form.owner_id} onChange={set("owner_id")}>
            <option value="">No owner</option>
            {members.data?.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
        </Field>
        <Field label="Status">
          <Select value={form.status} onChange={set("status")}>
            {PROJECT_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
        </Field>
        <Field label="Priority">
          <Select value={form.priority} onChange={set("priority")}>
            {PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </Select>
        </Field>
        <Field label="Start date">
          <Input type="date" value={form.start_date} onChange={set("start_date")} />
        </Field>
        <Field label="Due date">
          <Input type="date" value={form.due_date} onChange={set("due_date")} />
        </Field>
        <Field label="Budget (₦)" hint="Optional">
          <Input type="number" min="0" step="any" inputMode="decimal" value={form.budget} onChange={set("budget")} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Description">
            <Textarea value={form.description} onChange={set("description")} rows={3} placeholder="What is this project about?" />
          </Field>
        </div>
        {error && <div className="sm:col-span-2"><ErrorText error={error} /></div>}
      </form>
    </Modal>
  );
}
