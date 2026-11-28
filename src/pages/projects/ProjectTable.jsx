import { useState } from "react";
import { Link } from "react-router";
import { Avatar } from "../../components/ui.jsx";
import { DateButton, MemberSelect, PillSelect, ProgressBar } from "../../components/controls.jsx";
import { ChevronRightIcon } from "../../components/icons.jsx";
import { PRIORITIES, PROJECT_STATUSES, byId } from "../../lib/constants.js";
import { dueInfo, dueToneClass } from "../../lib/format.js";

// Wide screens get a grouped table; phones and narrow windows get stacked cards.
const cols = "lg:grid-cols-[minmax(0,1fr)_64px_124px_104px_128px] xl:grid-cols-[minmax(0,1fr)_160px_64px_124px_104px_140px_128px]";

export function ProjectTable({ projects, members, onUpdate }) {
  const [collapsed, setCollapsed] = useState({ done: true });

  return (
    <div className="space-y-5">
      {PROJECT_STATUSES.map((status) => {
        const rows = projects.filter((p) => p.status === status.id);
        if (rows.length === 0) return null;
        const isCollapsed = collapsed[status.id];
        return (
          <section key={status.id}>
            <button
              onClick={() => setCollapsed((c) => ({ ...c, [status.id]: !c[status.id] }))}
              aria-expanded={!isCollapsed}
              className="mb-2 flex items-center gap-2 font-semibold"
              style={{ color: status.color }}
            >
              <ChevronRightIcon className={`size-4 transition ${isCollapsed ? "" : "rotate-90"}`} />
              {status.label}
              <span className="text-xs font-normal text-muted">{rows.length}</span>
            </button>

            {!isCollapsed && (
              <div className="overflow-hidden rounded-xl border border-line bg-surface" style={{ borderLeft: `4px solid ${status.color}` }}>
                <div className={`hidden border-b border-line px-3 py-2 text-xs font-medium text-muted lg:grid lg:gap-3 ${cols}`}>
                  <span>Project</span>
                  <span className="hidden xl:block">Client</span>
                  <span className="text-center">Owner</span>
                  <span className="text-center">Status</span>
                  <span className="text-center">Priority</span>
                  <span className="hidden xl:block">Progress</span>
                  <span>Due</span>
                </div>
                <ul className="divide-y divide-line">
                  {rows.map((p) => (
                    <li key={p.id}>
                      <TableRow project={p} members={members} onUpdate={onUpdate} />
                      <CardRow project={p} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function TableRow({ project: p, members, onUpdate }) {
  return (
    <div className={`hidden items-center gap-3 px-3 py-1.5 hover:bg-surface-2/60 lg:grid ${cols}`}>
      <Link to={`/projects/${p.id}`} className="min-w-0 py-1.5">
        <span className="block truncate font-medium hover:text-accent">{p.title}</span>
        <span className="block truncate text-xs text-muted xl:hidden">{p.client?.name ?? "No client"} · {p.done}/{p.total} tasks</span>
      </Link>
      <span className="hidden truncate text-muted xl:block">{p.client?.name ?? "—"}</span>
      <div className="flex justify-center">
        <MemberSelect members={members} value={p.owner_id} onChange={(owner_id) => onUpdate(p.id, { owner_id })} label="Owner" />
      </div>
      <PillSelect label="Status" options={PROJECT_STATUSES} value={p.status} onChange={(status) => onUpdate(p.id, { status })} />
      <PillSelect label="Priority" options={PRIORITIES} value={p.priority} onChange={(priority) => onUpdate(p.id, { priority })} />
      <div className="hidden xl:block"><ProgressBar done={p.done} total={p.total} /></div>
      <DateButton value={p.due_date} done={p.status === "done"} onChange={(due_date) => onUpdate(p.id, { due_date })} />
    </div>
  );
}

function CardRow({ project: p }) {
  const due = dueInfo(p.due_date, p.status === "done");
  const priority = byId(PRIORITIES, p.priority);
  return (
    <Link to={`/projects/${p.id}`} className="block px-4 py-3 hover:bg-surface-2/60 lg:hidden">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium">{p.title}</p>
          <p className="truncate text-xs text-muted">{p.client?.name ?? "No client"}</p>
        </div>
        {p.owner && <Avatar name={p.owner.name} src={p.owner.avatar_url} size={26} />}
      </div>
      <div className="mt-2 flex items-center gap-3 text-xs">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full" style={{ background: priority.color }} />
          {priority.label}
        </span>
        {due && <span className={dueToneClass[due.tone]}>{due.text}</span>}
        <span className="ml-auto w-28"><ProgressBar done={p.done} total={p.total} /></span>
      </div>
    </Link>
  );
}
