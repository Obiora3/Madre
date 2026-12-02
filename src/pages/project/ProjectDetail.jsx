import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { Avatar, Button, Card, EmptyState, ErrorText, Spinner } from "../../components/ui.jsx";
import { ConfirmDialog, DateButton, MemberSelect, PillSelect, ProgressBar, ViewSwitcher } from "../../components/controls.jsx";
import { Kanban } from "../../components/Kanban.jsx";
import { CommentThread } from "../../components/Comments.jsx";
import { ArrowLeftIcon, BoardIcon, FileIcon, LayersIcon, ListIcon, MessageIcon, PencilIcon, PlusIcon, TrashIcon } from "../../components/icons.jsx";
import { ApplyTemplateDialog } from "../../components/TaskTemplates.jsx";
import { toast } from "../../components/toast.jsx";
import { toastTrashed } from "../../components/trashToast.js";
import { useQueryClient } from "@tanstack/react-query";
import { PRIORITIES, PROJECT_STATUSES, TASK_STATUSES, byId } from "../../lib/constants.js";
import { dueInfo, dueToneClass, formatMoney } from "../../lib/format.js";
import {
  useClients, useComments, useDeleteProject, useDeleteTask, useFiles, useLookup, useMembers, useProject,
  useProjectTime, useSaveProject, useSaveTask, useTaskTemplates, useTasks,
} from "../../lib/queries.js";
import { formatMinutes } from "../../lib/constants.js";
import { ActivityPanel } from "./ActivityPanel.jsx";
import { FilesPanel } from "./FilesPanel.jsx";
import { ProjectForm } from "../projects/ProjectForm.jsx";
import { QuickAdd, TaskList } from "./TaskList.jsx";
import { TaskDialog } from "./TaskDialog.jsx";
import { TaskBadges } from "../../components/Subtasks.jsx";

const TABS = ["tasks", "discussion", "files", "activity"];

const TASK_VIEWS = [
  { id: "list", label: "List", icon: ListIcon },
  { id: "board", label: "Board", icon: BoardIcon },
];

