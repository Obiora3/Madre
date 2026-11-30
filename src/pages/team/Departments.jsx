// Team → Departments: a card per department with its lead, people, workload and output, plus the
// editor admins use to create departments and place people in them.
import { useEffect, useState } from "react";
import { Avatar, Button, ErrorText, Field, Input, Select, Textarea } from "../../components/ui.jsx";
import { Modal } from "../../components/controls.jsx";
import { toast } from "../../components/toast.jsx";
import { LayersIcon, PencilIcon, PlusIcon, UsersIcon } from "../../components/icons.jsx";
import { DEFAULT_CAPACITY, useDeleteDepartment, useSaveDepartment, useSetMemberDepartments, workloadHours } from "../../lib/queries.js";

export const DEPARTMENT_COLORS = ["#3b82f6", "#8b5cf6", "#ec4899", "#f97316", "#eab308", "#22c55e", "#14b8a6", "#64748b"];
const plural = (n, w) => (w === "person" ? `${n} ${n === 1 ? "person" : "people"}` : `${n} ${w}${n === 1 ? "" : "s"}`);

/**
 * departments: rows; deptOf: { memberId: departmentId }; statsFor(member) → memberStats.
 * onViewPeople(departmentId | "none") switches to People filtered; onOpenMember(member) opens their details.
 */
export function DepartmentsTab({ departments, deptOf, members, tasks, capacities, statsFor, isAdmin, onViewPeople, onOpenMember }) {
  const [editing, setEditing] = useState(null); // department, or {} for new
  const unassigned = members.filter((m) => !deptOf[m.id]);

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">
          {departments.length ? `${plural(departments.length, "department")} · ${members.length - unassigned.length} of ${plural(members.length, "person")} placed` : "Group your people into departments to see each team's workload and output."}
        </p>
        {isAdmin && <Button size="sm" onClick={() => setEditing({})}><PlusIcon className="ic xs" />New department</Button>}
      </div>

      {!departments.length ? (
        <div className="card glass flex flex-col items-center gap-2 py-10 text-center">
          <span className="sq !size-11" style={{ background: "#6366f1" }}><LayersIcon /></span>
          <div className="text-sm font-semibold">No departments yet</div>
          <p className="max-w-sm text-xs text-muted">{isAdmin ? "Create one for each team (Creative, Media Planning, Strategy…) and choose who's in it." : "An admin can create departments and place people in them."}</p>
          {isAdmin && <Button size="sm" className="mt-1" onClick={() => setEditing({})}><PlusIcon className="ic xs" />New department</Button>}
        </div>
      ) : (
        <div className="cards-grid">
          {departments.map((d) => (
            <DepartmentCard
              key={d.id}
              department={d}
              people={members.filter((m) => deptOf[m.id] === d.id)}
              lead={members.find((m) => m.id === d.lead_id)}
              tasks={tasks}
              capacities={capacities}
              statsFor={statsFor}
              isAdmin={isAdmin}
              onEdit={() => setEditing(d)}
              onViewPeople={() => onViewPeople(d.id)}
              onOpenMember={onOpenMember}
            />
          ))}
          {unassigned.length > 0 && (
            <DepartmentCard
              department={{ id: "none", name: "No department", color: "#a1a6ae", description: isAdmin ? "Edit a department to place these people." : null }}
              people={unassigned}
              tasks={tasks}
              capacities={capacities}
              statsFor={statsFor}
              onViewPeople={() => onViewPeople("none")}
              onOpenMember={onOpenMember}
            />
          )}
        </div>
      )}

      <DepartmentEditor
        open={Boolean(editing)}
        department={editing?.id ? editing : null}
        departments={departments}
        members={members}
        deptOf={deptOf}
        onClose={() => setEditing(null)}
      />
    </>
  );
}

