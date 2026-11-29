import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Button, Card, EmptyState, ErrorText, Input, PageHeader, Spinner } from "../../components/ui.jsx";
import { PlusIcon, SearchIcon } from "../../components/icons.jsx";
import { useClients, useProjects } from "../../lib/queries.js";
import { ClientForm } from "./ClientForm.jsx";

export function Clients() {
  const navigate = useNavigate();
  const clientsQuery = useClients();
  const projectsQuery = useProjects();
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [params, setParams] = useSearchParams();
  // Create → Client in the top bar links here with ?new=1.
  useEffect(() => {
    if (params.get("new")) { setAdding(true); setParams({}, { replace: true }); }
  }, [params, setParams]);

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
      <PageHeader
        title="Clients"
        subtitle={clientsQuery.data ? `${total} ${total === 1 ? "client" : "clients"}` : undefined}
        actions={<Button onClick={() => setAdding(true)}><PlusIcon className="size-4" />New client</Button>}
      />

      {total > 0 && (
        <div className="relative mb-4 max-w-xs">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
          <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search clients" aria-label="Search clients" className="h-9 pl-9" />
        </div>
      )}

      {clientsQuery.isPending ? (
        <div className="flex justify-center py-16 text-muted"><Spinner /></div>
      ) : clientsQuery.error ? (
        <ErrorText error={clientsQuery.error} />
      ) : total === 0 ? (
        <EmptyState title="No clients yet" action={<Button onClick={() => setAdding(true)}><PlusIcon className="size-4" />New client</Button>}>
          Add the brands you work with, then link projects to them.
        </EmptyState>
      ) : clients.length === 0 ? (
        <EmptyState title="No matching clients">Try a different search.</EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {clients.map((c) => (
            <li key={c.id}>
              <Link to={`/clients/${c.id}`} className="block h-full">
                <Card className="h-full p-4 transition hover:border-accent">
                  <p className="truncate font-semibold">{c.name}</p>
                  <p className="mt-0.5 truncate text-sm text-muted">{c.contact_name ?? c.contact_email ?? "No contact yet"}</p>
                  <p className="mt-3 text-xs text-muted">
                    <span className="font-medium text-ink">{c.projects}</span> {c.projects === 1 ? "project" : "projects"}
                    {c.running > 0 && <> · <span className="font-medium text-ink">{c.running}</span> running</>}
                  </p>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <ClientForm open={adding} onClose={() => setAdding(false)} onSaved={(row) => navigate(`/clients/${row.id}`)} />
    </>
  );
}
