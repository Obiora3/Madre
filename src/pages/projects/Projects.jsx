// Projects, built to the Pane sample: a card per project with its initial, open/done counts,
// urgent badge, progress, members and next due. A click opens Tasks filtered to the project.
// Madre additions (decisions): Report button on each card, client list on the same page.
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Avatar, Button, EmptyState, ErrorText, PageHeader, Spinner } from "../../components/ui.jsx";
import { BriefcaseIcon, ChevronRightIcon, FileIcon, FolderIcon, PlusIcon } from "../../components/icons.jsx";
import { Tag } from "../../components/pane.jsx";
import { PROJECT_STATUSES, byId, projectColor } from "../../lib/constants.js";
import { dueLabel } from "../../components/pane.jsx";
import { useAllTasks, useClients, useLookup, useMembers, useProjects } from "../../lib/queries.js";
import { ProjectForm } from "./ProjectForm.jsx";
import { ClientList } from "../clients/Clients.jsx";

const STATUS_ORDER = { active: 0, planning: 1, on_hold: 2, done: 3 };

export function Projects() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "clients" ? "clients" : "projects";
  const [creating, setCreating] = useState(false);
  const [addingClient, setAddingClient] = useState(false);

  const projectsQuery = useProjects();
  const tasks = useAllTasks();
  const clients = useLookup(useClients());
  const members = useLookup(useMembers());

  const setParam = (key, value) => setParams((p) => {
    const next = new URLSearchParams(p);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  }, { replace: true });

  useEffect(() => {
    if (params.get("new")) { setCreating(true); setParam("new", ""); }
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const cards = useMemo(() => {
    const all = tasks.data ?? [];
    return (projectsQuery.data ?? []).map((p) => {
      const ts = all.filter((t) => t.project_id === p.id);
      const done = ts.filter((t) => t.status === "done").length;
      const open = ts.filter((t) => t.status !== "done");
      const people = [...new Set([p.owner_id, ...ts.map((t) => t.assignee_id)].filter(Boolean))];
      const nextDue = open.filter((t) => t.due_date).sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
      return {
        ...p, total: ts.length, done, open: open.length, people,
        urgent: open.filter((t) => t.priority === "urgent").length,
        blocked: open.filter((t) => t.status === "blocked").length,
        nextDue: nextDue?.due_date ?? null,
        client: clients.get(p.client_id) ?? null,
      };
    }).sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.title.localeCompare(b.title));
  }, [projectsQuery.data, tasks.data, clients]);

  const active = cards.filter((p) => ["active", "planning"].includes(p.status)).length;

  return (
    <>
      <PageHeader
        title="Projects"
        subtitle={view === "clients" ? `${clients.size} client${clients.size === 1 ? "" : "s"}` : `${active} active project${active === 1 ? "" : "s"}`}
        actions={
          <>
            <div className="seg" role="tablist">
              <button role="tab" aria-selected={view === "projects"} className={view === "projects" ? "on" : ""} onClick={() => setParam("view", "")}><FolderIcon className="ic sm" />Projects</button>
              <button role="tab" aria-selected={view === "clients"} className={view === "clients" ? "on" : ""} onClick={() => setParam("view", "clients")}><BriefcaseIcon className="ic sm" />Clients</button>
            </div>
            {view === "clients"
              ? <Button onClick={() => setAddingClient(true)}><PlusIcon className="ic sm" />New client</Button>
              : <Button onClick={() => setCreating(true)}><PlusIcon className="ic sm" />New project</Button>}
          </>
        }
      />

      {view === "clients" ? (
        <ClientList adding={addingClient} onAddingChange={setAddingClient} />
      ) : projectsQuery.isPending ? (
        <div className="flex justify-center py-16 text-muted"><Spinner /></div>
      ) : projectsQuery.error ? (
        <ErrorText error={projectsQuery.error} />
      ) : !cards.length ? (
        <EmptyState title="No projects yet" action={<Button onClick={() => setCreating(true)}><PlusIcon className="ic sm" />New project</Button>}>
          Create your first project, then add its tasks.
        </EmptyState>
      ) : (
        <div className="cards-grid">
          {cards.map((p) => <ProjectCard key={p.id} p={p} members={members} onOpen={() => navigate(`/tasks?project=${p.id}`)} />)}
        </div>
      )}

      <ProjectForm open={creating} onClose={() => setCreating(false)} onSaved={(row) => navigate(`/projects/${row.id}`)} />
    </>
  );
}

function ProjectCard({ p, members, onOpen }) {
  const color = projectColor(p.id);
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  const status = byId(PROJECT_STATUSES, p.status);
  return (
    <section
      className="card glass proj-card"
      role="link"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }}
      aria-label={`${p.title}: open its tasks`}
    >
      <div className="card-h">
        <div className="flex min-w-0 items-center gap-3">
          <div className="proj-icon" style={{ background: `linear-gradient(140deg, ${color}, ${color}99)` }}>{p.title[0]?.toUpperCase()}</div>
          <div className="min-w-0">
            <h3 className="truncate">{p.title}</h3>
            <div className="sub">{p.open} open · {p.done} done</div>
          </div>
        </div>
        {p.blocked > 0 ? <span className="prio blocked">{p.blocked} blocked</span>
          : p.urgent > 0 ? <span className="prio urgent">{p.urgent} urgent</span> : null}
      </div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {p.client && <Tag label={p.client.name} />}
        {p.status !== "active" && <Tag label={status.label} color={status.color} />}
      </div>
      <div className="kv"><span>Progress</span><span>{pct}%</span></div>
      <div className="pbar"><b style={{ width: `${pct}%`, background: color }} /></div>
      <div className="kv mt-3 items-center">
        <div className="avatars">
          {p.people.slice(0, 5).map((id) => <Avatar key={id} name={members.get(id)?.name ?? "?"} src={members.get(id)?.avatar_url} size={24} />)}
        </div>
        <span>{p.nextDue ? `Next due ${dueLabel(p.nextDue)}` : p.open ? "No due dates" : "No open tasks"}</span>
      </div>
      <div className="mt-3 flex gap-2 border-t border-[var(--border)] pt-3" onClick={(e) => e.stopPropagation()}>
        <Link className="btn sm" to={`/projects/${p.id}/report`}><FileIcon className="ic xs" />Report</Link>
        <Link className="btn sm ghost ml-auto" to={`/projects/${p.id}`}>Details<ChevronRightIcon className="ic xs" /></Link>
      </div>
    </section>
  );
}
