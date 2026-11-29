// The My tasks panel: every open task assigned to you, grouped by when it's due, with a quick
// "Add a card" that drops a task into any project. Tick a card to finish it (with Undo).
import { useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { Dropdown } from "./controls.jsx";
import { CircleIcon, CloseIcon, DotsIcon, FilterIcon, InboxIcon, CalendarIcon } from "./icons.jsx";
import { toast } from "./toast.jsx";
import { Spinner } from "./ui.jsx";
import { daysFromToday, dueInfo, dueToneClass } from "../lib/format.js";
import { useCreateTask, useLookup, useMyTasks, useProjects, useUpdateTask } from "../lib/queries.js";

const GROUPS = [
  { id: "overdue", label: "Overdue", test: (d) => d !== null && d < 0, tone: "text-danger" },
  { id: "today", label: "Today", test: (d) => d === 0 },
  { id: "week", label: "Next 7 days", test: (d) => d !== null && d > 0 && d <= 7 },
  { id: "later", label: "Later", test: (d) => d !== null && d > 7 },
  { id: "none", label: "No due date", test: (d) => d === null },
];
const LAST_PROJECT = "madre-inbox-project";

export function Inbox({ onClose }) {
  const tasksQuery = useMyTasks();
  const projectsQuery = useProjects();
  const projects = useLookup(projectsQuery);
  const [projectFilter, setProjectFilter] = useState("");
  const update = useUpdateTask();

  const tasks = useMemo(
    () => (tasksQuery.data ?? []).filter((t) => t.status !== "done" && (!projectFilter || t.project_id === projectFilter)),
    [tasksQuery.data, projectFilter],
  );
  const groups = GROUPS.map((g) => ({ ...g, tasks: tasks.filter((t) => g.test(daysFromToday(t.due_date))) })).filter((g) => g.tasks.length);

  function complete(task) {
    const before = task.status;
    update.mutate({ id: task.id, status: "done" }, {
      onSuccess: () => toast(`Done: ${task.title}`, "info", { undo: () => update.mutate({ id: task.id, status: before }) }),
    });
  }

  const openProjects = (projectsQuery.data ?? []).filter((p) => p.status !== "done" && !p.archived_at);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-1.5 px-3 pt-3 pb-2">
        <InboxIcon className="size-4 text-ink-strong" />
        <h2 className="mr-auto text-base font-bold">My tasks</h2>
        <Dropdown
          label="Filter my tasks"
          width={220}
          buttonClassName={`rounded-md p-1.5 hover:bg-white/10 ${projectFilter ? "text-accent" : "text-muted"}`}
          button={<FilterIcon />}
        >
          {(close) => (
            <div className="py-1 text-sm">
              <p className="px-3 pb-1 text-xs font-semibold text-muted">Show tasks from</p>
              {[{ id: "", title: "All projects" }, ...openProjects].map((p) => (
                <button
                  key={p.id || "all"}
                  onClick={() => { setProjectFilter(p.id); close(); }}
                  className={`block w-full truncate rounded-md px-3 py-1.5 text-left hover:bg-surface-2 ${projectFilter === p.id ? "font-semibold text-accent" : ""}`}
                >
                  {p.title}
                </button>
              ))}
            </div>
          )}
        </Dropdown>
        <Dropdown label="My tasks options" width={180} buttonClassName="rounded-md p-1.5 text-muted hover:bg-white/10" button={<DotsIcon />}>
          {(close) => (
            <div className="py-1 text-sm">
              <Link to="/projects?view=timeline" onClick={close} className="flex items-center gap-2 rounded-md px-3 py-1.5 hover:bg-surface-2">
                <CalendarIcon className="size-4" />Open the planner
              </Link>
              <button onClick={() => { close(); onClose(); }} className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left hover:bg-surface-2">
                <CloseIcon className="size-4" />Close My tasks
              </button>
            </div>
          )}
        </Dropdown>
      </header>

      <div className="px-2.5"><AddCard projects={openProjects} /></div>

      <div className="mt-2.5 min-h-0 flex-1 space-y-3 overflow-y-auto px-2.5 pb-4">
        {tasksQuery.isPending ? (
          <div className="flex justify-center py-8 text-muted"><Spinner /></div>
        ) : !groups.length ? (
          <div className="rounded-lg bg-black/15 px-4 py-6 text-center text-muted">
            <p className="font-semibold text-ink-strong">All clear</p>
            <p className="mt-1 text-xs">Nothing assigned to you{projectFilter ? " in this project" : ""}.</p>
          </div>
        ) : groups.map((g) => (
          <section key={g.id}>
            <h3 className={`mb-1 px-1 text-xs font-semibold ${g.tone ?? "text-muted"}`}>
              {g.label} <span className="font-normal text-faint">{g.tasks.length}</span>
            </h3>
            <ul className="space-y-1.5">
              {g.tasks.map((t) => <InboxCard key={t.id} task={t} project={projects.get(t.project_id)} onComplete={() => complete(t)} />)}
            </ul>
          </section>
        ))}
      </div>

      <p className="mx-2.5 mb-2.5 rounded-full bg-black/20 px-3 py-1 text-center text-[11px] text-muted">
        Tasks assigned to you, from every project
      </p>
    </div>
  );
}