function DepartmentCard({ department: d, people, lead, tasks, capacities, statsFor, isAdmin, onEdit, onViewPeople, onOpenMember }) {
  const stats = people.map((m) => ({ m, s: statsFor(m), h: workloadHours(tasks, m.id), cap: capacities?.[m.id] ?? DEFAULT_CAPACITY }));
  const open = stats.reduce((n, x) => n + x.s.open.length, 0);
  const late = stats.reduce((n, x) => n + x.s.overdue, 0);
  const doneWeek = stats.reduce((n, x) => n + x.s.doneThisWeek, 0);
  const done30 = stats.reduce((n, x) => n + x.s.done30, 0);
  const projects = new Set(stats.flatMap((x) => x.s.activeProjects.map((p) => p.id))).size;
  const hours = stats.reduce((n, x) => n + x.h, 0);
  const cap = stats.reduce((n, x) => n + x.cap, 0);
  const pct = cap ? Math.min(100, Math.round((hours / cap) * 100)) : 0;
  const barColor = pct > 90 ? "var(--red)" : pct > 70 ? "var(--orange)" : d.color;
  const busiest = [...stats].sort((a, b) => b.h - a.h).slice(0, 4);

  return (
    <section className="card glass flex flex-col overflow-hidden">
      <span className="absolute inset-x-0 top-0 h-1" style={{ background: d.color }} aria-hidden="true" />
      <div className="mb-3 flex items-start gap-3">
        <span className="sq !size-10" style={{ background: d.color }}><UsersIcon /></span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[15px] font-semibold">{d.name}</h3>
          <div className="mt-0.5 truncate text-xs text-muted">
            {lead ? <>Lead · <b className="font-semibold text-ink">{lead.name}</b></> : plural(people.length, "person")}
          </div>
        </div>
        {isAdmin && onEdit && (
          <button className="act-btn !size-8 shrink-0" onClick={onEdit} aria-label={`Edit ${d.name}`} title="Edit department"><PencilIcon className="ic sm" /></button>
        )}
      </div>
      {d.description && <p className="-mt-1 mb-3 text-xs text-muted">{d.description}</p>}

      <div className="grid grid-cols-2 gap-2">
        <div className="stat !min-w-0"><div className="k">People</div><div className="v" style={{ color: d.color }}>{people.length}</div></div>
        <div className="stat !min-w-0"><div className="k">Active projects</div><div className="v" style={{ color: "var(--accent)" }}>{projects}</div></div>
        <div className="stat !min-w-0"><div className="k">Open tasks</div><div className="v">{open}{late > 0 && <small style={{ color: "var(--red)" }}> · {late} late</small>}</div></div>
        <div className="stat !min-w-0"><div className="k">Done this week</div><div className="v" style={{ color: "var(--green)" }}>{doneWeek}<small> · {done30} in 30d</small></div></div>
      </div>

      <div className="kv mt-3.5"><span>Team capacity · {hours}h of {cap}h</span><b style={{ color: barColor }}>{pct}%</b></div>
      <div className="pbar"><b style={{ width: `${pct}%`, background: barColor }} /></div>

      <div className="mt-3 mb-1 text-[11px] font-semibold text-muted">People</div>
      <div className="flex-1">
        {busiest.map(({ m, s, h, cap: c }) => {
          const p = c ? Math.min(100, Math.round((h / c) * 100)) : 0;
          return (
            <button key={m.id} className="flex w-full items-center gap-2.5 border-b border-line py-1.5 text-left last:border-b-0 hover:opacity-80" onClick={() => onOpenMember(m)}>
              <Avatar name={m.name} src={m.avatar_url} size={24} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">{m.name}</span>
                <span className="block truncate text-[11px] text-muted">{plural(s.open.length, "open task")}{s.overdue ? ` · ${s.overdue} late` : ""}</span>
              </span>
              <span className="w-10 text-right text-[11px] font-semibold" style={{ color: p > 90 ? "var(--red)" : p > 70 ? "var(--orange)" : "var(--muted)" }}>{p}%</span>
            </button>
          );
        })}
        {people.length > busiest.length && <div className="mt-1 text-xs text-muted">+{people.length - busiest.length} more</div>}
        {!people.length && <div className="empty">Nobody here yet</div>}
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
        <div className="flex -space-x-1.5">
          {people.slice(0, 6).map((m) => <span key={m.id} className="rounded-full ring-2 ring-[var(--solid)]"><Avatar name={m.name} src={m.avatar_url} size={22} /></span>)}
        </div>
        <button className="btn sm shrink-0" onClick={onViewPeople} disabled={!people.length}>View people →</button>
      </div>
    </section>
  );
}

