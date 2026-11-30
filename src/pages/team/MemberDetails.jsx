// A teammate's details: what they lead and work on, what's open, and what they've completed.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Modal } from "../../components/controls.jsx";
import { Avatar } from "../../components/ui.jsx";
import { Tag, dueLabel, dueTone } from "../../components/pane.jsx";
import { FolderIcon, CheckIcon } from "../../components/icons.jsx";
import { PROJECT_STATUSES, TASK_STATUSES, byId, projectColor } from "../../lib/constants.js";
import { formatDate, toISODate } from "../../lib/format.js";
import { hoursText } from "./memberStats.js";

const PERIODS = [
  { id: 7, label: "7 days" },
  { id: 30, label: "30 days" },
  { id: 0, label: "All" },
];

export function MemberDetails({ open, member, stats, projectsById, isMe, initialTab = "projects", onClose }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState(initialTab);
  const [taskView, setTaskView] = useState("done");
  const [period, setPeriod] = useState(30);
  useEffect(() => { if (open) { setTab(initialTab); setTaskView(initialTab === "tasks" ? "open" : "done"); } }, [open, initialTab]);
  if (!member || !stats) return null;

  const s = stats;
  const projectCount = s.activeProjects.length + s.completedProjects.length;
  const completed = period ? s.done.filter((t) => t.completed_at && Date.parse(t.completed_at) > Date.now() - period * 86_400_000) : s.done;
  const peak = Math.max(1, ...s.weeks.map((w) => w.count));
  const openTask = (t) => { onClose(); navigate(`/tasks?task=${t.id}`); };

  return (
    <Modal open={open} onClose={onClose} title={`${member.name.split(" ")[0]}'s work`} size="lg">
      {/* who */}
      <div className="mb-4 flex flex-wrap items-center gap-4 border-b border-line pb-4">
        <Avatar name={member.name} src={member.avatar_url} size={56} />
        <div className="min-w-0 flex-1">
          <div className="text-lg font-semibold tracking-tight">{member.name}{isMe && <span className="font-normal text-muted"> (you)</span>}</div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            <Tag label={member.role === "admin" ? "Admin" : "Member"} color={member.role === "admin" ? "var(--purple)" : "var(--muted)"} />
            {member.job_title && <span>{member.job_title}</span>}
          </div>
        </div>
        <a href={`mailto:${member.email}`} className="truncate text-xs text-muted hover:text-ink">{member.email}</a>
      </div>

      {/* numbers */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Stat k="Active projects" v={s.activeProjects.length} tone="var(--accent)" />
        <Stat k="Completed projects" v={s.completedProjects.length} tone="var(--green)" />
        <Stat k="Open tasks" v={s.open.length} tone="var(--orange)" sub={s.overdue ? `${s.overdue} overdue` : null} subTone="var(--red)" />
        <Stat k="Done tasks" v={s.done.length} tone="var(--green)" sub={`${s.done30} in 30 days`} />
        <Stat k="Focus, 30 days" v={hoursText(s.focusHours30)} tone="var(--purple)" sub={s.onTimeRate !== null ? `${s.onTimeRate}% on time` : null} />
      </div>

      {/* completed per week */}
      <div className="mt-4 rounded-2xl border border-line p-3.5">
        <div className="mb-2 flex items-baseline justify-between">
          <span className="text-xs font-semibold">Tasks completed per week</span>
          <span className="text-[11px] text-muted">last 8 weeks</span>
        </div>
        <div className="flex h-20 items-end gap-1.5" role="img" aria-label={`Completed per week: ${s.weeks.map((w) => `${w.label} ${w.count}`).join(", ")}`}>
          {s.weeks.map((w) => (
            <div key={w.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`Week of ${w.label}: ${w.count} completed${w.current ? " (so far)" : ""}`}>
              <span className="text-[10px] font-semibold text-muted">{w.count || ""}</span>
              <div className="w-full max-w-7 rounded-t-md" style={{ height: `${(w.count / peak) * 100}%`, minHeight: w.count ? 4 : 2, background: w.count ? "var(--accent)" : "var(--card-2)", opacity: w.current ? 0.6 : 1 }} />
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-1.5">{s.weeks.map((w) => <span key={w.label} className="flex-1 text-center text-[9px] text-faint">{w.label}</span>)}</div>
      </div>

      {/* tabs */}
      <div className="seg mt-4 mb-3">
        <button className={tab === "projects" ? "on" : ""} onClick={() => setTab("projects")}><FolderIcon className="ic sm" />Projects ({projectCount})</button>
        <button className={tab === "tasks" ? "on" : ""} onClick={() => setTab("tasks")}><CheckIcon className="ic sm" />Tasks ({s.open.length + s.done.length})</button>
      </div>

      {tab === "projects" ? (
        projectCount ? (
          <>
            <Section title="Active" items={s.activeProjects} render={(p) => <ProjectRow key={p.id} p={p} onOpen={() => { onClose(); navigate(`/projects/${p.id}`); }} />} />
            <Section title="Completed" items={s.completedProjects} render={(p) => <ProjectRow key={p.id} p={p} onOpen={() => { onClose(); navigate(`/projects/${p.id}`); }} />} />
          </>
        ) : <div className="empty">Not on any projects yet</div>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="seg">
              <button className={taskView === "done" ? "on" : ""} onClick={() => setTaskView("done")}>Completed ({s.done.length})</button>
              <button className={taskView === "open" ? "on" : ""} onClick={() => setTaskView("open")}>Open ({s.open.length})</button>
            </div>
            {taskView === "done" && (
              <div className="seg ml-auto">
                {PERIODS.map((p) => <button key={p.id} className={period === p.id ? "on" : ""} onClick={() => setPeriod(p.id)}>{p.label}</button>)}
              </div>
            )}
          </div>
          {taskView === "done" ? (
            completed.length
              ? <div className="space-y-1.5">{completed.map((t) => <DoneRow key={t.id} t={t} project={projectsById.get(t.project_id)} onOpen={() => openTask(t)} />)}</div>
              : <div className="empty">Nothing completed {period ? `in the last ${period} days` : "yet"}</div>
          ) : (
            s.open.length
              ? <div className="space-y-1.5">{s.open.map((t) => <OpenRow key={t.id} t={t} project={projectsById.get(t.project_id)} onOpen={() => openTask(t)} />)}</div>
              : <div className="empty">No open tasks</div>
          )}
        </>
      )}
    </Modal>
  );
}

function Stat({ k, v, tone, sub, subTone }) {
  return (
    <div className="stat !min-w-0">
      <div className="k">{k}</div>
      <div className="v" style={{ color: tone }}>{v}</div>
      {sub && <div className="mt-0.5 text-[11px]" style={{ color: subTone ?? "var(--muted)" }}>{sub}</div>}
    </div>
  );
}

function Section({ title, items, render }) {
  if (!items.length) return null;
  return (
    <div className="mb-4">
      <div className="mb-1.5 px-1 text-[11px] font-semibold text-muted">{title} · {items.length}</div>
      <div className="space-y-1.5">{items.map(render)}</div>
    </div>
  );
}

function Row({ onOpen, children }) {
  return (
    <button onClick={onOpen} className="flex w-full items-center gap-3 rounded-2xl border border-line bg-[var(--card)] px-3.5 py-2.5 text-left transition hover:bg-[var(--hl)]">
      {children}
    </button>
  );
}

function ProjectRow({ p, onOpen }) {
  const status = byId(PROJECT_STATUSES, p.status);
  return (
    <Row onOpen={onOpen}>
      <span className="size-2.5 shrink-0 rounded-full" style={{ background: projectColor(p.id) }} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{p.title}</span>
        <span className="block truncate text-[11px] text-muted">
          {p.leads ? "Leads · " : ""}{p.taskCount} {p.taskCount === 1 ? "task" : "tasks"}{p.theirs ? `, ${p.theirs} theirs` : ""}{p.due_date ? ` · Due ${formatDate(p.due_date, { year: true })}` : ""}
        </span>
      </span>
      <Tag label={status.label} color={status.color} />
      <span className="w-12 shrink-0 text-right">
        <span className="block text-sm font-bold tabular-nums">{p.progress}%</span>
        <span className="block text-[10px] text-muted">done</span>
      </span>
    </Row>
  );
}

function OpenRow({ t, project, onOpen }) {
  const status = byId(TASK_STATUSES, t.status);
  const tone = dueTone(t.due_date, false);
  return (
    <Row onOpen={onOpen}>
      <span className="size-2.5 shrink-0 rounded-full" style={{ background: projectColor(t.project_id) }} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{t.title}</span>
        <span className="block truncate text-[11px] text-muted">{project?.title ?? "Project"}</span>
      </span>
      <Tag label={status.label} color={status.color} />
      <span className={`w-20 shrink-0 text-right text-[11px] ${tone === "late" ? "font-semibold text-[var(--red)]" : tone === "today" ? "font-semibold text-[var(--orange)]" : "text-muted"}`}>
        {t.due_date ? dueLabel(t.due_date) : "No date"}
      </span>
    </Row>
  );
}

function DoneRow({ t, project, onOpen }) {
  const doneOn = t.completed_at ? toISODate(new Date(t.completed_at)) : null;
  const late = doneOn && t.due_date && doneOn > t.due_date
    ? Math.round((Date.parse(doneOn) - Date.parse(t.due_date)) / 86_400_000) : 0;
  return (
    <Row onOpen={onOpen}>
      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-[var(--green)] text-white"><CheckIcon className="ic xs" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{t.title}</span>
        <span className="block truncate text-[11px] text-muted">{project?.title ?? "Project"}{t.due_date ? ` · due ${formatDate(t.due_date)}` : ""}</span>
      </span>
      {t.due_date && doneOn && (late ? <span className="prio urgent">{late}d late</span> : <span className="tag"><i style={{ background: "var(--green)" }} />On time</span>)}
      <span className="w-16 shrink-0 text-right text-[11px] text-muted">{doneOn ? formatDate(doneOn) : "—"}</span>
    </Row>
  );
}
