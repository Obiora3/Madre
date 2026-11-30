// Task templates: a named, reusable list of tasks. The editor (Settings), and the dialog that adds a
// template's tasks to a project (project page → From template).
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../auth/AuthProvider.jsx";
import { Button, ErrorText, Field, Input, Select, Textarea } from "./ui.jsx";
import { Modal } from "./controls.jsx";
import { toast } from "./toast.jsx";
import { CloseIcon, PlusIcon } from "./icons.jsx";
import { PRIORITIES, byId } from "../lib/constants.js";
import { toISODate } from "../lib/format.js";
import { useAllTasks, useApplyTaskTemplate, useMembers, useProjects, useSaveTaskTemplate } from "../lib/queries.js";

/** Offered when a workspace has no templates yet. */
export const STARTER_TEMPLATES = [
  {
    name: "Social media campaign",
    description: "From brief to performance review, over about three weeks.",
    items: [
      { title: "Brief and strategy", priority: "high", offset_days: 2 },
      { title: "Content calendar", priority: "high", offset_days: 5 },
      { title: "Creative assets", priority: "medium", offset_days: 10 },
      { title: "Client approval", priority: "high", offset_days: 12 },
      { title: "Scheduling and publishing", priority: "medium", offset_days: 14 },
      { title: "Performance review", priority: "low", offset_days: 21 },
    ],
  },
  {
    name: "Media plan",
    description: "Research, plan, approval and booking.",
    items: [
      { title: "Audience and market research", priority: "high", offset_days: 3 },
      { title: "Draft media plan", priority: "high", offset_days: 6 },
      { title: "Internal review", priority: "medium", offset_days: 8 },
      { title: "Client presentation", priority: "high", offset_days: 10 },
      { title: "Book media", priority: "urgent", offset_days: 14 },
      { title: "Post-campaign report", priority: "medium", offset_days: 45 },
    ],
  },
];

const blankItem = () => ({ key: crypto.randomUUID(), title: "", priority: "medium", offset_days: "", description: "" });
const dayText = (n) => (n === null || n === undefined || n === "" ? "No due date" : Number(n) === 0 ? "Due on day 1" : `Due day ${Number(n) + 1}`);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** "6 tasks · over 21 days" */
export function templateSummary(t) {
  const items = t.items ?? [];
  const days = items.map((i) => i.offset_days).filter((d) => d !== null && d !== undefined && d !== "").map(Number);
  return `${plural(items.length, "task")}${days.length ? ` · over ${Math.max(...days) + 1} days` : ""}`;
}