export function DepartmentEditor({ open, department, departments, members, deptOf, onClose }) {
  const save = useSaveDepartment();
  const remove = useDeleteDepartment();
  const place = useSetMemberDepartments();
  const [form, setForm] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirming(false);
    setForm({
      name: department?.name ?? "",
      color: department?.color ?? DEPARTMENT_COLORS[departments.length % DEPARTMENT_COLORS.length],
      description: department?.description ?? "",
      lead_id: department?.lead_id ?? "",
      people: department ? members.filter((m) => deptOf[m.id] === department.id).map((m) => m.id) : [],
    });
  }, [open, department]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!form) return null;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggle = (id) => setForm((f) => ({ ...f, people: f.people.includes(id) ? f.people.filter((x) => x !== id) : [...f.people, id] }));
  const nameOf = (id) => departments.find((d) => d.id === id)?.name;

  async function submit(e) {
    e.preventDefault();
    setError(null);
    try {
      const saved = await save.mutateAsync({
        ...(department ? { id: department.id } : {}),
        name: form.name.trim(), color: form.color, description: form.description.trim() || null,
        lead_id: form.lead_id || null,
      });
      // A lead belongs to their department.
      const people = form.lead_id && !form.people.includes(form.lead_id) ? [...form.people, form.lead_id] : form.people;
      const before = members.filter((m) => deptOf[m.id] === saved.id).map((m) => m.id);
      const changes = [
        ...people.filter((id) => deptOf[id] !== saved.id).map((id) => ({ memberId: id, departmentId: saved.id })),
        ...before.filter((id) => !people.includes(id)).map((id) => ({ memberId: id, departmentId: null })),
      ];
      if (changes.length) await place.mutateAsync(changes);
      toast(department ? `${saved.name} updated` : `${saved.name} created · ${plural(people.length, "person")}`);
      onClose();
    } catch (err) {
      setError(/departments_workspace_name_key|duplicate/i.test(err.message) ? new Error("There's already a department with that name.") : err);
    }
  }

  async function doDelete() {
    try {
      await remove.mutateAsync(department.id);
      toast(`${department.name} deleted · its people are now unassigned`);
      onClose();
    } catch (err) {
      setError(err);
      setConfirming(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={confirming ? `Delete ${department?.name}?` : department ? "Edit department" : "New department"}
      footer={confirming ? (
        <>
          <Button variant="secondary" onClick={() => setConfirming(false)}>Cancel</Button>
          <Button variant="danger" onClick={doDelete} loading={remove.isPending}>Delete department</Button>
        </>
      ) : (
        <>
          {department && <Button variant="ghost" className="mr-auto text-danger" onClick={() => setConfirming(true)}>Delete</Button>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="department-form" loading={save.isPending || place.isPending} disabled={!form.name.trim()}>{department ? "Save" : "Create department"}</Button>
        </>
      )}
    >
      {confirming ? (
        <p className="text-muted">The department is removed and its {plural(form.people.length, "person")} become unassigned. Their tasks and projects aren't touched.</p>
      ) : (
        <form id="department-form" onSubmit={submit} className="space-y-3">
          <Field label="Name"><Input value={form.name} onChange={set("name")} required autoFocus maxLength={60} placeholder="e.g. Media Planning" /></Field>
          <div>
            <span className="mb-1.5 block text-[11px] font-medium text-muted">Colour</span>
            <div className="flex flex-wrap gap-2">
              {DEPARTMENT_COLORS.map((c) => (
                <button
                  type="button" key={c} onClick={() => setForm((f) => ({ ...f, color: c }))} aria-label={`Colour ${c}`} aria-pressed={form.color === c}
                  className="size-7 rounded-full transition"
                  style={{ background: c, boxShadow: form.color === c ? `0 0 0 2px var(--solid), 0 0 0 4px ${c}` : "none" }}
                />
              ))}
            </div>
          </div>
          <Field label="Description"><Textarea rows={2} value={form.description} onChange={set("description")} placeholder="What this team looks after" /></Field>
          <Field label="Lead">
            <Select value={form.lead_id} onChange={set("lead_id")}>
              <option value="">No lead</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </Field>
          <div>
            <span className="mb-1.5 block text-[11px] font-medium text-muted">People · {form.people.length}</span>
            <div className="flex flex-wrap gap-2">
              {members.map((m) => {
                const elsewhere = deptOf[m.id] && deptOf[m.id] !== department?.id ? nameOf(deptOf[m.id]) : null;
                const on = form.people.includes(m.id);
                return (
                  <button type="button" key={m.id} className={`fsel ${on ? "on" : ""}`} aria-pressed={on} onClick={() => toggle(m.id)} title={elsewhere && !on ? `Now in ${elsewhere}; choosing moves them here` : undefined}>
                    {m.name}{elsewhere && !on && <span className="ml-1 text-[10px] opacity-60">· {elsewhere}</span>}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-[11px] text-faint">Each person is in one department; choosing someone from another department moves them here.</p>
          </div>
          <ErrorText error={error} />
        </form>
      )}
    </Modal>
  );
}
