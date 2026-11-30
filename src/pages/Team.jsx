// Team: a card per person with their projects, open and completed tasks, workload against weekly
// capacity and current work; "View details" opens their projects and completed tasks.
// Below: invite code, roles and workspace name.
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { LayersIcon, UserIcon } from "../components/icons.jsx";
import { DepartmentsTab } from "./team/Departments.jsx";
import { useAuth } from "../auth/AuthProvider.jsx";
import { Avatar, Button, Card, Field, Input, PageHeader, Spinner } from "../components/ui.jsx";
import { toast } from "../components/toast.jsx";
import { Tag, dueLabel } from "../components/pane.jsx";
import { TASK_STATUSES, byId, projectColor } from "../lib/constants.js";
import {
  DEFAULT_CAPACITY, useAllTasks, useCapacities, useDepartments, useLookup, useMemberDepartments, useMembers, useProjects,
  useSetCapacity, useTeamFocus, useUpdateWorkspace, workloadHours,
} from "../lib/queries.js";
import { TeamSettings } from "./settings/TeamSettings.jsx";
import { MemberDetails } from "./team/MemberDetails.jsx";
import { hoursText, memberStats } from "./team/memberStats.js";

const monthAgo = () => new Date(Date.now() - 31 * 86_400_000).toISOString();