export function TemplateEditor({ open, template, onClose }) {
  const save = useSaveTaskTemplate();
  const projects = useProjects();
  const allTasks = useAllTasks();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [items, setItems] = useState([blankItem()]);
  const [fromProject, setFromProject] = useState("");
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setFromProject("");
    setName(template?.name ?? "");
    setDescription(template?.description ?? "");
    setItems(template?.items?.length ? template.items.map((i) => ({ ...blankItem(), ...i, offset_days: i.offset_days ?? "", key: crypto.randomUUID() })) : [blankItem()]);
  }, [open, template]);

  const setItem = (key, field, value) => setItems((list) => list.map((i) => (i.key === key ? { ...i, [field]: value } : i)));
  const move = (index, by) => setItems((list) => {
    const next = [...list];
    const [it] = next.splice(index, 1);
    next.splice(Math.max(0, Math.min(next.length, index + by)), 0, it);
    return next;
  });

  // Copy a project's tasks in, with due dates turned into "day N" from the project's start.
  function copyFrom(projectId) {
    setFromProject(projectId);
    if (!projectId) return;
    const project = projects.data?.find((p) => p.id === projectId);
    const tasks = (allTasks.data ?? []).filter((t) => t.project_id === projectId)
      .sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.position - b.position);
    if (!tasks.length) { toast("That project has no tasks yet", "error"); return; }
    const dues = tasks.map((t) => t.due_date).filter(Boolean).sort();
    const start = project?.start_date ?? dues[0] ?? null;
    const offset = (due) => (start && due ? Math.max(0, Math.round((Date.parse(due) - Date.parse(start)) / 86_400_000)) : "");
    setItems(tasks.map((t) => ({ ...blankItem(), title: t.title, priority: t.priority, offset_days: offset(t.due_date), description: t.description ?? "" })));
    if (!name.trim()) setName(project?.title ?? "");
    toast(`Copied ${plural(tasks.length, "task")} from ${project?.title}`);
  }

  async function submit(e) {
    e.preventDefault();
    setError(null);
    const clean = items.filter((i) => i.title.trim()).map((i) => ({
      title: i.title.trim(), priority: i.priority,
      offset_days: i.offset_days === "" || i.offset_days === null ? null : Math.max(0, Number(i.offset_days) || 0),
      ...(i.description?.trim() ? { description: i.description.trim() } : {}),
    }));
    if (!clean.length) { setError(new Error("Add at least one task.")); return; }
    try {
      await save.mutateAsync({ ...(template?.id ? { id: template.id } : {}), name: name.trim(), description: description.trim() || null, items: clean });
      toast(template?.id ? "Template saved" : `Template “${name.trim()}” created`);
      onClose();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={template?.id ? "Edit template" : "New task template"}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="template-form" loading={save.isPending} disabled={!name.trim()}>{template?.id ? "Save" : "Create template"}</Button>
        </>
      }
    >
      <form id="template-form" onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} required autoFocus placeholder="e.g. Social media campaign" maxLength={80} /></Field>
          <Field label="Start from a project" hint="Optional. Copies its tasks in.">
            <Select value={fromProject} onChange={(e) => copyFrom(e.target.value)}>
              <option value="">Choose a project…</option>
              {(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Description"><Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What it's for, how long it usually takes" /></Field>

        <div>
          <div className="mb-1.5 flex items-baseline justify-between">
            <span className="text-[11px] font-medium text-muted">Tasks · {items.filter((i) => i.title.trim()).length}</span>
            <span className="text-[11px] text-faint">Due day counts from the start date chosen when it's used</span>
          </div>
          <div className="space-y-1.5">
            {items.map((it, i) => (
              <div key={it.key} className="flex items-center gap-2 rounded-2xl border border-line bg-[var(--card)] p-2">
                <span className="w-5 shrink-0 text-center text-[11px] font-semibold text-faint">{i + 1}</span>
                <Input className="min-w-0 flex-1" value={it.title} onChange={(e) => setItem(it.key, "title", e.target.value)} placeholder="Task title" aria-label={`Task ${i + 1} title`} />
                <Select className="w-28 shrink-0" value={it.priority} onChange={(e) => setItem(it.key, "priority", e.target.value)} aria-label={`Task ${i + 1} priority`}>
                  {PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </Select>
                <label className="flex shrink-0 items-center gap-1 text-[11px] text-muted" title="Due this many days after the start date. Leave empty for no due date.">
                  Day
                  <Input
                    className="w-16"
                    type="number" min={1} max={365}
                    value={it.offset_days === "" || it.offset_days === null ? "" : Number(it.offset_days) + 1}
                    onChange={(e) => setItem(it.key, "offset_days", e.target.value === "" ? "" : Math.max(0, Number(e.target.value) - 1))}
                    placeholder="—"
                    aria-label={`Task ${i + 1} due day`}
                  />
                </label>
                <div className="flex shrink-0 flex-col">
                  <button type="button" className="px-1 text-[10px] leading-none text-muted hover:text-ink disabled:opacity-30" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move task ${i + 1} up`}>▲</button>
                  <button type="button" className="px-1 text-[10px] leading-none text-muted hover:text-ink disabled:opacity-30" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={`Move task ${i + 1} down`}>▼</button>
                </div>
                <button type="button" className="act-btn !size-8 shrink-0" onClick={() => setItems((list) => (list.length > 1 ? list.filter((x) => x.key !== it.key) : [blankItem()]))} aria-label={`Remove task ${i + 1}`}>
                  <CloseIcon className="ic sm" />
                </button>
              </div>
            ))}
          </div>
          <button type="button" className="link mt-2" onClick={() => setItems((list) => [...list, blankItem()])}>+ Add task</button>
        </div>
        <ErrorText error={error} />
      </form>
    </Modal>
  );
}

/** Adds a template's tasks to a project. */
export function ApplyTemplateDialog({ open, project, templates, onClose }) {
  const { me } = useAuth();
  const members = useMembers();
  const apply = useApplyTaskTemplate();
  const [templateId, setTemplateId] = useState("");
  const [startDate, setStartDate] = useState(toISODate(new Date()));
  const [assigneeId, setAssigneeId] = useState("");
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setTemplateId(templates?.[0]?.id ?? "");
    setStartDate(project?.start_date && project.start_date > toISODate(new Date()) ? project.start_date : toISODate(new Date()));
    setAssigneeId("");
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const template = useMemo(() => templates?.find((t) => t.id === templateId), [templates, templateId]);
  const preview = (template?.items ?? []).map((i) => {
    if (i.offset_days === null || i.offset_days === undefined) return { ...i, due: null };
    const [y, m, d] = startDate.split("-").map(Number);
    return { ...i, due: new Date(y, m - 1, d + Number(i.offset_days)) };
  });

  async function submit() {
    setError(null);
    try {
      const rows = await apply.mutateAsync({ template, projectId: project.id, startDate, assigneeId });
      toast(`Added ${plural(rows.length, "task")} from “${template.name}”`);
      onClose();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add tasks from a template"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} loading={apply.isPending} disabled={!template || !startDate}>
            <PlusIcon className="ic xs" />Add {plural(template?.items?.length ?? 0, "task")}
          </Button>
        </>
      }
    >
      {!templates?.length ? (
        <p className="text-muted">No templates yet. Create one in Settings → Task templates.</p>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Template">
              <Select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </Field>
            <Field label="Start date"><Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required /></Field>
            <Field label="Assign all to">
              <Select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                <option value="">Nobody yet</option>
                {(members.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.id === me.id ? "Me" : m.name}</option>)}
              </Select>
            </Field>
          </div>
          {template?.description && <p className="text-xs text-muted">{template.description}</p>}
          <div className="rounded-2xl border border-line">
            {preview.map((i, n) => {
              const p = byId(PRIORITIES, i.priority);
              return (
                <div key={n} className="flex items-center gap-3 border-b border-line px-3.5 py-2 text-sm last:border-b-0">
                  <span className="w-4 text-[11px] font-semibold text-faint">{n + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{i.title}</span>
                  <span className="tag"><i style={{ background: p.color }} />{p.label}</span>
                  <span className="w-24 text-right text-[11px] text-muted">{i.due ? i.due.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "No due date"}</span>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-faint">They're added to “{project?.title}” as To do, after its existing tasks.</p>
          <ErrorText error={error} />
        </div>
      )}
    </Modal>
  );
}

export { dayText };
