// Team, built to the Pane sample: a card per person with open tasks, done this week, workload
// against weekly capacity and their top open tasks. Below: invite code, roles and workspace name.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { Avatar, Button, Card, Field, Input, PageHeader, Spinner } from "../components/ui.jsx";
import { toast } from "../components/toast.jsx";
import { dueLabel } from "../components/pane.jsx";
import { projectColor } from "../lib/constants.js";
import {
  DEFAULT_CAPACITY, useAllTasks, useCapacities, useMembers, useSetCapacity, useUpdateWorkspace, workloadHours,
} from "../lib/queries.js";
import { TeamSettings } from "./settings/TeamSettings.jsx";

const WEEK = 7 * 86_400_000;

export function Team() {
  const { workspace, isAdmin, me } = useAuth();
  const members = useMembers();
  const tasks = useAllTasks();
  const capacities = useCapacities();
  const setCapacity = useSetCapacity();
  const navigate = useNavigate();
  const all = tasks.data ?? [];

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

      {members.isPending || tasks.isPending ? (
        <div className="flex justify-center py-16 text-muted"><Spinner /></div>
      ) : (
        <div className="cards-grid">
          {(members.data ?? []).map((m) => {
            const open = all.filter((t) => t.assignee_id === m.id && t.status !== "done")
              .sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
            const doneWeek = all.filter((t) => t.assignee_id === m.id && t.completed_at && Date.parse(t.completed_at) > Date.now() - WEEK).length;
            const cap = capacities.data?.[m.id] ?? DEFAULT_CAPACITY;
            const h = workloadHours(all, m.id);
            const pct = cap ? Math.min(100, (h / cap) * 100) : 100;
            return (
              <section key={m.id} className="card glass">
                <div className="mb-3.5 flex items-center gap-3">
                  <Avatar name={m.name} src={m.avatar_url} size={40} />
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold">{m.name}{m.id === me.id && <span className="font-normal text-muted"> (you)</span>}</h3>
                    <div className="mt-0.5 truncate text-xs text-muted">{m.job_title || (m.role === "admin" ? "Admin" : "Member")}</div>
                  </div>
                </div>
                <div className="stats" style={{ marginBottom: 10 }}>
                  <div className="stat"><div className="k">Open</div><div className="v">{open.length}</div></div>
                  <div className="stat"><div className="k">Done this week</div><div className="v">{doneWeek}</div></div>
                </div>
                <div className="kv items-center">
                  <span>Workload</span>
                  {isAdmin ? (
                    <span className="flex items-center gap-1">
                      {h}h /
                      <select
                        className="rounded-md bg-transparent text-xs text-muted hover:text-ink"
                        value={cap}
                        onChange={(e) => changeCapacity(m, Number(e.target.value))}
                        aria-label={`Weekly capacity for ${m.name}`}
                      >
                        {[...new Set([0, 8, 16, 20, 24, 32, 40, 48, cap])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}h</option>)}
                      </select>
                    </span>
                  ) : <span>{h}h / {cap}h</span>}
                </div>
                <div className="pbar"><b style={{ width: `${pct}%`, background: pct > 90 ? "var(--red)" : pct > 70 ? "var(--orange)" : "var(--accent)" }} /></div>
                <div className="mt-2.5">
                  {open.slice(0, 3).map((t) => (
                    <button key={t.id} className="ev w-full text-left" style={{ borderColor: projectColor(t.project_id) }} onClick={() => navigate(`/tasks?task=${t.id}`)}>
                      <span className="truncate">{t.title}</span><span className="tm">{dueLabel(t.due_date)}</span>
                    </button>
                  ))}
                  {!open.length && <div className="empty">No open tasks</div>}
                </div>
              </section>
            );
          })}
        </div>
      )}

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