export function Team() {
  const { workspace, isAdmin, me } = useAuth();
  const members = useMembers();
  const tasks = useAllTasks();
  const capacities = useCapacities();
  const projects = useProjects();
  const projectsById = useLookup(projects);
  const [since] = useState(monthAgo);
  const focus = useTeamFocus(since);
  const [viewing, setViewing] = useState(null); // { member, tab }
  const statsFor = (m) => memberStats(m, { tasks: tasks.data ?? [], projects: projects.data ?? [], focus: focus.data ?? [] });
  const setCapacity = useSetCapacity();
  const navigate = useNavigate();
  const all = tasks.data ?? [];
  const departments = useDepartments();
  const memberDepts = useMemberDepartments();
  const hasDepartments = departments.data !== null && memberDepts.data !== null && !departments.isPending;
  const deptOf = memberDepts.data ?? {};
  const deptById = new Map((departments.data ?? []).map((d) => [d.id, d]));
  const [params, setParams] = useSearchParams();
  const tab = hasDepartments && params.get("tab") === "departments" ? "departments" : "people";
  const deptFilter = params.get("dept") ?? "";
  const setTab = (t, dept = "") => setParams(() => {
    const next = new URLSearchParams();
    if (t === "departments") next.set("tab", t);
    if (dept) next.set("dept", dept);
    return next;
  }, { replace: true });
  const people = (members.data ?? []).filter((m) => !deptFilter || (deptFilter === "none" ? !deptOf[m.id] : deptOf[m.id] === deptFilter));

  async function changeCapacity(m, hours) {
    try {
      await setCapacity.mutateAsync({ memberId: m.id, hours });
      toast(`${m.name.split(" ")[0]}: ${hours}h a week`);
    } catch (err) {
      toast(/set_member_capacity|function/i.test(err.message)
        ? "Capacity needs the V3 phase-3 database update"
        : `Couldn't save: ${err.message}`, "error");
    }
  }

  return (
    <>
      <PageHeader title="Team" subtitle={`${members.data?.length ?? "…"} people · who is working on what`} />

      {hasDepartments && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="seg">
            <button className={tab === "people" ? "on" : ""} onClick={() => setTab("people")}><UserIcon className="ic sm" />People ({members.data?.length ?? 0})</button>
            <button className={tab === "departments" ? "on" : ""} onClick={() => setTab("departments")}><LayersIcon className="ic sm" />Departments ({departments.data?.length ?? 0})</button>
          </div>
          {tab === "people" && (departments.data?.length ?? 0) > 0 && (
            <select className="seg !h-9 px-3 text-xs" value={deptFilter} onChange={(e) => setTab("people", e.target.value)} aria-label="Filter by department">
              <option value="">All departments</option>
              {departments.data.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              <option value="none">No department</option>
            </select>
          )}
        </div>
      )}

      {members.isPending || tasks.isPending || projects.isPending ? (
        <div className="flex justify-center py-16 text-muted"><Spinner /></div>
      ) : tab === "departments" ? (
        <DepartmentsTab
          departments={departments.data ?? []}
          deptOf={deptOf}
          members={members.data ?? []}
          tasks={all}
          capacities={capacities.data}
          statsFor={statsFor}
          isAdmin={isAdmin}
          onViewPeople={(id) => setTab("people", id)}
          onOpenMember={(m) => setViewing({ member: m, tab: "projects" })}
        />
      ) : (
        <div className="cards-grid">
          {!people.length && <div className="card glass empty">Nobody in this department yet</div>}
          {people.map((m) => {
            const s = statsFor(m);
            const cap = capacities.data?.[m.id] ?? DEFAULT_CAPACITY;
            const h = workloadHours(all, m.id);
            const pct = cap ? Math.min(100, Math.round((h / cap) * 100)) : 100;
            const barColor = pct > 90 ? "var(--red)" : pct > 70 ? "var(--orange)" : "var(--accent)";
            return (
              <section key={m.id} className="card glass flex flex-col">
                <div className="mb-3.5 flex items-center gap-3">
                  <Avatar name={m.name} src={m.avatar_url} size={44} />
                  <div className="min-w-0">
                    <h3 className="truncate text-[15px] font-semibold">{m.name}{m.id === me.id && <span className="font-normal text-muted"> (you)</span>}</h3>
                    <div className="mt-0.5 truncate text-xs text-muted">{m.job_title || (m.role === "admin" ? "Admin" : "Member")}</div>
                    {deptById.get(deptOf[m.id]) && (
                      <button className="mt-1" onClick={() => setTab("people", deptOf[m.id])} title="Show this department">
                        <Tag label={deptById.get(deptOf[m.id]).name} color={deptById.get(deptOf[m.id]).color} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="stat !min-w-0"><div className="k">Active projects</div><div className="v" style={{ color: "var(--accent)" }}>{s.activeProjects.length}</div></div>
                  <div className="stat !min-w-0"><div className="k">Done projects</div><div className="v" style={{ color: "var(--green)" }}>{s.completedProjects.length}</div></div>
                  <div className="stat !min-w-0">
                    <div className="k">Open tasks</div>
                    <div className="v">{s.open.length}{s.overdue > 0 && <small style={{ color: "var(--red)" }}> · {s.overdue} late</small>}</div>
                  </div>
                  <div className="stat !min-w-0"><div className="k">Done this week</div><div className="v" style={{ color: "var(--green)" }}>{s.doneThisWeek}</div></div>
                </div>

                <div className="kv mt-3.5 items-center">
                  <span title={`${h}h of open work committed`}>Capacity · {h}h</span>
                  {isAdmin ? (
                    <span className="flex items-center gap-1">
                      <b style={{ color: barColor }}>{pct}%</b> of
                      <select
                        className="rounded-md bg-transparent text-xs text-muted hover:text-ink"
                        value={cap}
                        onChange={(e) => changeCapacity(m, Number(e.target.value))}
                        aria-label={`Weekly capacity for ${m.name}`}
                      >
                        {[...new Set([0, 8, 16, 20, 24, 32, 40, 48, cap])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}h</option>)}
                      </select>
                    </span>
                  ) : <span><b style={{ color: barColor }}>{pct}%</b> of {cap}h</span>}
                </div>
                <div className="pbar"><b style={{ width: `${pct}%`, background: barColor }} /></div>

                <div className="mt-3 mb-1 text-[11px] font-semibold text-muted">Current work</div>
                <div className="flex-1">
                  {s.open.slice(0, 3).map((t) => {
                    const status = byId(TASK_STATUSES, t.status);
                    return (
                      <button key={t.id} className="flex w-full items-center gap-2.5 border-b border-line py-2 text-left last:border-b-0 hover:opacity-80" onClick={() => navigate(`/tasks?task=${t.id}`)}>
                        <span className="size-2 shrink-0 rounded-full" style={{ background: projectColor(t.project_id) }} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-semibold">{t.title}</span>
                          <span className="block truncate text-[11px] text-muted">{projectsById.get(t.project_id)?.title ?? "Project"}{t.due_date ? ` · ${dueLabel(t.due_date)}` : ""}</span>
                        </span>
                        <Tag label={status.label} color={status.color} />
                      </button>
                    );
                  })}
                  {s.open.length > 3 && (
                    <button className="mt-1 text-xs text-muted hover:text-ink" onClick={() => setViewing({ member: m, tab: "tasks" })}>+{s.open.length - 3} more</button>
                  )}
                  {!s.open.length && <div className="empty">No open tasks</div>}
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
                  <span className="flex min-w-0 flex-col items-start gap-1">
                    <Tag label={m.role === "admin" ? "Admin" : "Member"} color={m.role === "admin" ? "var(--purple)" : "var(--muted)"} />
                    <span className="text-[10px] text-muted" title="Focus time this week">{hoursText(s.focusHoursWeek)} focus this week</span>
                  </span>
                  <button className="btn sm shrink-0" onClick={() => setViewing({ member: m, tab: "projects" })}>View details →</button>
                </div>
              </section>
            );
          })}
        </div>
      )}

      <MemberDetails
        open={Boolean(viewing)}
        member={viewing?.member}
        stats={viewing ? statsFor(viewing.member) : null}
        projectsById={projectsById}
        isMe={viewing?.member.id === me.id}
        initialTab={viewing?.tab}
        onClose={() => setViewing(null)}
      />

      <h2 className="mt-8 mb-3 text-base font-semibold">Members and access</h2>
      <div className="max-w-3xl space-y-6">
        <TeamSettings />
        <WorkspaceCard name={workspace.name} isAdmin={isAdmin} />
      </div>
    </>
  );
}

function WorkspaceCard({ name: current, isAdmin }) {
  const update = useUpdateWorkspace();
  const [name, setName] = useState(current);
  useEffect(() => setName(current), [current]);

  async function save(e) {
    e.preventDefault();
    try {
      await update.mutateAsync({ name: name.trim() });
      toast("Workspace renamed");
    } catch {
      // shown in the island
    }
  }

  return (
    <Card className="p-4">
      <div className="card-h"><div><h3>Workspace</h3><div className="sub">Shown at the top of project reports</div></div></div>
      <form onSubmit={save} className="space-y-4">
        <Field label="Agency name" hint={isAdmin ? null : "Only admins can rename the workspace."}>
          <Input value={name} onChange={(e) => setName(e.target.value)} required disabled={!isAdmin} />
        </Field>
        {isAdmin && (
          <div className="flex justify-end">
            <Button type="submit" size="sm" loading={update.isPending} disabled={!name.trim() || name.trim() === current}>Save</Button>
          </div>
        )}
      </form>
    </Card>
  );
}
