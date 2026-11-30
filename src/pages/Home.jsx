// Home, built to the Pane sample's Today view: greeting, stats, rings, Up next, Focus,
// My tasks and This week — all from live data.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../auth/AuthProvider.jsx";
import { Avatar, Button, ErrorText, Spinner } from "../components/ui.jsx";
import { ArrowUpRightIcon, CheckIcon, PlayIcon, PlusIcon, VideoIcon } from "../components/icons.jsx";
import { toast } from "../components/toast.jsx";
import { TaskEditor } from "../components/TaskEditor.jsx";
import { EventDialog } from "../components/EventDialog.jsx";
import { PriorityBadge, ProjectTag, dueLabel } from "../components/pane.jsx";
import { useAppearance } from "../lib/appearance.js";
import { endFocus, focusedTodaySeconds, mmss, remainingSeconds, startFocus, togglePause, useFocus, useTick } from "../lib/focus.js";
import { formatDate, toISODate } from "../lib/format.js";
import { startOfTodayISO, useCompletedSince, useLookup, useMembers, useMyDay, useMyEvents, useProjects, useSaveAnyTask } from "../lib/queries.js";

const MAX_HOME_TASKS = 5;

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const PRIO_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };
const fmtTime = (d) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const endOf = (e) => new Date(Date.parse(e.starts_at) + e.duration_min * 60_000);
const startOfWeek = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };

