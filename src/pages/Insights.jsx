// Insights, built to the Pane sample, from real data: tasks (completed_at, due_date, created_at),
// focus sessions and members' capacity. Ranges 7D / 30D / 90D, chart or table, CSV export.
import { formatMinutes } from "../lib/constants.js";
import { useMemo, useState } from "react";
import { Avatar, Button, ErrorText, PageHeader, Spinner } from "../components/ui.jsx";
import { ChartIcon, DownloadIcon, ListIcon } from "../components/icons.jsx";
import { ProjectTag } from "../components/pane.jsx";
import { toast } from "../components/toast.jsx";
import { projectColor } from "../lib/constants.js";
import { toISODate } from "../lib/format.js";
import {
  DEFAULT_CAPACITY, useAllTasks, useCapacities, useLookup, useMembers, useProjects, useTeamFocus, useTimeSince, workloadHours,
} from "../lib/queries.js";

const DAY = 86_400_000;
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const short = (d) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });

function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }

/** Daily buckets for 7 days, weekly ones otherwise (oldest first, the last ends today). */
function makeBuckets(range) {
  const end = startOfDay(Date.now()).getTime() + DAY; // end of today
  const size = range === 7 ? DAY : 7 * DAY;
  const count = range === 7 ? 7 : Math.ceil(range / 7);
  return Array.from({ length: count }, (_, i) => {
    const to = end - (count - 1 - i) * size;
    const from = to - size;
    return { from, to, label: range === 7 ? WEEKDAY[new Date(from).getDay()] : short(new Date(from)) };
  });
}

