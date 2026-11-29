import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Button, EmptyState, ErrorText, Input, PageHeader, Select, Spinner } from "../../components/ui.jsx";
import { ViewSwitcher } from "../../components/controls.jsx";
import { BoardIcon, BoardsIcon, PlusIcon, SearchIcon, TableIcon, TimelineIcon } from "../../components/icons.jsx";
import { useBackdrop } from "../../lib/backdrops.js";
import { dueInfo } from "../../lib/format.js";
import { useClients, useLookup, useMembers, useProjects, useSaveProject } from "../../lib/queries.js";
import { ProjectForm } from "./ProjectForm.jsx";
import { ProjectTable } from "./ProjectTable.jsx";
import { ProjectBoard } from "./ProjectBoard.jsx";
import { ProjectTimeline } from "./ProjectTimeline.jsx";

const VIEWS = [
  { id: "boards", label: "Boards", icon: BoardsIcon },
  { id: "table", label: "Table", icon: TableIcon },
  { id: "board", label: "Board", icon: BoardIcon },
  { id: "timeline", label: "Planner", icon: TimelineIcon },
];

export function Projects() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = VIEWS.some((v) => v.id === params.get("view")) ? params.get("view") : "boards";
  const ownerFilter = params.get("owner") ?? "";
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);

  const projectsQuery = useProjects();
  const membersQuery = useMembers();
  const members = useLookup(membersQuery);
  const clients = useLookup(useClients());
  const save = useSaveProject();

  const setParam = (key, value) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (value) next.set(key, value); else next.delete(key);
      return next;
    }, { replace: true });

  // Attach client, owner and task progress to each project, then filter.
  const projects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (projectsQuery.data ?? [])
      .map((p) => ({
        ...p,
        client: clients.get(p.client_id) ?? null,
        owner: members.get(p.owner_id) ?? null,
        total: p.tasks.length,
        done: p.tasks.filter((t) => t.status === "done").length,
      }))
      .filter((p) => !ownerFilter || p.owner_id === ownerFilter)
      .filter((p) => !q || p.title.toLowerCase().includes(q) || p.client?.name.toLowerCase().includes(q));
  }, [projectsQuery.data, clients, members, ownerFilter, search]);

  // Create → Board in the top bar links here with ?new=1.
  useEffect(() => {
    if (params.get("new")) { setCreating(true); setParam("new", ""); }
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (id, fields) => save.mutate({ id, ...fields });
  const hasAny = (projectsQuery.data?.length ?? 0) > 0;

  return (
    <>
      <PageHeader
        title={view === "timeline" ? "Planner" : "Boards"}
        subtitle={view === "timeline" ? "Every project on one timeline" : projectsQuery.data ? `${projectsQuery.data.length} projects` : undefined}
        actions={<Button onClick={() => setCreating(true)}><PlusIcon className="size-4" />New board</Button>}
      />

      {hasAny && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search boards or clients"
              aria-label="Search projects"
              className="h-9 pl-9"
            />
          </div>
          <div className="w-40">
            <Select value={ownerFilter} onChange={(e) => setParam("owner", e.target.value)} aria-label="Filter by owner" className="h-9">
              <option value="">All owners</option>
              {membersQuery.data?.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </div>
          <div className="ml-auto">
            <ViewSwitcher views={VIEWS} value={view} onChange={(v) => setParam("view", v === "boards" ? "" : v)} />
          </div>
        </div>
      )}

      {projectsQuery.isPending ? (
        <div className="flex justify-center py-16 text-muted"><Spinner /></div>
      ) : projectsQuery.error ? (
        <ErrorText error={projectsQuery.error} />
      ) : !hasAny ? (
        <EmptyState
          title="No boards yet"
          action={<Button onClick={() => setCreating(true)}><PlusIcon className="size-4" />New project</Button>}
        >
          Create your first project, then add its tasks.
        </EmptyState>
      ) : projects.length === 0 ? (
        <EmptyState title="No matching boards">Try a different search or owner.</EmptyState>
      ) : view === "boards" ? (
        <BoardTiles projects={projects} onNew={() => setCreating(true)} />
      ) : view === "board" ? (
        <ProjectBoard projects={projects} onUpdate={update} />
      ) : view === "timeline" ? (
        <ProjectTimeline projects={projects} />
      ) : (
        <ProjectTable projects={projects} members={membersQuery.data ?? []} onUpdate={update} />
      )}

      <ProjectForm open={creating} onClose={() => setCreating(false)} onSaved={(row) => navigate(`/projects/${row.id}`)} />
    </>
  );
}

/** The boards home: a tile per project on its backdrop, plus a "Create new board" tile. */
function BoardTiles({ projects, onNew }) {
  const order = { active: 0, planning: 1, on_hold: 2, done: 3 };
  const sorted = [...projects].sort((a, b) => order[a.status] - order[b.status] || a.title.localeCompare(b.title));
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {sorted.map((p) => <BoardTile key={p.id} project={p} />)}
      <li>
        <button onClick={onNew} className="flex h-28 w-full items-center justify-center rounded-lg bg-surface-2 text-sm text-muted transition hover:bg-line/60 hover:text-ink-strong">
          Create new board
        </button>
      </li>
    </ul>
  );
}

function BoardTile({ project: p }) {
  const { style } = useBackdrop(p.id);
  const due = dueInfo(p.due_date, p.status === "done");
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  return (
    <li>
      <Link to={`/projects/${p.id}`} style={style} className={`backdrop group relative flex h-28 flex-col overflow-hidden rounded-lg p-3 shadow-sm ${p.status === "done" ? "opacity-70" : ""}`}>
        <span className="absolute inset-0 bg-black/20 transition group-hover:bg-black/35" />
        <span className="on-backdrop relative line-clamp-2 font-bold leading-snug">{p.title}</span>
        <span className="on-backdrop relative mt-0.5 truncate text-xs opacity-90">{p.client?.name ?? "No client"}</span>
        <span className="relative mt-auto flex items-center gap-2 text-xs text-white/90">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/25"><span className="block h-full rounded-full bg-white/90" style={{ width: `${pct}%` }} /></span>
          <span className="on-backdrop tabular-nums">{p.done}/{p.total}</span>
          {due && p.status !== "done" && <span className={`on-backdrop rounded px-1 ${due.tone === "overdue" ? "bg-danger/80" : ""}`}>{due.text}</span>}
        </span>
      </Link>
    </li>
  );
}
