import { Avatar, ErrorText, Spinner } from "../../components/ui.jsx";
import { dayHeading, timeAgo } from "../../lib/format.js";
import { useActivity } from "../../lib/queries.js";

// Activity rows are written by database triggers (tasks, project, comments) and
// by the app for files. Summaries are stored as text; tasks become links when
// they still exist.
export function ActivityPanel({ projectId, members, tasks, onOpenTask }) {
  const activityQuery = useActivity(projectId);
  const memberById = new Map(members.map((m) => [m.id, m]));
  const taskById = new Map(tasks.map((t) => [t.id, t]));

  if (activityQuery.isPending) return <div className="flex justify-center py-8 text-muted"><Spinner /></div>;
  if (activityQuery.error) return <ErrorText error={activityQuery.error} />;
  const items = activityQuery.data;
  if (!items.length) return <p className="text-center text-sm text-muted">Nothing has happened on this project yet.</p>;

  // Group consecutive items by calendar day (items are newest first).
  const groups = [];
  for (const item of items) {
    const heading = dayHeading(item.created_at);
    if (groups.at(-1)?.heading !== heading) groups.push({ heading, items: [] });
    groups.at(-1).items.push(item);
  }

  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <section key={g.heading}>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{g.heading}</h3>
          <ol className="relative space-y-3 border-l border-line pl-5">
            {g.items.map((a) => {
              const actor = memberById.get(a.actor_id);
              const task = a.task_id ? taskById.get(a.task_id) : null;
              return (
                <li key={a.id} className="relative">
                  <span className="absolute top-0.5 -left-[33px] rounded-full ring-4 ring-canvas">
                    <Avatar name={actor?.name ?? "Madre"} src={actor?.avatar_url} size={24} />
                  </span>
                  <p className="text-sm">
                    <span className="font-medium">{actor?.name ?? "Someone"}</span>{" "}
                    <span className="text-muted"><Summary item={a} task={task} onOpenTask={onOpenTask} /></span>
                  </p>
                  <time dateTime={a.created_at} title={new Date(a.created_at).toLocaleString()} className="text-xs text-faint">
                    {timeAgo(a.created_at)}
                  </time>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
      {items.length === 200 && <p className="text-center text-xs text-faint">Showing the latest 200 updates.</p>}
    </div>
  );
}

function Summary({ item, task, onOpenTask }) {
  const taskLink = task && (
    <button onClick={() => onOpenTask(task.id)} className="font-medium text-ink hover:text-accent">“{task.title}”</button>
  );
  if (item.kind === "comment") return task ? <>commented on {taskLink}</> : <>commented on the project</>;
  // Stored summaries quote the task title, e.g. moved "Logo" to done; link the quoted part.
  const quoted = task ? `"${task.title}"` : null;
  const at = quoted ? item.summary.indexOf(quoted) : -1;
  if (at >= 0) {
    return <>{item.summary.slice(0, at)}{taskLink}{item.summary.slice(at + quoted.length)}</>;
  }
  return item.summary;
}
