// The client list. In V3 it lives on the Projects page (Projects | Clients switch);
// /clients redirects there so existing links keep working.
import { useMemo, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import { Button, EmptyState, ErrorText, Spinner } from "../../components/ui.jsx";
import { BriefcaseIcon, PlusIcon, SearchIcon } from "../../components/icons.jsx";
import { useClients, useProjects } from "../../lib/queries.js";
import { ClientForm } from "./ClientForm.jsx";

export function Clients() {
  return <Navigate to="/projects?view=clients" replace />;
}

export function ClientList({ adding, onAddingChange }) {
  const navigate = useNavigate();
  const clientsQuery = useClients();
  const projectsQuery = useProjects();
  const [search, setSearch] = useState("");

  const clients = useMemo(() => {
    const q = search.trim().toLowerCase();
    const projects = projectsQuery.data ?? [];
    return (clientsQuery.data ?? [])
      .filter((c) => !q || [c.name, c.contact_name, c.contact_email].some((v) => v?.toLowerCase().includes(q)))
      .map((c) => {
        const mine = projects.filter((p) => p.client_id === c.id);
        return { ...c, projects: mine.length, running: mine.filter((p) => ["active", "planning"].includes(p.status)).length };
      });
  }, [clientsQuery.data, projectsQuery.data, search]);

  const total = clientsQuery.data?.length ?? 0;

  return (
    <>
      {total > 0 && (
        <div className="filters glass">
          <div className="fsearch">
            <SearchIcon className="ic sm" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search clients or contacts" aria-label="Search clients" />
          </div>
        </div>
      )}

      {clientsQuery.isPending ? (
        <div className="flex justify-center py-16 text-muted"><Spinner /></div>
      ) : clientsQuery.error ? (
        <ErrorText error={clientsQuery.error} />
      ) : total === 0 ? (
        <EmptyState title="No clients yet" action={<Button onClick={() => onAddingChange(true)}><PlusIcon className="ic sm" />New client</Button>}>
          Add the brands you work with, then link projects to them.
        </EmptyState>
      ) : clients.length === 0 ? (
        <EmptyState title="No matching clients">Try a different search.</EmptyState>
      ) : (
        <div className="cards-grid">
          {clients.map((c) => (
            <Link key={c.id} to={`/clients/${c.id}`} className="card glass proj-card block">
              <div className="flex items-center gap-3">
                <div className="proj-icon" style={{ background: "linear-gradient(140deg, #64748b, #64748b99)" }}><BriefcaseIcon className="ic" /></div>
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold">{c.name}</h3>
                  <div className="truncate text-xs text-muted">{c.contact_name ?? c.contact_email ?? "No contact yet"}</div>
                </div>
              </div>
              <div className="kv mt-4">
                <span>{c.projects} {c.projects === 1 ? "project" : "projects"}</span>
                {c.running > 0 && <span>{c.running} running</span>}
              </div>
            </Link>
          ))}
        </div>
      )}

      <ClientForm open={adding} onClose={() => onAddingChange(false)} onSaved={(row) => navigate(`/clients/${row.id}`)} />
    </>
  );
}