function InboxCard({ task: t, project, onComplete }) {
  const navigate = useNavigate();
  const due = dueInfo(t.due_date);
  return (
    <li className="group relative rounded-lg bg-card shadow-sm ring-1 ring-black/5 transition hover:ring-2 hover:ring-accent">
      <button
        onClick={onComplete}
        aria-label={`Mark "${t.title}" as done`}
        className="absolute top-2 left-2 text-faint opacity-0 transition group-hover:opacity-100 focus:opacity-100 hover:text-success"
      >
        <CircleIcon className="size-4" />
      </button>
      <button onClick={() => navigate(`/projects/${t.project_id}?task=${t.id}`)} className="block w-full px-2.5 py-2 text-left transition-[padding] group-hover:pl-7">
        <span className="block text-sm font-medium leading-snug text-ink-strong">{t.title}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted">
          <span className="truncate">{project?.title ?? "Project"}</span>
          {t.status === "blocked" && <span className="rounded bg-danger/15 px-1.5 py-0.5 font-medium text-danger">Blocked</span>}
          {["urgent", "high"].includes(t.priority) && t.status !== "blocked" && (
            <span className={`rounded px-1.5 py-0.5 font-medium ${t.priority === "urgent" ? "bg-danger/15 text-danger" : "bg-amber-500/15 text-amber-600 dark:text-amber-400"}`}>
              {t.priority === "urgent" ? "Urgent" : "High"}
            </span>
          )}
          {due && <span className={`ml-auto ${dueToneClass[due.tone]}`}>{due.text}</span>}
        </span>
      </button>
    </li>
  );
}

/** "Add a card": type a title, pick the project (remembered), Enter to add. Assigned to you. */
function AddCard({ projects }) {
  const { me } = useAuth();
  const create = useCreateTask();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState(() => { try { return localStorage.getItem(LAST_PROJECT) ?? ""; } catch { return ""; } });
  const inputRef = useRef(null);
  const project = projects.find((p) => p.id === projectId) ?? projects[0];

  async function add(e) {
    e.preventDefault();
    if (!title.trim() || !project) return;
    try {
      await create.mutateAsync({ project_id: project.id, title: title.trim(), assignee_id: me.id, status: "todo" });
      try { localStorage.setItem(LAST_PROJECT, project.id); } catch {}
      setTitle("");
      toast(`Added to ${project.title}`);
      inputRef.current?.focus();
    } catch { /* shown as a toast */ }
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="w-full rounded-lg bg-black/20 px-3 py-2 text-left text-sm text-muted ring-1 ring-white/5 hover:bg-black/30">
        Add a card
      </button>
    );
  }
  return (
    <form onSubmit={add} className="space-y-2 rounded-lg bg-card p-2 shadow-sm">
      <input
        ref={inputRef}
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        placeholder="What needs doing?"
        aria-label="New task title"
        className="w-full rounded-md bg-transparent px-2 py-1.5 text-ink-strong placeholder:text-faint focus:outline-none"
      />
      {projects.length ? (
        <select
          value={project?.id}
          onChange={(e) => setProjectId(e.target.value)}
          aria-label="Project"
          className="w-full rounded-md border border-line bg-surface-2 px-2 py-1.5 text-xs text-ink"
        >
          {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
      ) : <p className="px-2 text-xs text-muted">Create a project first.</p>}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={!title.trim() || !project || create.isPending} className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-ink disabled:opacity-50">
          Add card
        </button>
        <button type="button" onClick={() => { setOpen(false); setTitle(""); }} aria-label="Cancel" className="rounded-md p-1.5 text-muted hover:bg-surface-2">
          <CloseIcon className="size-4" />
        </button>
      </div>
    </form>
  );
}
