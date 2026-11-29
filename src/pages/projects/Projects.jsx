import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Button, EmptyState, ErrorText, Input, PageHeader, Select, Spinner } from "../../components/ui.jsx";
import { ConfirmDialog, Modal, ViewSwitcher } from "../../components/controls.jsx";
import { ArchiveIcon, BoardIcon, BoardsIcon, PlusIcon, RestoreIcon, SearchIcon, TableIcon, TimelineIcon, TrashIcon } from "../../components/icons.jsx";
import { toast } from "../../components/toast.jsx";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { formatDate } from "../../lib/format.js";
import { useBackdrop } from "../../lib/backdrops.js";
import { dueInfo } from "../../lib/format.js";
import { useClients, useLookup, useMembers, usePurgeProject, useProjects, useRestoreProject, useSaveProject, useTrash } from "../../lib/queries.js";
import { ProjectForm } from "./ProjectForm.jsx";
import { ProjectTable } from "./ProjectTable.jsx";
import { ProjectBoard } from "./ProjectBoard.jsx";
import { ProjectTimeline } from "./ProjectTimeline.jsx";

const VIEWS = [
  { id: "boards", label: "Grid", icon: BoardsIcon },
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
  const [trashOpen, setTrashOpen] = useState(false);
  const showArchived = params.get("archived") === "1";
  const trash = useTrash();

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
      .filter((p) => showArchived ? p.archived_at : !p.archived_at)
      .filter((p) => !ownerFilter || p.owner_id === ownerFilter)
      .filter((p) => !q || p.title.toLowerCase().includes(q) || p.client?.name.toLowerCase().includes(q));
  }, [projectsQuery.data, clients, members, ownerFilter, search, showArchived]);
  const archivedCount = (projectsQuery.data ?? []).filter((p) => p.archived_at).length;

  // Create → Board in the top bar links here with ?new=1.
  useEffect(() => {
    if (params.get("new")) { setCreating(true); setParam("new", ""); }
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (id, fields) => save.mutate({ id, ...fields });
  const hasAny = (projectsQuery.data?.length ?? 0) > 0;

  return (
    <>
      <PageHeader
        title={view === "timeline" ? "Planner" : "Projects"}
        subtitle={view === "timeline" ? "Every project on one timeline" : projectsQuery.data ? `${projectsQuery.data.length - archivedCount} projects${archivedCount ? `, ${archivedCount} archived` : ""}` : undefined}
        actions={<Button onClick={() => setCreating(true)}><PlusIcon className="size-4" />New project</Button>}
      />

      {hasAny && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects or clients"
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
          {(archivedCount > 0 || showArchived) && (
            <Button variant={showArchived ? "secondary" : "ghost"} size="sm" onClick={() => setParam("archived", showArchived ? "" : "1")} aria-pressed={showArchived}>
              <ArchiveIcon className="size-4" />{showArchived ? "Hide archived" : `Archived (${archivedCount})`}
            </Button>
          )}
          {trash.data && (
            <Button variant="ghost" size="sm" onClick={() => setTrashOpen(true)}>
              <TrashIcon className="size-4" />Trash{trash.data.length > 0 && ` (${trash.data.length})`}
            </Button>
          )}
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
          title="No projects yet"
          action={<Button onClick={() => setCreating(true)}><PlusIcon className="size-4" />New project</Button>}
        >
          Create your first project, then add its tasks.
        </EmptyState>
      ) : projects.length === 0 ? (
        showArchived
          ? <EmptyState title="No archived projects">Archive a finished project from its Project menu to tidy this list.</EmptyState>
          : <EmptyState title="No matching projects">Try a different search or owner.</EmptyState>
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
      <TrashDialog open={trashOpen} onClose={() => setTrashOpen(false)} items={trash.data ?? []} members={members} clients={clients} />
    </>
  );
}

/** Deleted projects stay here for 30 days. Anyone can restore; the owner or an admin can delete forever. */
function TrashDialog({ open, onClose, items, members, clients }) {
  const { me, isAdmin } = useAuth();
  const restore = useRestoreProject();
  const purge = usePurgeProject();
  const [purging, setPurging] = useState(null);
  const daysLeft = (d) => Math.max(0, 30 - Math.floor((Date.now() - new Date(d)) / 86_400_000));

  async function doRestore(p) {
    try { await restore.mutateAsync(p.id); toast(`Restored “${p.title}”`); } catch (e) { toast(e.message, "error"); }
  }
  async function doPurge() {
    try { await purge.mutateAsync(purging.id); toast(`“${purging.title}” deleted forever`); } catch (e) { toast(e.message, "error"); }
    setPurging(null);
  }

  return (
    <>
      <Modal open={open && !purging} onClose={onClose} title="Trash" footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
        <p className="mb-3 text-sm text-muted">Deleted projects, with their tasks and comments, are kept for 30 days and then removed for good.</p>
        {!items.length ? (
          <p className="py-6 text-center text-sm text-muted">The trash is empty.</p>
        ) : (
          <ul className="divide-y divide-line">
            {items.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink-strong">{p.title}</p>
                  <p className="text-xs text-muted">
                    {[clients.get(p.client_id)?.name, `${p.task_count} tasks`, `deleted ${formatDate(p.deleted_at)}${members.get(p.deleted_by) ? ` by ${members.get(p.deleted_by).name}` : ""}`, `${daysLeft(p.deleted_at)} days left`].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <Button size="sm" variant="secondary" onClick={() => doRestore(p)} loading={restore.isPending && restore.variables === p.id}>
                  <RestoreIcon className="size-4" />Restore
                </Button>
                {(isAdmin || p.owner_id === me.id) && (
                  <Button size="sm" variant="ghost" className="text-danger hover:text-danger" onClick={() => setPurging(p)} aria-label={`Delete “${p.title}” forever`}>
                    <TrashIcon className="size-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Modal>
      <ConfirmDialog open={open && Boolean(purging)} onClose={() => setPurging(null)} onConfirm={doPurge} busy={purge.isPending} title="Delete forever?" confirmLabel="Delete forever">
        “{purging?.title}” and all its tasks and comments will be removed for good. This can't be undone.
      </ConfirmDialog>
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
          Create new project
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
