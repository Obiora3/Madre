import { useMemo } from "react";
import { Link } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { Avatar, Card, ErrorText, PageHeader, Spinner } from "../components/ui.jsx";
import { ProgressBar } from "../components/controls.jsx";
import { CheckIcon } from "../components/icons.jsx";
import { toast } from "../components/toast.jsx";
import { PRIORITIES, byId } from "../lib/constants.js";
import { daysFromToday, dueInfo, dueToneClass, timeAgo } from "../lib/format.js";
import { useLookup, useMembers, useMyTasks, useProjects, useUpdateTask, useWorkspaceActivity } from "../lib/queries.js";

const GROUPS = [
  { id: "overdue", label: "Overdue", test: (d) => d !== null && d < 0, tone: "text-danger" },
  { id: "today", label: "Today", test: (d) => d === 0, tone: "text-amber-600 dark:text-amber-400" },
  { id: "week", label: "Next 7 days", test: (d) => d !== null && d > 0 && d <= 7 },
  { id: "later", label: "Later", test: (d) => d !== null && d > 7 },
  { id: "none", label: "No due date", test: (d) => d === null },
];

export function Home() {
  const { me } = useAuth();
  const tasksQuery = useMyTasks();
  const projectsQuery = useProjects();
  const membersQuery = useMembers();
  const members = useLookup(membersQuery);
  const projectsById = useLookup(projectsQuery);
  const activityQuery = useWorkspaceActivity(12);
  const updateTask = useUpdateTask();

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const todayLabel = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

  // Ticked-off tasks disappear straight away (the save updates the cache first).
  const tasks = useMemo(() => (tasksQuery.data ?? []).filter((t) => t.status !== "done"), [tasksQuery.data]);
  const grouped = useMemo(
    () => GROUPS.map((g) => ({ ...g, tasks: tasks.filter((t) => g.test(daysFromToday(t.due_date))) })),
    [tasks],
  );
  const count = (id) => grouped.find((g) => g.id === id).tasks.length;

  const myProjects = (projectsQuery.data ?? [])
    .filter((p) => p.owner_id === me.id && ["active", "planning"].includes(p.status))
    .map((p) => ({ ...p, total: p.tasks.length, done: p.tasks.filter((t) => t.status === "done").length }));

  function complete(task) {
    updateTask.mutate(
      { id: task.id, status: "done" },
      { onSuccess: () => toast(`Done: ${task.title}`) },
    );
  }

  return (
    <>
      <PageHeader title={`${greeting}, ${me.name.split(" ")[0]}`} subtitle={todayLabel} />

      {/* ── headline numbers ── */}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Your open tasks" value={tasks.length} loading={tasksQuery.isPending} />
        <Stat label="Overdue" value={count("overdue")} loading={tasksQuery.isPending} alert />
        <Stat label="Due today" value={count("today")} loading={tasksQuery.isPending} />
        <Stat label="Due in the next 7 days" value={count("week")} loading={tasksQuery.isPending} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {/* ── my tasks ── */}
        <section>
          <h2 className="mb-3 text-base font-semibold">Your tasks</h2>
          {tasksQuery.isPending ? (
            <div className="flex justify-center py-10 text-muted"><Spinner /></div>
          ) : tasksQuery.error ? (
            <ErrorText error={tasksQuery.error} />
          ) : tasks.length === 0 ? (
            <Card className="px-6 py-10 text-center">
              <p className="font-semibold">You're all caught up</p>
              <p className="mt-1 text-muted">Nothing is assigned to you right now.</p>
            </Card>
          ) : (
            <div className="space-y-4">
              {grouped.filter((g) => g.tasks.length).map((g) => (
                <div key={g.id}>
                  <h3 className={`mb-1.5 text-xs font-semibold uppercase tracking-wide ${g.tone ?? "text-muted"}`}>
                    {g.label} <span className="font-normal text-faint">{g.tasks.length}</span>
                  </h3>
                  <Card>
                    <ul className="divide-y divide-line">
                      {g.tasks.map((t) => (
                        <TaskRow key={t.id} task={t} project={projectsById.get(t.project_id)} onComplete={() => complete(t)} />
                      ))}
                    </ul>
                  </Card>
                </div>
              ))}
            </div>
          )}
        </section>

        <aside className="space-y-6">
          {/* ── projects I own ── */}
          <section>
            <h2 className="mb-3 text-base font-semibold">Projects you lead</h2>
            {projectsQuery.isPending ? (
              <div className="flex justify-center py-6 text-muted"><Spinner /></div>
            ) : myProjects.length === 0 ? (
              <p className="text-sm text-muted">You don't own any running projects.</p>
            ) : (
              <Card>
                <ul className="divide-y divide-line">
                  {myProjects.map((p) => {
                    const due = dueInfo(p.due_date);
                    return (
                      <li key={p.id}>
                        <Link to={`/projects/${p.id}`} className="block px-4 py-3 hover:bg-surface-2/60">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="truncate font-medium">{p.title}</span>
                            {due && <span className={`shrink-0 text-xs ${dueToneClass[due.tone]}`}>{due.text}</span>}
                          </span>
                          <span className="mt-1.5 block"><ProgressBar done={p.done} total={p.total} /></span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            )}
          </section>

          {/* ── team activity ── */}
          <section>
            <h2 className="mb-3 text-base font-semibold">Recent activity</h2>
            {activityQuery.isPending ? (
              <div className="flex justify-center py-6 text-muted"><Spinner /></div>
            ) : !activityQuery.data?.length ? (
              <p className="text-sm text-muted">No activity yet.</p>
            ) : (
              <ul className="space-y-3">
                {activityQuery.data.map((a) => {
                  const actor = members.get(a.actor_id);
                  const project = projectsById.get(a.project_id);
                  return (
                    <li key={a.id} className="flex gap-2.5 text-sm">
                      <Avatar name={actor?.name ?? "Someone"} src={actor?.avatar_url} size={24} />
                      <div className="min-w-0">
                        <p className="leading-snug">
                          <span className="font-medium">{actor?.name ?? "Someone"}</span>{" "}
                          <span className="text-muted">{a.kind === "comment" ? "commented" : a.summary}</span>
                        </p>
                        <p className="truncate text-xs text-faint">
                          {project && <Link to={`/projects/${project.id}${a.task_id ? `?task=${a.task_id}` : ""}`} className="hover:text-accent">{project.title}</Link>}
                          {project && " · "}{timeAgo(a.created_at)}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}

function Stat({ label, value, loading, alert }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${alert && value > 0 ? "text-danger" : ""}`}>
        {loading ? <span className="text-faint">–</span> : value}
      </p>
    </Card>
  );
}

function TaskRow({ task: t, project, onComplete }) {
  const due = dueInfo(t.due_date);
  const priority = byId(PRIORITIES, t.priority);
  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      <button
        onClick={onComplete}
        role="checkbox"
        aria-checked="false"
        aria-label={`Mark "${t.title}" as done`}
        className="flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-faint text-transparent transition hover:border-emerald-500 hover:text-emerald-500"
      >
        <CheckIcon className="size-3" />
      </button>
      <Link to={`/projects/${t.project_id}?task=${t.id}`} className="min-w-0 flex-1">
        <span className="block truncate font-medium hover:text-accent">{t.title}</span>
        <span className="flex items-center gap-2 text-xs text-muted">
          <span className="truncate">{project?.title ?? "Project"}</span>
          <span className="inline-flex shrink-0 items-center gap-1">
            <span className="size-2 rounded-full" style={{ background: priority.color }} />{priority.label}
          </span>
          {t.status === "blocked" && <span className="shrink-0 font-medium text-danger">Blocked</span>}
          {t.status === "review" && <span className="shrink-0">In review</span>}
        </span>
      </Link>
      {due && <span className={`shrink-0 text-xs ${dueToneClass[due.tone]}`}>{due.text}</span>}
    </li>
  );
}
