// Home: a calm overview. Your full task list lives in the Inbox (left); here are the counts,
// what needs you today, your boards and what the team has been doing.
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { Avatar, Button, ErrorText, PageHeader, Spinner } from "../components/ui.jsx";
import { CheckCircleIcon, CircleIcon, CloseIcon, LightbulbIcon } from "../components/icons.jsx";
import { toast } from "../components/toast.jsx";
import { useBackdrop } from "../lib/backdrops.js";
import { daysFromToday, dueInfo, dueToneClass, timeAgo } from "../lib/format.js";
import { useClients, useCreateSampleProject, useLookup, useMembers, useMyTasks, useProjects, useUpdateTask, useWorkspaceActivity } from "../lib/queries.js";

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
  const days = (t) => daysFromToday(t.due_date);
  const overdue = tasks.filter((t) => days(t) !== null && days(t) < 0);
  const today = tasks.filter((t) => days(t) === 0);
  const week = tasks.filter((t) => days(t) !== null && days(t) > 0 && days(t) <= 7);
  const needsYou = [...overdue, ...today];

  // Your boards: the ones you lead or have tasks on, running first.
  const myBoards = useMemo(() => {
    const mine = new Set(tasks.map((t) => t.project_id));
    return (projectsQuery.data ?? [])
      .filter((p) => p.status !== "done" && !p.archived_at && (p.owner_id === me.id || mine.has(p.id)))
      .map((p) => ({ ...p, total: p.tasks.length, done: p.tasks.filter((t) => t.status === "done").length }));
  }, [projectsQuery.data, tasks, me.id]);

  function complete(task) {
    const before = task.status;
    updateTask.mutate({ id: task.id, status: "done" }, {
      onSuccess: () => toast(`Done: ${task.title}`, "info", { undo: () => updateTask.mutate({ id: task.id, status: before }) }),
    });
  }

  return (
    <>
      <PageHeader title={`${greeting}, ${me.name.split(" ")[0]}`} subtitle={todayLabel} />
      <GetStarted projects={projectsQuery.data} members={membersQuery.data} />

      {/* ── headline numbers ── */}
      <div className="mb-8 flex flex-wrap gap-3">
        <Stat label="Overdue" value={overdue.length} loading={tasksQuery.isPending} alert />
        <Stat label="Due today" value={today.length} loading={tasksQuery.isPending} />
        <Stat label="Next 7 days" value={week.length} loading={tasksQuery.isPending} />
        <Stat label="Open, all yours" value={tasks.length} loading={tasksQuery.isPending} />
      </div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-8">
          {/* ── what needs you today ── */}
          <section>
            <h2 className="mb-3 text-base font-semibold">Needs you today</h2>
            {tasksQuery.isPending ? (
              <div className="flex justify-center py-6 text-muted"><Spinner /></div>
            ) : tasksQuery.error ? (
              <ErrorText error={tasksQuery.error} />
            ) : !needsYou.length ? (
              <p className="rounded-xl bg-canvas/60 px-4 py-5 text-muted">
                Nothing overdue or due today. Everything else assigned to you is in the Inbox.
              </p>
            ) : (
              <ul className="space-y-2">
                {needsYou.map((t) => (
                  <TaskRow key={t.id} task={t} project={projectsById.get(t.project_id)} onComplete={() => complete(t)} />
                ))}
              </ul>
            )}
          </section>

          {/* ── your boards ── */}
          <section>
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-base font-semibold">Your projects</h2>
              <Link to="/projects" className="text-sm text-accent hover:underline">All projects</Link>
            </div>
            {projectsQuery.isPending ? (
              <div className="flex justify-center py-6 text-muted"><Spinner /></div>
            ) : !myBoards.length ? (
              <p className="text-sm text-muted">You don't lead or have tasks on any running project yet.</p>
            ) : (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {myBoards.map((p) => <BoardTile key={p.id} project={p} />)}
              </ul>
            )}
          </section>
        </div>

        {/* ── team activity ── */}
        <aside>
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
                    <Avatar name={actor?.name ?? "Someone"} src={actor?.avatar_url} size={26} />
                    <div className="min-w-0">
                      <p className="leading-snug">
                        <span className="font-medium text-ink-strong">{actor?.name ?? "Someone"}</span>{" "}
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
        </aside>
      </div>
    </>
  );
}

function Stat({ label, value, loading, alert }) {
  return (
    <div className="min-w-32 rounded-xl bg-canvas/60 px-4 py-3">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className={`mt-0.5 text-2xl font-bold tabular-nums ${alert && value > 0 ? "text-danger" : "text-ink-strong"}`}>
        {loading ? <span className="text-faint">–</span> : value}
      </p>
    </div>
  );
}