export function Home() {
  const { me } = useAuth();
  const myDay = useMyDay();
  const projects = useLookup(useProjects());
  const members = useLookup(useMembers());
  const focus = useFocus();
  useTick(focus.status === "running");
  const save = useSaveAnyTask();
  const [editing, setEditing] = useState(null); // task, or "new"
  const [eventDialog, setEventDialog] = useState(null); // event, or "new"

  const now = new Date();
  const todayStart = startOfTodayISO();
  const tomorrow = new Date(); tomorrow.setHours(24, 0, 0, 0);
  const events = useMyEvents(todayStart, tomorrow.toISOString());
  const monday = startOfWeek();
  const lastMonday = new Date(monday); lastMonday.setDate(lastMonday.getDate() - 7);
  const completed = useCompletedSince(lastMonday.toISOString());

  const todayKey = toISODate(now);
  const mine = useMemo(() => (myDay.data ?? [])
    .filter((t) => (t.status === "done" ? true : t.due_date && t.due_date <= todayKey))
    .sort((a, b) => (a.status === "done") - (b.status === "done") || (PRIO_RANK[a.priority] ?? 2) - (PRIO_RANK[b.priority] ?? 2)),
  [myDay.data, todayKey]);
  const doneToday = mine.filter((t) => t.status === "done").length;
  // The card shows at most MAX_HOME_TASKS (open ones first); the rest are one click away in Tasks.
  const shown = mine.slice(0, MAX_HOME_TASKS);
  const hidden = mine.length - shown.length;
  const overdue = (myDay.data ?? []).filter((t) => t.status !== "done" && t.due_date && t.due_date < todayKey).length;

  const meetings = events.data ?? [];
  const meetingsDone = meetings.filter((e) => endOf(e) < now).length;
  const upcoming = meetings.filter((e) => endOf(e) > now);
  const next = upcoming[0];
  const rest = upcoming.slice(1, 4);
  const focusMin = focusedTodaySeconds(focus) / 60;

  const h = now.getHours();
  const greeting = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  const dateStr = now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  const tasksLeft = mine.length - doneToday;
  const meetingsLeft = meetings.length - meetingsDone;

  function toggle(task) {
    const done = task.status !== "done";
    const before = task.status;
    save.mutate({ id: task.id, status: done ? "done" : (before === "done" ? "todo" : before) }, {
      onSuccess: () => done && toast(`Done: ${task.title}`, "info", { undo: () => save.mutate({ id: task.id, status: before }) }),
    });
  }

  function join(e) {
    if (e?.link) window.open(e.link, "_blank", "noopener");
    else setEventDialog(e);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{greeting}, {me.name.split(" ")[0]}</h1>
          <div className="sub">{dateStr} · {meetingsLeft} meeting{meetingsLeft === 1 ? "" : "s"} and {tasksLeft} task{tasksLeft === 1 ? "" : "s"} left today</div>
        </div>
        <div className="head-actions">
          <Button variant="secondary" onClick={() => setEditing("new")}><PlusIcon className="ic sm" />New task</Button>
          {next && <Button onClick={() => join(next)}><VideoIcon className="ic sm" />Next: {fmtTime(new Date(next.starts_at))}</Button>}
        </div>
      </div>

      <div className="stats">
        <div className="stat"><div className="k">Done today</div><div className="v">{doneToday}<small>/{mine.length}</small></div></div>
        <div className="stat"><div className="k">Focus today</div><div className="v">{(focusMin / 60).toFixed(1)}h</div></div>
        <div className="stat"><div className="k">Overdue</div><div className="v">{overdue}</div></div>
      </div>

      <div className="grid-2">
        <section className="card glass">
          <div className="card-h"><div><h3>Today</h3><div className="sub">Close your rings</div></div></div>
          <div className="rings-wrap">
            <Rings rings={[
              { v: mine.length ? doneToday / mine.length : 0, color: "#f43f5e" },
              { v: focusMin / 120, color: "#22c55e" },
              { v: meetings.length ? meetingsDone / meetings.length : 0, color: "#22d3ee" },
            ]} />
            <div className="ring-legend">
              <div className="it" style={{ borderColor: "#f43f5e" }}><div className="k">Tasks</div><div className="v">{doneToday}<small>/{mine.length}</small></div></div>
              <div className="it" style={{ borderColor: "#22c55e" }}><div className="k">Focus</div><div className="v">{(focusMin / 60).toFixed(1)}h<small>/2h</small></div></div>
              <div className="it" style={{ borderColor: "#22d3ee" }}><div className="k">Meetings</div><div className="v">{meetingsDone}<small>/{meetings.length}</small></div></div>
            </div>
          </div>
        </section>

        <section className="card glass">
          <div className="card-h"><div><h3>Up next</h3></div><Link className="link" to="/calendar">Calendar</Link></div>
          {next ? (
            <div className="next-hero">
              <div className="in">{inLabel(new Date(next.starts_at), now)}</div>
              <button className="t block text-left hover:underline" onClick={() => setEventDialog(next)}>{next.title}</button>
              <div className="when">{fmtTime(new Date(next.starts_at))} – {fmtTime(endOf(next))} · {next.kind}</div>
              <div className="foot">
                <div className="avatars">
                  {next.attendee_ids.slice(0, 5).map((id) => <Avatar key={id} name={members.get(id)?.name ?? "?"} src={members.get(id)?.avatar_url} size={24} />)}
                </div>
                <Button size="sm" onClick={() => join(next)}><VideoIcon className="ic sm" />Join</Button>
              </div>
            </div>
          ) : (
            <div className="empty">Nothing else on the calendar today</div>
          )}
          {rest.map((e, i) => (
            <button key={e.id} className="ev w-full text-left" style={{ borderColor: ["#f43f5e", "#8b5cf6", "#6366f1"][i % 3] }} onClick={() => setEventDialog(e)}>
              <span>{e.title}</span><span className="tm">{fmtTime(new Date(e.starts_at))}</span>
            </button>
          ))}
          <button className="link mt-2" onClick={() => setEventDialog("new")}>+ Add meeting</button>
        </section>

        <FocusCard focus={focus} />

        <section className="card glass">
          <div className="card-h"><div><h3>My tasks</h3><div className="sub">Due today and late</div></div><Link className="link" to="/tasks?mine=1">All tasks</Link></div>
          {myDay.isPending ? (
            <div className="flex justify-center py-8 text-muted"><Spinner /></div>
          ) : myDay.error ? (
            <ErrorText error={myDay.error} />
          ) : !mine.length ? (
            <div className="empty">All clear for today</div>
          ) : (
            <div>
              {shown.map((t) => {
                const done = t.status === "done";
                return (
                  <div key={t.id} className={`task-row ${done ? "done" : ""}`}>
                    <button className={`chk ${done ? "on" : ""}`} onClick={() => toggle(t)} aria-label={done ? `Mark ${t.title} not done` : `Mark ${t.title} done`}>
                      {done && <CheckIcon className="ic xs" />}
                    </button>
                    <div className="grow">
                      <button className="tt block max-w-full truncate text-left" onClick={() => setEditing(t)}>{t.title}</button>
                      <div className="meta">
                        <ProjectTag project={projects.get(t.project_id)} />
                        <span>{done ? formatDate(toISODate(new Date(t.completed_at))) : dueLabel(t.due_date)}</span>
                      </div>
                    </div>
                    <PriorityBadge priority={t.priority} status={t.status} />
                  </div>
                );
              })}
              {hidden > 0 && (
                <Link className="link mt-2 inline-block" to="/tasks?mine=1">+ {hidden} more {hidden === 1 ? "task" : "tasks"} in Tasks</Link>
              )}
            </div>
          )}
        </section>

        <ThisWeek completed={completed.data ?? []} monday={monday} lastMonday={lastMonday} />
      </div>

      <TaskEditor
        open={Boolean(editing)}
        task={editing === "new" ? null : editing}
        defaults={{ assignee_id: me.id, due_date: todayKey }}
        onClose={() => setEditing(null)}
      />
      <EventDialog open={Boolean(eventDialog)} event={eventDialog === "new" ? null : eventDialog} onClose={() => setEventDialog(null)} />
    </>
  );
}

function inLabel(start, now) {
  const m = Math.round((start - now) / 60_000);
  if (m <= 0) return "Now";
  if (m < 60) return `in ${m} min`;
  return `in ${Math.floor(m / 60)}h ${m % 60}m`;
}

/** False on the first paint, true right after: lets rings and bars animate in from empty. */
function useEntered() {
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    // A timer, not animation frames: frames don't run in background tabs, which would leave the rings empty.
    const id = setTimeout(() => setEntered(true), 40);
    return () => clearTimeout(id);
  }, []);
  return entered;
}

