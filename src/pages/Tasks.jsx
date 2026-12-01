// Tasks, built to the Pane sample: one board across every project (To do, In progress,
// In review, Done), stats, filters, Board/List, and drag-and-drop with a floating tilted card.
// Madre additions (decisions): client tag on cards, red Blocked badge (blocked tasks sit in In progress).
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { Avatar, Button, ErrorText, PageHeader, Spinner } from "../components/ui.jsx";
import {
  BoardIcon, CalendarIcon, CheckIcon, ChevronDownIcon, FlagIcon, FolderIcon, ListIcon, MessageIcon, PlusIcon, SearchIcon,
} from "../components/icons.jsx";
import { toast } from "../components/toast.jsx";
import { TaskEditor } from "../components/TaskEditor.jsx";
import { TaskBadges } from "../components/Subtasks.jsx";
import { PriorityBadge, ProjectTag, Tag, dueLabel, dueTone } from "../components/pane.jsx";
import { BOARD_COLUMNS, TASK_STATUSES, boardColumnOf, byId } from "../lib/constants.js";
import { addDays, formatDate, toISODate, today } from "../lib/format.js";
import { useAllTasks, useClients, useLookup, useMembers, useProjects, useSaveAnyTask } from "../lib/queries.js";

const DONE_SHOWN = 40; // the Done column shows the most recent; "Show all" reveals the rest
const commentCount = (t) => t.comments?.[0]?.count ?? 0;

