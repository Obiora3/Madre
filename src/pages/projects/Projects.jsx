import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Button, EmptyState, ErrorText, Input, PageHeader, Select, Spinner } from "../../components/ui.jsx";
import { ViewSwitcher } from "../../components/controls.jsx";
import { BoardIcon, BriefcaseIcon, PlusIcon, SearchIcon, TableIcon, TimelineIcon } from "../../components/icons.jsx";
import { useClients, useLookup, useMembers, useProjects, useSaveProject } from "../../lib/queries.js";
import { ProjectForm } from "./ProjectForm.jsx";
import { ProjectTable } from "./ProjectTable.jsx";
import { ProjectBoard } from "./ProjectBoard.jsx";
import { ProjectTimeline } from "./ProjectTimeline.jsx";

const VIEWS = [
  { id: "table", label: "Table", icon: TableIcon },
  { id: "board", label: "Board", icon: BoardIcon },
  { id: "timeline", label: "Timeline", icon: TimelineIcon },
];

export function Projects() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = VIEWS.some((v) => v.id === params.get("view")) ? params.get("view") : "table";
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

  // The + in the top action pill links here with ?new=1.
  useEffect(() => {
    if (params.get("new")) { setCreating(true); setParam("new", ""); }
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (id, fields) => save.mutate({ id, ...fields });
  const hasAny = (projectsQuery.data?.length ?? 0) > 0;

  return (
    <>
      <PageHeader
        title="Projects"
        subtitle={projectsQuery.data ? `${projectsQuery.data.length} projects` : undefined}
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate("/clients")}><BriefcaseIcon className="ic sm" />Clients</Button>
            <Button onClick={() => setCreating(true)}><PlusIcon className="ic sm" />New project</Button>
          </>
        }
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
          <div className="ml-auto">
            <ViewSwitcher views={VIEWS} value={view} onChange={(v) => setParam("view", v === "table" ? "" : v)} />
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
        <EmptyState title="No matching projects">Try a different search or owner.</EmptyState>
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
