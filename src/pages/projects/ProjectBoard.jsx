import { Link } from "react-router";
import { Avatar } from "../../components/ui.jsx";
import { Kanban } from "../../components/Kanban.jsx";
import { ProgressBar } from "../../components/controls.jsx";
import { PRIORITIES, PROJECT_STATUSES, byId } from "../../lib/constants.js";
import { dueInfo, dueToneClass } from "../../lib/format.js";

export function ProjectBoard({ projects, onUpdate }) {
  return (
    <Kanban
      columns={PROJECT_STATUSES}
      items={projects}
      onMove={(p, status) => onUpdate(p.id, { status })}
      renderCard={(p) => {
        const due = dueInfo(p.due_date, p.status === "done");
        const priority = byId(PRIORITIES, p.priority);
        return (
          <Link to={`/projects/${p.id}`} draggable={false} className="block p-3">
            <p className="font-medium leading-snug">{p.title}</p>
            <p className="mt-0.5 truncate text-xs text-muted">{p.client?.name ?? "No client"}</p>
            <div className="mt-3"><ProgressBar done={p.done} total={p.total} /></div>
            <div className="mt-2 flex items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-muted">
                <span className="size-2 rounded-full" style={{ background: priority.color }} />
                {priority.label}
              </span>
              <span className="ml-auto flex items-center gap-2">
                {due && <span className={dueToneClass[due.tone]}>{due.text}</span>}
                {p.owner && <Avatar name={p.owner.name} src={p.owner.avatar_url} size={22} />}
              </span>
            </div>
          </Link>
        );
      }}
    />
  );
}