function smoothPath(pts) {
  if (pts.length < 2) return "";
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

export function Insights() {
  const [range, setRange] = useState(30);
  const [asTable, setAsTable] = useState(false);
  const tasksQuery = useAllTasks();
  const projectsQuery = useProjects();
  const projects = useLookup(projectsQuery);
  const membersQuery = useMembers();
  const members = useLookup(membersQuery);
  const capacities = useCapacities();
  const since = useMemo(() => new Date(startOfDay(Date.now()).getTime() - 2 * range * DAY).toISOString(), [range]);
  const focusQuery = useTeamFocus(since);
  const rangeStartDay = useMemo(() => toISODate(new Date(startOfDay(Date.now()).getTime() - (range - 1) * DAY)), [range]);
  const timeQuery = useTimeSince(rangeStartDay);
  const time = useMemo(() => {
    const rows = timeQuery.data ?? [];
    const sum = (key) => {
      const m = new Map();
      for (const r of rows) m.set(r[key], (m.get(r[key]) ?? 0) + r.minutes);
      return [...m].map(([id, minutes]) => ({ id, minutes })).sort((a, b) => b.minutes - a.minutes);
    };
    return { total: rows.reduce((a, r) => a + r.minutes, 0), people: sum("member_id"), projects: sum("project_id").slice(0, 6) };
  }, [timeQuery.data]);

  const data = useMemo(() => {
    const tasks = tasksQuery.data ?? [];
    const sessions = focusQuery.data ?? [];
    const buckets = makeBuckets(range);
    const start = buckets[0].from;
    const end = buckets.at(-1).to;
    const prevStart = start - (end - start);
    const at = (t) => (t.completed_at ? Date.parse(t.completed_at) : null);
    const isLate = (t) => t.due_date && toISODate(new Date(t.completed_at)) > t.due_date;

    const done = tasks.filter((t) => at(t) >= start && at(t) < end);
    const prevDone = tasks.filter((t) => at(t) >= prevStart && at(t) < start).length;
    const late = done.filter(isLate).length;
    const focusSecs = sessions.filter((s) => Date.parse(s.started_at) >= start).reduce((a, s) => a + s.focused_seconds, 0);
    const cycles = done.map((t) => (at(t) - Date.parse(t.created_at)) / DAY).filter((d) => d >= 0);

    const rows = buckets.map((b) => ({
      ...b,
      done: done.filter((t) => at(t) >= b.from && at(t) < b.to).length,
      late: done.filter((t) => at(t) >= b.from && at(t) < b.to && isLate(t)).length,
      focusH: sessions.filter((s) => { const x = Date.parse(s.started_at); return x >= b.from && x < b.to; })
        .reduce((a, s) => a + s.focused_seconds, 0) / 3600,
    }));

    const byProject = [...done.reduce((m, t) => m.set(t.project_id, (m.get(t.project_id) ?? 0) + 1), new Map())]
      .map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n);

    const slow = tasks.filter((t) => t.status !== "done")
      .map((t) => ({ t, age: Math.floor((Date.now() - Date.parse(t.created_at)) / DAY) }))
      .sort((a, b) => b.age - a.age).slice(0, 3);

    return {
      rows, done: done.length, prevDone, late, focusH: focusSecs / 3600,
      onTime: done.length ? Math.round(((done.length - late) / done.length) * 100) : null,
      cycle: cycles.length ? cycles.reduce((a, b) => a + b, 0) / cycles.length : null,
      byProject, slow, tasks,
    };
  }, [tasksQuery.data, focusQuery.data, range]);

  if (tasksQuery.isPending) return <div className="flex justify-center py-16 text-muted"><Spinner /></div>;
  if (tasksQuery.error) return <ErrorText error={tasksQuery.error} />;

  const delta = data.prevDone ? Math.round(((data.done - data.prevDone) / data.prevDone) * 100) : null;
  const unit = range === 7 ? "day" : "week";
  const weeks = Math.max(1, range / 7);

  function exportCsv() {
    const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      [range === 7 ? "Day" : "Week of", "Finished", "Late", "Focus hours"].join(","),
      ...data.rows.map((r) => [toISODate(new Date(r.from)), r.done, r.late, r.focusH.toFixed(1)].map(q).join(",")),
    ];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = `madre-insights-${range}d-${toISODate(new Date())}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast(`Exported ${data.rows.length} ${unit}s`);
  }

  return (
    <>
      <PageHeader
        title="Insights"
        subtitle={`How the team worked over the last ${range} days`}
        actions={
          <>
            <div className="seg" role="tablist">
              {[7, 30, 90].map((r) => <button key={r} role="tab" aria-selected={range === r} className={range === r ? "on" : ""} onClick={() => setRange(r)}>{r}D</button>)}
            </div>
            <Button variant="secondary" onClick={exportCsv}><DownloadIcon className="ic sm" />Export CSV</Button>
          </>
        }
      />

      <div className="stats">
        <div className="stat"><div className="k">Completed</div><div className="v">{data.done}</div></div>
        <div className="stat"><div className="k">On-time rate</div><div className="v accent">{data.onTime == null ? "—" : `${data.onTime}%`}</div></div>
        <div className="stat"><div className="k">Focus hours</div><div className="v">{data.focusH < 10 ? data.focusH.toFixed(1) : Math.round(data.focusH)}<small>h</small></div></div>
        <div className="stat"><div className="k">Avg cycle time</div><div className="v accent">{data.cycle == null ? "—" : `${data.cycle.toFixed(1)}d`}</div></div>
      </div>

      <div className="grid-2">
        <section className="card glass span-2">
          <div className="card-h">
            <div><h3>Throughput</h3><div className="sub">Tasks finished each {unit}</div></div>
            <Button size="sm" variant="secondary" onClick={() => setAsTable((v) => !v)}>
              {asTable ? <><ChartIcon className="ic sm" />Chart</> : <><ListIcon className="ic sm" />Table</>}
            </Button>
          </div>
          <div className="mb-1.5">
            <span className="big-num">{data.done}</span> <span className="muted">finished</span>
            {delta != null
              ? <> &nbsp;<span className={delta < 0 ? "delta-down" : "delta-up"}>{delta > 0 ? "+" : ""}{delta}% vs previous {range} days</span></>
              : <> &nbsp;<span className="muted text-xs">No earlier history to compare</span></>}
          </div>
          {asTable ? <ThroughputTable rows={data.rows} unit={unit} /> : <ThroughputChart rows={data.rows} />}
        </section>

        <section className="card glass">
          <div className="card-h"><div><h3>By project</h3><div className="sub">Where the finished work went</div></div></div>
          <Donut items={data.byProject} total={data.done} />
          {data.byProject.length ? data.byProject.map(({ id, n }) => (
            <div key={id} className="legend-row">
              <i style={{ background: projectColor(id) }} />{projects.get(id)?.title ?? "Deleted project"}
              <span className="n">{n}</span><span className="p">{Math.round((n / data.done) * 100)}%</span>
            </div>
          )) : <div className="empty">Nothing finished in this range</div>}
        </section>

        <section className="card glass">
          <div className="card-h"><div><h3>On time</h3><div className="sub">Tasks finished in the last {range} days</div></div></div>
          <div>
            <span style={{ fontSize: 34, fontWeight: 700 }}>{data.onTime ?? "—"}</span>
            {data.onTime != null && <span style={{ fontSize: 18, fontWeight: 600 }}>%</span>}{" "}
            <span className="muted">finished on or before the due day</span>
          </div>
          <div className="ontime-bar"><b style={{ width: `${data.onTime ?? 0}%` }} /></div>
          <div className="flex gap-4 text-xs text-muted">
            <span><span style={{ color: "var(--green)" }}>●</span> <b className="text-ink">{data.done - data.late}</b> on time</span>
            <span><span style={{ color: "var(--red)" }}>●</span> <b className="text-ink">{data.late}</b> late</span>
          </div>
          <div className="mt-4 mb-1 text-xs font-semibold text-muted">Slowest open tasks</div>
          {data.slow.length ? data.slow.map(({ t, age }) => {
            const who = members.get(t.assignee_id);
            return (
              <div key={t.id} className="slow">
                <Avatar name={who?.name ?? "Unassigned"} src={who?.avatar_url} size={40} />
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold">{t.title}</div>
                  <div className="mt-1 flex items-center gap-1.5"><ProjectTag project={projects.get(t.project_id)} /><span className="text-[11px] text-muted">{who?.name.split(" ")[0] ?? "Unassigned"}</span></div>
                </div>
                <div className="d">{age}d<span>open</span></div>
              </div>
            );
          }) : <div className="empty">No open tasks</div>}
        </section>

        <section className="card glass span-2">
          <div className="card-h"><div><h3>Focus</h3><div className="sub">Team focus hours each {unit}</div></div></div>
          <div><span className="big-num">{data.focusH < 10 ? data.focusH.toFixed(1) : Math.round(data.focusH)}</span> <span className="muted">hours · about {(data.focusH / weeks).toFixed(1)}h a week</span></div>
          <FocusBars rows={data.rows} />
        </section>

        <section className="card glass span-2">
          <div className="card-h"><div><h3>Workload</h3><div className="sub">Open task hours against weekly capacity. Uses each task's estimate; tasks without one count urgent 6h, high 5h, other 3h</div></div></div>
          {(membersQuery.data ?? []).map((m) => {
            const cap = capacities.data?.[m.id] ?? DEFAULT_CAPACITY;
            const h = workloadHours(data.tasks, m.id);
            const pct = cap ? Math.min(100, (h / cap) * 100) : 100;
            return (
              <div key={m.id} className="wl">
                <div className="who min-w-0"><Avatar name={m.name} src={m.avatar_url} size={24} /><span className="truncate">{m.name.split(" ")[0]}</span></div>
                <div className="bar"><b style={{ width: `${pct}%`, background: pct > 90 ? "var(--red)" : pct > 70 ? "var(--orange)" : "var(--accent)" }} /></div>
                <div className="h">{h}h / {cap}h</div>
              </div>
            );
          })}
        </section>

        <section className="card glass span-2">
          <div className="card-h"><div><h3>Time logged</h3><div className="sub">Hours logged on tasks in the last {range} days, by hand or from focus sessions</div></div></div>
          <div><span className="big-num">{formatMinutes(time.total)}</span> <span className="muted">logged · about {formatMinutes(time.total / weeks)} a week</span></div>
          {time.total ? (
            <div className="mt-3 grid gap-6 md:grid-cols-2">
              <div>
                <div className="mb-1 text-xs font-semibold text-muted">By person</div>
                {time.people.map(({ id, minutes }) => {
                  const m = members.get(id);
                  return (
                    <div key={id} className="wl">
                      <div className="who min-w-0"><Avatar name={m?.name ?? "?"} src={m?.avatar_url} size={24} /><span className="truncate">{m?.name.split(" ")[0] ?? "Former member"}</span></div>
                      <div className="bar"><b style={{ width: `${(minutes / time.people[0].minutes) * 100}%`, background: "var(--accent)" }} /></div>
                      <div className="h">{formatMinutes(minutes)}</div>
                    </div>
                  );
                })}
              </div>
              <div>
                <div className="mb-1 text-xs font-semibold text-muted">By project</div>
                {time.projects.map(({ id, minutes }) => (
                  <div key={id} className="legend-row">
                    <i style={{ background: projectColor(id) }} />{projects.get(id)?.title ?? "Deleted project"}
                    <span className="n">{formatMinutes(minutes)}</span><span className="p">{Math.round((minutes / time.total) * 100)}%</span>
                  </div>
                ))}
              </div>
            </div>
          ) : <div className="empty">No time logged in this range. Log time from a task, or use Focus on this task.</div>}
        </section>
      </div>
    </>
  );
}

function ThroughputChart({ rows }) {
  const W = 640, H = 170, padL = 26, padB = 22;
  const maxY = Math.max(5, Math.ceil(Math.max(...rows.map((b) => b.done)) / 5) * 5);
  const pts = rows.map((b, i) => [padL + (rows.length === 1 ? 0 : i / (rows.length - 1)) * (W - padL - 6), 8 + (1 - b.done / maxY) * (H - padB - 8)]);
  const line = smoothPath(pts);
  const area = line ? `${line} L${pts.at(-1)[0]},${H - padB} L${pts[0][0]},${H - padB} Z` : "";
  const step = Math.ceil(rows.length / 7);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: 190 }} role="img" aria-label="Tasks finished over time">
      <defs>
        <linearGradient id="tp-area" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--accent)" stopOpacity=".45" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line className="grid" x1={padL} x2={W} y1={8 + f * (H - padB - 8)} y2={8 + f * (H - padB - 8)} strokeDasharray="3 4" />
          <text x="0" y={12 + f * (H - padB - 8)}>{Math.round(maxY * (1 - f))}</text>
        </g>
      ))}
      <path d={area} fill="url(#tp-area)" />
      <path d={line} fill="none" stroke="color-mix(in srgb, var(--accent) 70%, white)" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
      {rows.map((b, i) => (i % step === 0 ? (
        <text key={b.from} x={pts[i][0]} y={H - 5} textAnchor={i === 0 ? "start" : "middle"}>{b.label}</text>
      ) : null))}
    </svg>
  );
}

function ThroughputTable({ rows, unit }) {
  return (
    <table className="ltable">
      <thead><tr><th>{unit === "day" ? "Day" : "Week of"}</th><th>Finished</th><th>Late</th><th>Focus hours</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.from} style={{ cursor: "default" }}><td>{r.label}</td><td>{r.done}</td><td>{r.late}</td><td>{r.focusH.toFixed(1)}</td></tr>)}</tbody>
    </table>
  );
}

function Donut({ items, total }) {
  const R = 54, L = 2 * Math.PI * R;
  let acc = 0;
  return (
    <div className="donut-wrap">
      <svg width="140" height="140" viewBox="0 0 140 140" style={{ transform: "rotate(-90deg)" }} aria-hidden="true">
        <circle cx="70" cy="70" r={R} fill="none" stroke="var(--card-2)" strokeWidth="14" />
        {items.map(({ id, n }) => {
          const len = (n / (total || 1)) * L;
          const seg = <circle key={id} cx="70" cy="70" r={R} fill="none" stroke={projectColor(id)} strokeWidth="14" strokeDasharray={`${Math.max(0, len - 3)} ${L}`} strokeDashoffset={-acc} strokeLinecap="round" />;
          acc += len;
          return seg;
        })}
      </svg>
      <div className="c"><b>{total}</b><span>finished</span></div>
    </div>
  );
}

function FocusBars({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.focusH));
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 150, marginTop: 14 }}>
      {rows.map((r, i) => {
        const last = i === rows.length - 1;
        return (
          <div
            key={r.from}
            title={`${r.label}: ${r.focusH.toFixed(1)}h`}
            style={{
              flex: 1, height: `${Math.max(2, (r.focusH / max) * 100)}%`, borderRadius: "8px 8px 4px 4px",
              background: last ? "color-mix(in srgb, var(--purple) 60%, white)" : "var(--purple)", opacity: last ? 1 : 0.8,
            }}
          />
        );
      })}
    </div>
  );
}