export function Tasks() {
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const tasksQuery = useAllTasks();
  const projectsQuery = useProjects();
  const projects = useLookup(projectsQuery);
  const clients = useLookup(useClients());
  const members = useLookup(useMembers());
  const save = useSaveAnyTask();
  const [editing, setEditing] = useState(null); // task | { defaults } | null
  const [showAllDone, setShowAllDone] = useState(false);

  const view = params.get("view") === "list" ? "list" : "board";
  const f = { project: params.get("project") ?? "", mine: params.get("mine") === "1", priority: params.get("priority") ?? "", q: params.get("q") ?? "" };
  const setParam = (key, value) => setParams((p) => {
    const next = new URLSearchParams(p);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  }, { replace: true });

  // ?task=<id> (from search) and ?new=1 (from the + button / N key) open the editor.
  useEffect(() => {
    const id = params.get("task");
    if (id && tasksQuery.data) {
      const t = tasksQuery.data.find((x) => x.id === id);
      if (t) setEditing(t);
      setParam("task", "");
    }
    if (params.get("new")) { setEditing({ defaults: { assignee_id: me.id } }); setParam("new", ""); }
  }, [params, tasksQuery.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = tasksQuery.data ?? [];
  const list = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    return all.filter((t) =>
      (!f.project || t.project_id === f.project) &&
      (!f.mine || t.assignee_id === me.id) &&
      (!f.priority || (f.priority === "blocked" ? t.status === "blocked" : t.priority === f.priority)) &&
      (!q || t.title.toLowerCase().includes(q)
        || projects.get(t.project_id)?.title.toLowerCase().includes(q)
        || members.get(t.assignee_id)?.name.toLowerCase().includes(q)
        || clients.get(projects.get(t.project_id)?.client_id)?.name.toLowerCase().includes(q)));
  }, [all, f.project, f.mine, f.priority, f.q, me.id, projects, members, clients]);

  const tk = toISODate(today());
  const weekEnd = toISODate(addDays(today(), 7));
  const weekAgo = Date.now() - 7 * 86_400_000;
  const open = all.filter((t) => t.status !== "done");
  const projectCount = new Set(open.map((t) => t.project_id)).size;

  function move(task, column, beforeId, columnItems) {
    const others = columnItems.filter((t) => t.id !== task.id);
    const idx = beforeId ? others.findIndex((t) => t.id === beforeId) : -1;
    let position;
    if (idx === -1) position = (others.at(-1)?.position ?? 0) + 1;
    else if (idx === 0) position = (others[0].position ?? 0) - 1;
    else position = ((others[idx - 1].position ?? 0) + (others[idx].position ?? 0)) / 2;

    const sameColumn = boardColumnOf(task.status) === column;
    const status = sameColumn ? task.status : column;
    if (sameColumn && position === task.position) return;
    const before = { status: task.status, position: task.position };
    save.mutate({ id: task.id, status, position }, {
      onSuccess: () => {
        if (status === "done" && before.status !== "done") {
          toast(`Done: ${task.title}`, "info", { undo: () => save.mutate({ id: task.id, ...before }) });
        }
      },
    });
  }

  function toggle(task) {
    const before = task.status;
    const status = before === "done" ? "todo" : "done";
    save.mutate({ id: task.id, status }, {
      onSuccess: () => status === "done" && toast(`Done: ${task.title}`, "info", { undo: () => save.mutate({ id: task.id, status: before }) }),
    });
  }

  const projectName = f.project ? projects.get(f.project)?.title ?? "Project" : "All projects";
  const prioName = { "": "Any priority", urgent: "Urgent", high: "High", medium: "Medium", low: "Low", blocked: "Blocked" }[f.priority];

  return (
    <>
      <PageHeader
        title="Tasks"
        subtitle={`${open.length} open across ${projectCount} project${projectCount === 1 ? "" : "s"}`}
        actions={
          <>
            <div className="seg" role="tablist">
              <button role="tab" aria-selected={view === "board"} className={view === "board" ? "on" : ""} onClick={() => setParam("view", "")}><BoardIcon className="ic sm" />Board</button>
              <button role="tab" aria-selected={view === "list"} className={view === "list" ? "on" : ""} onClick={() => setParam("view", "list")}><ListIcon className="ic sm" />List</button>
            </div>
            <Button onClick={() => setEditing({ defaults: { assignee_id: me.id, project_id: f.project } })}><PlusIcon className="ic sm" />New task</Button>
          </>
        }
      />

      <div className="stats">
        <div className="stat"><div className="k">Open</div><div className="v">{open.length}</div></div>
        <div className="stat"><div className="k">Due this week</div><div className="v">{open.filter((t) => t.due_date && t.due_date >= tk && t.due_date <= weekEnd).length}</div></div>
        <div className="stat"><div className="k">Overdue</div><div className="v">{open.filter((t) => t.due_date && t.due_date < tk).length}</div></div>
        <div className="stat"><div className="k">Done this week</div><div className="v">{all.filter((t) => t.completed_at && Date.parse(t.completed_at) > weekAgo).length}</div></div>
      </div>

      <div className="filters glass">
        <label className={`fsel ${f.project ? "on" : ""}`}>
          <FolderIcon className="ic sm" />{projectName}<ChevronDownIcon className="ic xs" />
          <select value={f.project} onChange={(e) => setParam("project", e.target.value)} aria-label="Filter by project">
            <option value="">All projects</option>
            {(projectsQuery.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </label>
        <button className={`fsel ${f.mine ? "on" : ""}`} onClick={() => setParam("mine", f.mine ? "" : "1")} aria-pressed={f.mine}>
          <Avatar name={me.name} src={me.avatar_url} size={18} />Mine only
        </button>
        <label className={`fsel ${f.priority ? "on" : ""}`}>
          <FlagIcon className="ic sm" />{prioName}<ChevronDownIcon className="ic xs" />
          <select value={f.priority} onChange={(e) => setParam("priority", e.target.value)} aria-label="Filter by priority">
            <option value="">Any priority</option>
            <option value="urgent">Urgent</option><option value="high">High</option><option value="medium">Medium</option>
            <option value="low">Low</option><option value="blocked">Blocked</option>
          </select>
        </label>
        <div className="fsearch">
          <SearchIcon className="ic sm" />
          <input value={f.q} onChange={(e) => setParam("q", e.target.value)} placeholder="Filter by title, project or person" aria-label="Filter tasks" />
        </div>
      </div>

      {tasksQuery.isPending ? (
        <div className="flex justify-center py-16 text-muted"><Spinner /></div>
      ) : tasksQuery.error ? (
        <ErrorText error={tasksQuery.error} />
      ) : view === "board" ? (
        <Board
          tasks={list}
          projects={projects}
          clients={clients}
          members={members}
          showAllDone={showAllDone}
          onShowAllDone={() => setShowAllDone(true)}
          onOpen={setEditing}
          onAdd={(status) => setEditing({ defaults: { status, assignee_id: me.id, project_id: f.project } })}
          onMove={move}
        />
      ) : (
        <TaskList tasks={list} projects={projects} members={members} onOpen={setEditing} onToggle={toggle} />
      )}

      <TaskEditor
        open={Boolean(editing)}
        task={editing && editing.id ? editing : null}
        defaults={editing?.defaults}
        onClose={() => setEditing(null)}
      />
    </>
  );
}

function sortColumn(items, column) {
  if (column === "done") return [...items].sort((a, b) => Date.parse(b.completed_at ?? 0) - Date.parse(a.completed_at ?? 0));
  return [...items].sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || Date.parse(a.created_at) - Date.parse(b.created_at));
}

function Board({ tasks, projects, clients, members, showAllDone, onShowAllDone, onOpen, onAdd, onMove }) {
  const columns = BOARD_COLUMNS.map((c) => ({ ...c, items: sortColumn(tasks.filter((t) => boardColumnOf(t.status) === c.id), c.id) }));
  const byIdMap = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const boardRef = useRef(null);
  const latest = useRef({ columns, byIdMap, onMove });
  latest.current = { columns, byIdMap, onMove };
  const suppressClick = useRef(false);

  // Pointer-based drag (mouse and touch) with the sample's floating, tilted ghost card.
  useEffect(() => {
    let drag = null;
    const down = (e) => {
      const card = e.target.closest(".tcard");
      if (!card || e.button !== 0 || !boardRef.current?.contains(card)) return;
      drag = { card, id: card.dataset.id, x: e.clientX, y: e.clientY, started: false };
    };
    const move = (e) => {
      if (!drag) return;
      if (!drag.started) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
        const r = drag.card.getBoundingClientRect();
        drag.started = true; drag.dx = drag.x - r.left; drag.dy = drag.y - r.top;
        drag.ghost = drag.card.cloneNode(true);
        drag.ghost.classList.add("ghost");
        Object.assign(drag.ghost.style, { width: `${r.width}px`, left: "0", top: "0" });
        document.body.appendChild(drag.ghost);
        drag.card.classList.add("dragging");
        document.body.classList.add("is-dragging");
      }
      e.preventDefault();
      drag.ghost.style.transform = `translate(${e.clientX - drag.dx}px, ${e.clientY - drag.dy}px) rotate(3deg)`;
      const col = document.elementFromPoint(e.clientX, e.clientY)?.closest(".col");
      boardRef.current?.querySelectorAll(".col").forEach((c) => c.classList.toggle("over", c === col));
      drag.col = col;
      const b = boardRef.current;
      if (b) { const br = b.getBoundingClientRect(); if (e.clientX > br.right - 40) b.scrollLeft += 12; else if (e.clientX < br.left + 40) b.scrollLeft -= 12; }
    };
    const end = (e, cancel) => {
      if (!drag) return;
      const d = drag; drag = null;
      if (!d.started) return;
      suppressClick.current = true; setTimeout(() => { suppressClick.current = false; }, 50);
      d.ghost.remove(); d.card.classList.remove("dragging"); document.body.classList.remove("is-dragging");
      boardRef.current?.querySelectorAll(".col").forEach((c) => c.classList.remove("over"));
      if (cancel || !d.col) return;
      const before = [...d.col.querySelectorAll(".tcard:not(.dragging)")].find((c) => e.clientY < c.getBoundingClientRect().top + c.offsetHeight / 2);
      const { columns: cols, byIdMap: map, onMove: mv } = latest.current;
      const column = cols.find((c) => c.id === d.col.dataset.col);
      const task = map.get(d.id);
      if (column && task) mv(task, column.id, before?.dataset.id, column.items);
    };
    const up = (e) => end(e, false);
    const cancel = (e) => end(e, true);
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointermove", move, { passive: false });
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", cancel);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", cancel);
    };
  }, []);

  return (
    <div className="board" ref={boardRef}>
      {columns.map((c) => {
        const shown = c.id === "done" && !showAllDone ? c.items.slice(0, DONE_SHOWN) : c.items;
        return (
          <div key={c.id} className="col glass" data-col={c.id}>
            <div className="col-h">
              <i style={{ background: c.color }} />{c.label}<span className="n">{c.items.length}</span>
              <button className="add" onClick={() => onAdd(c.id)} aria-label={`Add to ${c.label}`}><PlusIcon className="ic sm" /></button>
            </div>
            <div className="cards">
              {shown.length ? shown.map((t) => (
                <Card
                  key={t.id}
                  task={t}
                  project={projects.get(t.project_id)}
                  client={clients.get(projects.get(t.project_id)?.client_id)}
                  assignee={members.get(t.assignee_id)}
                  onOpen={() => { if (!suppressClick.current) onOpen(t); }}
                />
              )) : <div className="empty">Drop tasks here</div>}
              {shown.length < c.items.length && (
                <button className="btn sm ghost" onClick={onShowAllDone}>Show all {c.items.length}</button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Card({ task: t, project, client, assignee, onOpen }) {
  const done = t.status === "done";
  const tone = dueTone(t.due_date, done);
  const comments = commentCount(t);
  return (
    <article
      className={`tcard ${done ? "done" : ""}`}
      data-id={t.id}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }}
    >
      <div className="tags">
        <ProjectTag project={project} />
        {client && <Tag label={client.name} />}
        <PriorityBadge priority={t.priority} status={t.status} />
      </div>
      <div className="tt">{done && <CheckIcon className="ic sm" />}<span>{t.title}</span></div>
      <div className="tfoot">
        {done ? (
          t.completed_at && <span className="due"><CheckIcon className="ic xs" />{formatDate(toISODate(new Date(t.completed_at)))}</span>
        ) : (
          t.due_date && <span className={`due ${tone}`}><CalendarIcon className="ic xs" />{dueLabel(t.due_date)}</span>
        )}
        {comments > 0 && <span className="due"><MessageIcon className="ic xs" />{comments}</span>}
        <TaskBadges task={t} />
        {assignee && <Avatar name={assignee.name} src={assignee.avatar_url} size={24} />}
      </div>
    </article>
  );
}

function TaskList({ tasks, projects, members, onOpen, onToggle }) {
  const order = { todo: 0, in_progress: 1, blocked: 1, review: 2, done: 3 };
  const sorted = [...tasks].sort((a, b) => order[a.status] - order[b.status] || (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
  const tk = toISODate(today());
  return (
    <section className="card glass" style={{ overflowX: "auto" }}>
      <table className="ltable">
        <thead><tr><th /><th>Task</th><th>Project</th><th>Status</th><th>Priority</th><th>Due</th><th>Owner</th></tr></thead>
        <tbody>
          {sorted.length ? sorted.map((t) => {
            const done = t.status === "done";
            const s = byId(TASK_STATUSES, t.status);
            const who = members.get(t.assignee_id);
            return (
              <tr key={t.id} onClick={() => onOpen(t)}>
                <td style={{ width: 36 }}>
                  <button className={`chk ${done ? "on" : ""}`} onClick={(e) => { e.stopPropagation(); onToggle(t); }} aria-label={done ? "Mark not done" : "Mark done"}>
                    {done && <CheckIcon className="ic xs" />}
                  </button>
                </td>
                <td>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontWeight: 600, ...(done && { textDecoration: "line-through", color: "var(--muted)" }) }}>{t.title}</span>
                    <TaskBadges task={t} />
                  </span>
                </td>
                <td><ProjectTag project={projects.get(t.project_id)} /></td>
                <td><span className="status-pill"><i style={{ background: s.color }} />{s.label}</span></td>
                <td>{(t.status === "blocked" || ["urgent", "high"].includes(t.priority)) ? <PriorityBadge priority={t.priority} status={t.status} /> : <span className="muted">{t.priority === "medium" ? "Medium" : t.priority === "low" ? "Low" : "—"}</span>}</td>
                <td className={!done && t.due_date && t.due_date < tk ? "delta-down" : ""}>{dueLabel(t.due_date) || <span className="muted">—</span>}</td>
                <td>{who ? <Avatar name={who.name} src={who.avatar_url} size={24} /> : <span className="muted">—</span>}</td>
              </tr>
            );
          }) : (
            <tr><td colSpan={7} className="muted" style={{ textAlign: "center", padding: 30 }}>No tasks match these filters</td></tr>
          )}
        </tbody>
      </table>
    </section>
  );
}