export function ProjectDetail() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "board" ? "board" : "list";
  const tab = TABS.includes(params.get("tab")) ? params.get("tab") : "tasks";
  const openTaskId = params.get("task"); // a task id, or "new"
  const [mineOnly, setMineOnly] = useState(false);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const projectQuery = useProject(projectId);
  const tasksQuery = useTasks(projectId);
  const membersQuery = useMembers();
  const members = membersQuery.data ?? [];
  const memberById = useLookup(membersQuery);
  const clients = useLookup(useClients());

  const saveProject = useSaveProject();
  const deleteProject = useDeleteProject();
  const saveTask = useSaveTask(projectId);
  const deleteTask = useDeleteTask(projectId);
  const commentsQuery = useComments(projectId);
  const fileCount = useFiles(projectId).data?.length;
  const templates = useTaskTemplates();
  const [applying, setApplying] = useState(false);

  const project = projectQuery.data;
  const allTasks = tasksQuery.data ?? [];
  const timeByTask = useProjectTime(projectId).data;
  const loggedMinutes = [...(timeByTask?.values() ?? [])].reduce((a, b) => a + b, 0);
  const estimatedMinutes = allTasks.reduce((sum, t) => sum + (t.estimate_minutes ?? 0), 0);
  const tasks = useMemo(
    () => (mineOnly ? allTasks.filter((t) => t.assignee_id === me.id) : allTasks),
    [allTasks, mineOnly, me.id],
  );

  const comments = commentsQuery.data ?? [];
  const projectComments = useMemo(() => comments.filter((c) => !c.task_id), [comments]);
  const commentCounts = useMemo(() => {
    const counts = new Map();
    for (const c of comments) if (c.task_id) counts.set(c.task_id, (counts.get(c.task_id) ?? 0) + 1);
    return counts;
  }, [comments]);
  const commentHandlers = (taskId = null) => ({ projectId, taskId });

  const setParam = (key, value) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (value) next.set(key, value); else next.delete(key);
      return next;
    }, { replace: key === "view" || key === "tab" });

  const updateProject = (fields) => saveProject.mutate({ id: project.id, ...fields });
  const updateTask = (id, fields) => saveTask.mutate({ id, ...fields });
  const nextPosition = () => Math.max(0, ...allTasks.map((t) => t.position)) + 1;
  const createTask = (fields) => saveTask.mutateAsync({ position: nextPosition(), ...fields });

  async function removeProject() {
    try {
      const result = await deleteProject.mutateAsync(project.id);
      toastTrashed(queryClient, "project", project.id, result, "Project");
      navigate("/projects", { replace: true });
    } catch {
      setDeleting(false);
    }
  }

  if (projectQuery.isPending) return <div className="flex justify-center py-16 text-muted"><Spinner /></div>;
  if (projectQuery.error) return <ErrorText error={projectQuery.error} />;
  if (!project) {
    return (
      <EmptyState title="Project not found" action={<Link to="/projects" className="font-medium text-accent">Back to projects</Link>}>
        It may have been deleted, or the link is wrong.
      </EmptyState>
    );
  }

  const client = clients.get(project.client_id);
  const doneCount = allTasks.filter((t) => t.status === "done").length;
  const openTask = openTaskId && openTaskId !== "new" ? allTasks.find((t) => t.id === openTaskId) : null;
  const projectDue = dueInfo(project.due_date, project.status === "done");

  return (
    <>
      <Link to="/projects" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeftIcon className="size-4" />Projects
      </Link>

      {/* ── header ── */}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight">{project.title}</h1>
          <p className="mt-0.5 text-muted">
            {client?.name ?? "No client"}
            {projectDue && project.status !== "done" && (
              <> · <span className={dueToneClass[projectDue.tone]}>
                {projectDue.tone === "overdue" ? projectDue.text
                  : `Due ${["Today", "Tomorrow"].includes(projectDue.text) ? projectDue.text.toLowerCase() : projectDue.text}`}
              </span></>
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            to={`/projects/${project.id}/report`}
            className="btn sm"
          >
            <FileIcon className="size-4" />Report
          </Link>
          <Button variant="secondary" size="sm" onClick={() => setEditing(true)}><PencilIcon className="size-4" />Edit</Button>
          <Button variant="secondary" size="sm" onClick={() => setDeleting(true)} aria-label="Delete project" title="Delete project">
            <TrashIcon className="size-4" />
          </Button>
        </div>
      </div>

      {/* ── summary ── */}
      <Card className="mb-6 grid grid-cols-2 gap-x-4 gap-y-4 p-4 sm:grid-cols-3 lg:grid-cols-6">
        <Meta label="Status">
          <PillSelect label="Project status" options={PROJECT_STATUSES} value={project.status} onChange={(status) => updateProject({ status })} />
        </Meta>
        <Meta label="Priority">
          <PillSelect label="Project priority" options={PRIORITIES} value={project.priority} onChange={(priority) => updateProject({ priority })} />
        </Meta>
        <Meta label="Owner">
          <MemberSelect members={members} value={project.owner_id} onChange={(owner_id) => updateProject({ owner_id })} label="Owner" showName />
        </Meta>
        <Meta label="Start">
          <DateButton value={project.start_date} onChange={(start_date) => updateProject({ start_date })} label="Start date" done />
        </Meta>
        <Meta label="Due">
          <DateButton value={project.due_date} onChange={(due_date) => updateProject({ due_date })} done={project.status === "done"} />
        </Meta>
        <Meta label={`Progress · ${doneCount}/${allTasks.length}`}>
          <div className="pt-2"><ProgressBar done={doneCount} total={allTasks.length} /></div>
        </Meta>
        {(project.description || project.budget != null || loggedMinutes > 0 || estimatedMinutes > 0) && (
          <div className="col-span-full flex flex-wrap gap-x-8 gap-y-2 border-t border-line pt-3">
            {project.description && <p className="max-w-3xl flex-1 whitespace-pre-line text-muted">{project.description}</p>}
            {project.budget != null && (
              <p className="text-muted">Budget <span className="font-medium text-ink">{formatMoney(project.budget)}</span></p>
            )}
            {(loggedMinutes > 0 || estimatedMinutes > 0) && (
              <p className="text-muted" title="Time logged on this project's tasks, against the total of their estimates">
                Time <span className={`font-medium ${estimatedMinutes && loggedMinutes > estimatedMinutes ? "text-danger" : "text-ink"}`}>{formatMinutes(loggedMinutes)}</span>
                {estimatedMinutes > 0 && <> of {formatMinutes(estimatedMinutes)} estimated</>}
              </p>
            )}
          </div>
        )}
      </Card>

      {/* ── tabs ── */}
      <div role="tablist" aria-label="Project sections" className="-mx-4 mb-4 flex gap-1 overflow-x-auto border-b border-line px-4 md:mx-0 md:px-0">
        {[
          ["tasks", "Tasks", allTasks.length],
          ["discussion", "Discussion", projectComments.length],
          ["files", "Files", fileCount],
          ["activity", "Activity"],
        ].map(([id, label, count]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setParam("tab", id === "tasks" ? "" : id)}
            className={`-mb-px shrink-0 border-b-2 px-3 py-2 font-medium transition ${
              tab === id ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {label}
            {count > 0 && <span className="ml-1.5 rounded-full bg-surface-2 px-1.5 py-0.5 text-xs text-muted">{count}</span>}
          </button>
        ))}
      </div>

      {tab === "discussion" && (
        <div className="max-w-3xl">
          <CommentThread
            comments={projectComments}
            members={members}
            {...commentHandlers()}
            placeholder="Share an update or ask the team…"
            emptyText="No discussion yet. Comments on individual tasks appear on those tasks."
          />
        </div>
      )}
      {tab === "files" && <FilesPanel projectId={projectId} />}
      {tab === "activity" && (
        <div className="max-w-3xl">
          <ActivityPanel projectId={projectId} members={members} tasks={allTasks} onOpenTask={(id) => setParam("task", id)} />
        </div>
      )}

      {tab === "tasks" && (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} className="accent-[var(--accent)]" />
              Only mine
            </label>
            <ViewSwitcher views={TASK_VIEWS} value={view} onChange={(v) => setParam("view", v === "list" ? "" : v)} />
            {templates.data !== null && (
              <button className="btn sm" onClick={() => setApplying(true)} title="Add a ready-made list of tasks">
                <LayersIcon className="size-4" />From template
              </button>
            )}
            <Button size="sm" onClick={() => setParam("task", "new")}><PlusIcon className="size-4" />Add task</Button>
          </div>
          <ApplyTemplateDialog open={applying} project={project} templates={templates.data ?? []} onClose={() => setApplying(false)} />
    
          {tasksQuery.isPending ? (
            <div className="flex justify-center py-10 text-muted"><Spinner /></div>
          ) : tasksQuery.error ? (
            <ErrorText error={tasksQuery.error} />
          ) : view === "board" ? (
            <Kanban
              columns={TASK_STATUSES}
              items={tasks}
              onMove={(t, status) => updateTask(t.id, { status })}
              renderCard={(t) => (
                <TaskCard task={t} assignee={memberById.get(t.assignee_id)} comments={commentCounts.get(t.id)} onOpen={() => setParam("task", t.id)} />
              )}
              footer={(col) => <QuickAdd bordered={false} onAdd={(title) => createTask({ title, status: col.id })} placeholder="Add" />}
            />
          ) : (
            <TaskList
              tasks={tasks}
              members={members}
              onUpdate={updateTask}
              onCreate={createTask}
              onOpen={(id) => setParam("task", id)}
              commentCounts={commentCounts}
            />
          )}
        </>
      )}

      <TaskDialog
        open={Boolean(openTaskId) && (openTaskId === "new" || Boolean(openTask))}
        task={openTask}
        members={members}
        onClose={() => setParam("task", null)}
        onSave={(fields) => saveTask.mutateAsync(fields.id ? fields : { position: nextPosition(), ...fields })}
        onDelete={(id) => deleteTask.mutateAsync(id)}
        saving={saveTask.isPending}
        deleting={deleteTask.isPending}
        comments={openTask ? comments.filter((c) => c.task_id === openTask.id) : []}
        commentHandlers={openTask ? commentHandlers(openTask.id) : null}
      />

      <ProjectForm open={editing} onClose={() => setEditing(false)} project={project} />

      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={removeProject}
        busy={deleteProject.isPending}
        title="Delete project?"
      >
        “{project.title}” and its {allTasks.length} {allTasks.length === 1 ? "task" : "tasks"} will move to the Trash. You can
        restore them from Settings → Trash for 30 days.
      </ConfirmDialog>
    </>
  );
}

function Meta({ label, children }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-xs font-medium text-muted">{label}</p>
      {children}
    </div>
  );
}

function TaskCard({ task: t, assignee, comments, onOpen }) {
  const done = t.status === "done";
  const due = dueInfo(t.due_date, done);
  const priority = byId(PRIORITIES, t.priority);
  return (
    <button onClick={onOpen} className="block w-full p-3 text-left">
      <p className={`leading-snug ${done ? "text-muted line-through" : "font-medium"}`}>{t.title}</p>
      <div className="mt-2 flex items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 text-muted">
          <span className="size-2 rounded-full" style={{ background: priority.color }} />{priority.label}
        </span>
        <span className="ml-auto flex items-center gap-2">
          <TaskBadges task={t} />
          {comments > 0 && (
            <span className="inline-flex items-center gap-0.5 text-muted" title={`${comments} comments`}>
              <MessageIcon className="size-3.5" />{comments}
            </span>
          )}
          {due && <span className={dueToneClass[due.tone]}>{due.text}</span>}
          {assignee && <Avatar name={assignee.name} src={assignee.avatar_url} size={22} />}
        </span>
      </div>
    </button>
  );
}