function TaskRow({ task: t, project, onComplete }) {
  const due = dueInfo(t.due_date);
  return (
    <li className="group flex items-center gap-3 rounded-lg bg-card px-3 py-2.5 shadow-sm ring-1 ring-black/10 transition hover:ring-2 hover:ring-accent">
      <button onClick={onComplete} aria-label={`Mark "${t.title}" as done`} className="shrink-0 text-faint transition hover:text-success">
        <CircleIcon className="size-[18px]" />
      </button>
      <Link to={`/projects/${t.project_id}?task=${t.id}`} className="min-w-0 flex-1">
        <span className="block truncate font-medium text-ink-strong">{t.title}</span>
        <span className="flex items-center gap-2 text-xs text-muted">
          <span className="truncate">{project?.title ?? "Project"}</span>
          {t.status === "blocked" && <span className="shrink-0 font-medium text-danger">Blocked</span>}
          {t.priority === "urgent" && t.status !== "blocked" && <span className="shrink-0 font-medium text-danger">Urgent</span>}
        </span>
      </Link>
      {due && <span className={`shrink-0 text-xs ${dueToneClass[due.tone]}`}>{due.text}</span>}
    </li>
  );
}

function BoardTile({ project: p }) {
  const { style } = useBackdrop(p.id);
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  return (
    <li>
      <Link to={`/projects/${p.id}`} style={style} className="backdrop group relative flex h-24 flex-col overflow-hidden rounded-lg p-3 shadow-sm">
        <span className="absolute inset-0 bg-black/20 transition group-hover:bg-black/35" />
        <span className="on-backdrop relative line-clamp-2 font-bold leading-snug">{p.title}</span>
        <span className="relative mt-auto flex items-center gap-2 text-xs text-white/90">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/25"><span className="block h-full rounded-full bg-white/90" style={{ width: `${pct}%` }} /></span>
          <span className="on-backdrop tabular-nums">{pct}%</span>
        </span>
      </Link>
    </li>
  );
}

const GUIDE_KEY = "madre-get-started-hidden";

/** First-run help for admins: five steps that tick themselves off, and a sample project to try. */
function GetStarted({ projects, members }) {
  const { me, isAdmin } = useAuth();
  const navigate = useNavigate();
  const clients = useClients();
  const sample = useCreateSampleProject();
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(GUIDE_KEY) === "1"; } catch { return false; } });
  if (!isAdmin || hidden || !projects || !members || !clients.data) return null;

  const steps = [
    { label: "Invite your team", done: members.length > 1, to: "/settings/team" },
    { label: "Add a client", done: clients.data.length > 0, to: "/clients?new=1" },
    { label: "Create a project", done: projects.length > 0, to: "/projects?new=1" },
    { label: "Add tasks to it", done: projects.some((p) => p.tasks.length > 0), to: projects[0] ? `/projects/${projects[0].id}` : "/projects" },
    { label: "Add your WhatsApp number for alerts", done: Boolean(me.whatsapp), to: "/settings/profile" },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  if (doneCount === steps.length) return null;
  const hide = () => { setHidden(true); try { localStorage.setItem(GUIDE_KEY, "1"); } catch {} };

  async function trySample() {
    try {
      const project = await sample.mutateAsync();
      toast("Sample project ready. Have a play, then delete it when you're done.");
      navigate(`/projects/${project.id}`);
    } catch (e) {
      toast(e.message, "error");
    }
  }

  return (
    <section className="relative mb-8 rounded-xl border border-line bg-surface p-4 sm:p-5" aria-label="Get started">
      <button onClick={hide} aria-label="Hide get started" className="absolute top-3 right-3 rounded p-1 text-faint hover:bg-surface-2 hover:text-ink-strong">
        <CloseIcon className="size-4" />
      </button>
      <div className="mb-3 flex items-center gap-2">
        <LightbulbIcon className="size-5 text-accent" />
        <h2 className="text-base font-semibold">Get started</h2>
        <span className="text-sm text-muted">{doneCount} of {steps.length} done</span>
      </div>
      <ol className="grid gap-1 sm:grid-cols-2">
        {steps.map((s) => (
          <li key={s.label}>
            <Link to={s.to} className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-surface-2 ${s.done ? "text-muted line-through" : "text-ink-strong"}`}>
              {s.done ? <CheckCircleIcon className="size-4 text-success" /> : <CircleIcon className="size-4 text-faint" />}
              {s.label}
            </Link>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3">
        <Button size="sm" variant="secondary" onClick={trySample} loading={sample.isPending}>Try a sample project</Button>
        <span className="text-xs text-muted">Creates a practice project with five tasks you can move around and delete later.</span>
      </div>
    </section>
  );
}
