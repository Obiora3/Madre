import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button, Card, EmptyState, ErrorText, Spinner } from "../../components/ui.jsx";
import { ConfirmDialog, Pill, ProgressBar } from "../../components/controls.jsx";
import { ArrowLeftIcon, PencilIcon, PlusIcon, TrashIcon } from "../../components/icons.jsx";
import { toastTrashed } from "../../components/trashToast.js";
import { useQueryClient } from "@tanstack/react-query";
import { PROJECT_STATUSES, byId } from "../../lib/constants.js";
import { dueInfo, dueToneClass, formatMoney } from "../../lib/format.js";
import { useClients, useDeleteClient, useProjects } from "../../lib/queries.js";
import { ProjectForm } from "../projects/ProjectForm.jsx";
import { ClientForm } from "./ClientForm.jsx";

export function ClientDetail() {
  const { clientId } = useParams();
  const navigate = useNavigate();
  const clientsQuery = useClients();
  const projectsQuery = useProjects();
  const remove = useDeleteClient();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);

  if (clientsQuery.isPending) return <div className="flex justify-center py-16 text-muted"><Spinner /></div>;
  if (clientsQuery.error) return <ErrorText error={clientsQuery.error} />;
  const client = clientsQuery.data.find((c) => c.id === clientId);
  if (!client) {
    return (
      <EmptyState title="Client not found" action={<Link to="/clients" className="font-medium text-accent">Back to clients</Link>}>
        It may have been deleted, or the link is wrong.
      </EmptyState>
    );
  }

  const projects = (projectsQuery.data ?? [])
    .filter((p) => p.client_id === client.id)
    .map((p) => ({ ...p, total: p.tasks.length, done: p.tasks.filter((t) => t.status === "done").length }));
  const totalBudget = projects.reduce((sum, p) => sum + (Number(p.budget) || 0), 0);

  async function confirmDelete() {
    try {
      const result = await remove.mutateAsync(client.id);
      toastTrashed(queryClient, "client", client.id, result, "Client");
      navigate("/clients", { replace: true });
    } catch {
      setDeleting(false);
    }
  }

  return (
    <>
      <Link to="/clients" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeftIcon className="size-4" />Clients
      </Link>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">{client.name}</h1>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => setEditing(true)}><PencilIcon className="size-4" />Edit</Button>
          <Button variant="secondary" size="sm" onClick={() => setDeleting(true)} aria-label="Delete client" title="Delete client">
            <TrashIcon className="size-4" />
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card className="h-fit p-4">
          <h2 className="mb-3 text-sm font-semibold">Contact</h2>
          <dl className="space-y-3 text-sm">
            <Row label="Person">{client.contact_name}</Row>
            <Row label="Email">{client.contact_email && <a href={`mailto:${client.contact_email}`} className="text-accent hover:underline">{client.contact_email}</a>}</Row>
            <Row label="Phone">{client.contact_phone && <a href={`tel:${client.contact_phone.replace(/\s/g, "")}`} className="text-accent hover:underline">{client.contact_phone}</a>}</Row>
            {totalBudget > 0 && <Row label="Total budget">{formatMoney(totalBudget)}</Row>}
          </dl>
          {client.notes && (
            <>
              <h2 className="mt-5 mb-1 text-sm font-semibold">Notes</h2>
              <p className="whitespace-pre-line text-sm text-muted">{client.notes}</p>
            </>
          )}
        </Card>

        <section>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Projects <span className="text-sm font-normal text-muted">{projects.length}</span></h2>
            <Button size="sm" onClick={() => setCreatingProject(true)}><PlusIcon className="size-4" />New project</Button>
          </div>
          {projectsQuery.isPending ? (
            <div className="flex justify-center py-8 text-muted"><Spinner /></div>
          ) : projects.length === 0 ? (
            <p className="text-sm text-muted">No projects for {client.name} yet.</p>
          ) : (
            <Card>
              <ul className="divide-y divide-line">
                {projects.map((p) => {
                  const due = dueInfo(p.due_date, p.status === "done");
                  return (
                    <li key={p.id}>
                      <Link to={`/projects/${p.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 hover:bg-surface-2/60">
                        <span className="min-w-0 flex-1 basis-48">
                          <span className="block truncate font-medium">{p.title}</span>
                          {due && (
                            <span className={`text-xs ${dueToneClass[due.tone]}`}>
                              {due.tone === "overdue" ? due.text : `Due ${["Today", "Tomorrow"].includes(due.text) ? due.text.toLowerCase() : due.text}`}
                            </span>
                          )}
                        </span>
                        <span className="w-32"><ProgressBar done={p.done} total={p.total} /></span>
                        <Pill option={byId(PROJECT_STATUSES, p.status)} className="w-20" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </section>
      </div>

      <ClientForm open={editing} onClose={() => setEditing(false)} client={client} />
      <ProjectForm
        open={creatingProject}
        onClose={() => setCreatingProject(false)}
        defaults={{ client_id: client.id }}
        onSaved={(row) => navigate(`/projects/${row.id}`)}
      />
      <ConfirmDialog open={deleting} onClose={() => setDeleting(false)} onConfirm={confirmDelete} busy={remove.isPending} title="Delete client?">
        “{client.name}” will move to the Trash, where you can restore it for 30 days.{" "}
        {projects.length > 0 && `Its ${projects.length} ${projects.length === 1 ? "project stays" : "projects stay"}, shown without a client until it's restored.`}
      </ConfirmDialog>
    </>
  );
}

function Row({ label, children }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5">{children || <span className="text-faint">—</span>}</dd>
    </div>
  );
}