function Rings({ rings, size = 150 }) {
  const entered = useEntered();
  const c = size / 2;
  const sw = 13;
  return (
    <svg className="ring-svg" width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: "rotate(-90deg)" }} aria-hidden="true">
      {rings.map((rg, i) => {
        const r = c - sw / 2 - i * (sw + 3);
        const L = 2 * Math.PI * r;
        const p = Math.min(1, Math.max(0, rg.v));
        return (
          <g key={i}>
            <circle cx={c} cy={c} r={r} fill="none" stroke={rg.color} strokeOpacity=".18" strokeWidth={sw} />
            <circle cx={c} cy={c} r={r} fill="none" stroke={rg.color} strokeWidth={sw} strokeLinecap="round" strokeDasharray={L} strokeDashoffset={entered ? L * (1 - p) : L} opacity={p > 0 ? 1 : 0} style={{ filter: `drop-shadow(0 0 6px ${rg.color}66)`, transition: "stroke-dashoffset 1s cubic-bezier(.3,.8,.3,1), opacity .2s" }} />
          </g>
        );
      })}
    </svg>
  );
}

function FocusCard({ focus }) {
  const { session } = useAppearance();
  const idle = focus.status === "idle";
  const total = idle ? session * 60 : focus.total;
  const rem = idle ? total : remainingSeconds(focus);
  const R = 42;
  const L = 2 * Math.PI * R;
  const label = idle ? "Ready" : focus.status === "paused" ? "Paused" : "Focusing";
  return (
    <section className={`card glass focus-card ${idle ? "" : "on"}`}>
      <div className="focus-glow" />
      <div className="card-h"><div><h3>Focus</h3><div className="sub">The island keeps the time</div></div></div>
      <div className="focus-body">
        <div className="focus-dial">
          <svg viewBox="0 0 96 96" aria-hidden="true">
            <circle cx="48" cy="48" r={R} fill="none" stroke="var(--border-2)" strokeWidth="5" />
            <circle cx="48" cy="48" r={R} fill="none" stroke="var(--orange)" strokeWidth="5" strokeLinecap="round" strokeDasharray={L} strokeDashoffset={L * (1 - rem / total)} />
          </svg>
          <div className="c"><b>{mmss(rem)}</b><span>{label}</span></div>
        </div>
        <div>
          <div className="font-semibold">{Math.round(total / 60)}-minute block</div>
          <div className="pill-row">
            {idle ? (
              <Button size="sm" onClick={() => startFocus(session)}><PlayIcon className="ic xs" />Start focus</Button>
            ) : (
              <>
                <Button size="sm" variant="secondary" onClick={togglePause}>
                  {focus.status === "paused" ? <><PlayIcon className="ic xs" />Resume</> : <><PauseGlyph />Pause</>}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => endFocus(false)}><StopGlyph />End</Button>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

const PauseGlyph = () => <svg viewBox="0 0 24 24" fill="currentColor" className="ic xs" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>;
const StopGlyph = () => <svg viewBox="0 0 24 24" fill="currentColor" className="ic xs" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5" /></svg>;

function ThisWeek({ completed, monday, lastMonday }) {
  const todayIdx = (new Date().getDay() + 6) % 7;
  const days = DOW.map((label, i) => {
    const start = new Date(monday); start.setDate(start.getDate() + i);
    const end = new Date(start); end.setDate(end.getDate() + 1);
    const n = completed.filter((t) => { const at = new Date(t.completed_at); return at >= start && at < end; }).length;
    return { label, n, future: i > todayIdx, today: i === todayIdx };
  });
  const total = days.reduce((a, d) => a + d.n, 0);
  const last = completed.filter((t) => { const at = new Date(t.completed_at); return at >= lastMonday && at < monday; }).length;
  // Compare this week's pace so far with last week's total, as the sample does.
  const pace = last ? Math.round((((total / (todayIdx + 1)) * 7) - last) / last * 100) : 0;
  const max = Math.max(6, ...days.map((d) => d.n));
  const entered = useEntered();
  return (
    <section className="card glass span-2">
      <div className="card-h">
        <div><h3>This week</h3><div className="sub">Tasks the team finished</div></div>
        <Link className="act-btn" to="/insights" aria-label="Open insights"><ArrowUpRightIcon className="ic sm" /></Link>
      </div>
      <div>
        <span className="big-num">{total}</span> <span className="muted">finished so far</span>
        {last > 0 && <> &nbsp;<span className={pace < 0 ? "delta-down" : "delta-up"}>{pace > 0 ? "+" : ""}{pace}% vs last week</span></>}
      </div>
      <div className="week-bars">
        {days.map((d) => (
          <div key={d.label} className={`wb ${d.today ? "today" : ""}`} title={`${d.label}: ${d.n} finished`}>
            <div className="track"><div className="fill" style={{ height: `${!entered || d.future ? 2 : Math.max(4, (d.n / max) * 100)}%` }} /></div>
            <span>{d.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
