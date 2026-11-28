// Calendar, built to the Pane sample: a month grid of due dates coloured by project, today's
// schedule (meetings), and the selected day's tasks with "+ Add".
import { useMemo, useState } from "react";
import { useAuth } from "../auth/AuthProvider.jsx";
import { Button, PageHeader } from "../components/ui.jsx";
import { CheckIcon, ChevronRightIcon } from "../components/icons.jsx";
import { TaskEditor } from "../components/TaskEditor.jsx";
import { EventDialog } from "../components/EventDialog.jsx";
import { PriorityBadge, ProjectTag, dueLabel } from "../components/pane.jsx";
import { toast } from "../components/toast.jsx";
import { projectColor } from "../lib/constants.js";
import { addDays, formatDate, toISODate, today } from "../lib/format.js";
import { startOfTodayISO, useAllTasks, useLookup, useMyEvents, useProjects, useSaveAnyTask } from "../lib/queries.js";

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const fmtTime = (d) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const ChevronLeft = (p) => <ChevronRightIcon {...p} style={{ transform: "scaleX(-1)" }} />;

export function Calendar() {
  const { me } = useAuth();
  const tasks = useAllTasks();
  const projects = useLookup(useProjects());
  const save = useSaveAnyTask();
  const [month, setMonth] = useState(() => { const d = today(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [sel, setSel] = useState(() => toISODate(today()));
  const [editing, setEditing] = useState(null);
  const [eventDialog, setEventDialog] = useState(null);

  const tomorrow = new Date(); tomorrow.setHours(24, 0, 0, 0);
  const todayEvents = useMyEvents(startOfTodayISO(), tomorrow.toISOString());
  const tk = toISODate(today());

  const days = useMemo(() => {
    const start = addDays(month, -((month.getDay() + 6) % 7));
    return Array.from({ length: 42 }, (_, i) => addDays(start, i));
  }, [month]);

  const byDay = useMemo(() => {
    const m = new Map();
    for (const t of tasks.data ?? []) if (t.due_date) m.set(t.due_date, [...(m.get(t.due_date) ?? []), t]);
    return m;
  }, [tasks.data]);

  const selTasks = byDay.get(sel) ?? [];
  const selLabel = dueLabel(sel);
  const selTitle = selLabel === formatDate(sel) ? selLabel : `${selLabel} · ${formatDate(sel)}`;
  const monthName = month.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const now = new Date();

  function toggle(t) {
    const before = t.status;
    const status = before === "done" ? "todo" : "done";
    save.mutate({ id: t.id, status }, {
      onSuccess: () => status === "done" && toast(`Done: ${t.title}`, "info", { undo: () => save.mutate({ id: t.id, status: before }) }),
    });
  }

  return (
    <>
      <PageHeader
        title="Calendar"
        subtitle="Due dates and today's schedule"
        actions={
          <>
            <Button variant="secondary" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft className="ic sm" /></Button>
            <Button variant="secondary" onClick={() => { const d = today(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); setSel(toISODate(d)); }}>Today</Button>
            <Button variant="secondary" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRightIcon className="ic sm" /></Button>
          </>
        }
      />
      <div className="cal-layout">
        <section className="card glass">
          <div className="card-h"><h3>{monthName}</h3></div>
          <div className="cal-grid">
            {DOW.map((d) => <div key={d} className="cal-dow">{d}</div>)}
            {days.map((d) => {
              const k = toISODate(d);
              const ts = byDay.get(k) ?? [];
              return (
                <button
                  key={k}
                  className={`cal-day text-left ${d.getMonth() !== month.getMonth() ? "out" : ""} ${k === tk ? "today" : ""} ${k === sel ? "sel" : ""}`}
                  onClick={() => setSel(k)}
                  aria-label={`${formatDate(k, { year: true })}, ${ts.length} task${ts.length === 1 ? "" : "s"} due`}
                  aria-pressed={k === sel}
                >
                  <div className="dn">{d.getDate()}</div>
                  {ts.slice(0, 3).map((t) => (
                    <div key={t.id} className="ci" style={{ borderColor: projectColor(t.project_id), ...(t.status === "done" && { opacity: 0.5, textDecoration: "line-through" }) }}>{t.title}</div>
                  ))}
                  {ts.length > 3 && <div className="ci" style={{ borderColor: "transparent" }}>+{ts.length - 3} more</div>}
                </button>
              );
            })}
          </div>
        </section>

        <div className="set-stack">
          <section className="card glass">
            <div className="card-h">
              <div><h3>Today</h3><div className="sub">{now.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</div></div>
              <button className="link" onClick={() => setEventDialog("new")}>+ Meeting</button>
            </div>
            {(todayEvents.data ?? []).length === 0 && <div className="empty">No meetings today</div>}
            {(todayEvents.data ?? []).map((e, i) => {
              const start = new Date(e.starts_at);
              const past = Date.parse(e.starts_at) + e.duration_min * 60_000 < now;
              return (
                <button key={e.id} className={`ev w-full text-left ${past ? "past" : ""}`} style={{ borderColor: ["var(--accent)", "#f43f5e", "#8b5cf6", "#6366f1"][i % 4] }} onClick={() => setEventDialog(e)}>
                  <span>{e.title}</span><span className="tm">{fmtTime(start)}</span>
                </button>
              );
            })}
          </section>

          <section className="card glass">
            <div className="card-h">
              <div><h3>{selTitle}</h3><div className="sub">{selTasks.length} task{selTasks.length === 1 ? "" : "s"} due</div></div>
              <button className="link" onClick={() => setEditing({ defaults: { due_date: sel, assignee_id: me.id } })}>+ Add</button>
            </div>
            {selTasks.length ? selTasks.map((t) => {
              const done = t.status === "done";
              return (
                <div key={t.id} className={`task-row ${done ? "done" : ""}`}>
                  <button className={`chk ${done ? "on" : ""}`} onClick={() => toggle(t)} aria-label={done ? `Mark ${t.title} not done` : `Mark ${t.title} done`}>
                    {done && <CheckIcon className="ic xs" />}
                  </button>
                  <div className="grow">
                    <button className="tt block max-w-full truncate text-left" onClick={() => setEditing(t)}>{t.title}</button>
                    <div className="meta"><ProjectTag project={projects.get(t.project_id)} /><span>{formatDate(t.due_date)}</span></div>
                  </div>
                  <PriorityBadge priority={t.priority} status={t.status} />
                </div>
              );
            }) : <div className="empty">Nothing due</div>}
          </section>
        </div>
      </div>

      <TaskEditor open={Boolean(editing)} task={editing?.id ? editing : null} defaults={editing?.defaults} onClose={() => setEditing(null)} />
      <EventDialog open={Boolean(eventDialog)} event={eventDialog === "new" ? null : eventDialog} onClose={() => setEventDialog(null)} />
    </>
  );
}
