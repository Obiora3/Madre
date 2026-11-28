// Project reports: build the numbers from tasks + activity, then render a
// self-contained HTML document. The same HTML is shown in the app, downloaded
// as a file and printed (or saved as PDF from the print dialog), so all three match.
import { PRIORITIES, PROJECT_STATUSES, TASK_STATUSES, byId } from "./constants.js";
import { addDays, formatMoney, parseDate, toISODate, today } from "./format.js";

/** Report dates always read "28 Nov" / "28 Nov 2026", whatever the viewer's locale. */
function formatDate(iso, { year = false } = {}) {
  const d = parseDate(iso);
  return d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(year && { year: "numeric" }) }) : "";
}

export const REPORT_PERIODS = [
  { id: "7", label: "Last 7 days", days: 7 },
  { id: "30", label: "Last 30 days", days: 30 },
  { id: "all", label: "Whole project", days: null },
];

const DAY = 86_400_000;
const WEEKS_IN_CHART = 8;

const startOfWeek = (date) => addDays(date, -((date.getDay() + 6) % 7)); // Monday
const dateOf = (timestamp) => { const d = new Date(timestamp); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };

/** All the figures and lists a report shows. Pure: no fetching, easy to test. */
export function buildReport({ project, client, tasks, activity, comments, members, periodId = "7" }) {
  const memberName = (id) => members.find((m) => m.id === id)?.name ?? (id ? "Former member" : "Unassigned");
  const now = today();
  const period = REPORT_PERIODS.find((p) => p.id === periodId) ?? REPORT_PERIODS[0];
  const projectStart = parseDate(project.start_date) ?? dateOf(project.created_at);
  const periodStart = period.days ? addDays(now, -(period.days - 1)) : projectStart;
  const inPeriod = (timestamp) => timestamp && dateOf(timestamp) >= periodStart;

  const isOpen = (t) => t.status !== "done";
  const due = (t) => parseDate(t.due_date);
  const done = tasks.filter((t) => !isOpen(t));
  const open = tasks.filter(isOpen);
  const overdue = open.filter((t) => due(t) && due(t) < now).sort(byDue);
  const blocked = open.filter((t) => t.status === "blocked").sort(byDue);
  const inReview = open.filter((t) => t.status === "review").sort(byDue);
  const dueSoon = open.filter((t) => due(t) && due(t) >= now && due(t) <= addDays(now, 7)).sort(byDue);
  const completedInPeriod = done.filter((t) => inPeriod(t.completed_at))
    .sort((a, b) => new Date(b.completed_at) - new Date(a.completed_at));
  const createdInPeriod = tasks.filter((t) => inPeriod(t.created_at));
  const progress = tasks.length ? Math.round((done.length / tasks.length) * 100) : 0;

  const projectDue = parseDate(project.due_date);
  const daysLeft = projectDue ? Math.round((projectDue - now) / DAY) : null;

  // Health: a simple, explainable rule rather than a score.
  let health;
  if (project.status === "done") health = { label: "Completed", tone: "good", reason: "The project is marked done." };
  else if (project.status === "on_hold") health = { label: "On hold", tone: "neutral", reason: "The project is paused." };
  else if ((daysLeft !== null && daysLeft < 0) || overdue.length >= 3 || (blocked.length && overdue.length)) {
    health = {
      label: "Off track", tone: "critical",
      reason: daysLeft !== null && daysLeft < 0 ? `The project was due ${-daysLeft} day${daysLeft === -1 ? "" : "s"} ago and is still open.`
        : overdue.length >= 3 ? `${overdue.length} tasks are overdue.` : "Tasks are both overdue and blocked.",
    };
  } else if (overdue.length || blocked.length || (daysLeft !== null && daysLeft <= 14 && progress < 70)) {
    health = {
      label: "At risk", tone: "warning",
      reason: overdue.length ? `${overdue.length} task${overdue.length === 1 ? " is" : "s are"} overdue.`
        : blocked.length ? `${blocked.length} task${blocked.length === 1 ? " is" : "s are"} blocked.`
        : `${progress}% done with ${daysLeft} day${daysLeft === 1 ? "" : "s"} to go.`,
    };
  } else health = { label: "On track", tone: "good", reason: "Nothing is overdue or blocked." };

  // Completions per week for the chart (Monday-start weeks, oldest first).
  const thisWeek = startOfWeek(now);
  const weeks = Array.from({ length: WEEKS_IN_CHART }, (_, i) => {
    const start = addDays(thisWeek, -7 * (WEEKS_IN_CHART - 1 - i));
    const end = addDays(start, 7);
    return {
      label: start.toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
      range: `${formatDate(toISODate(start))} – ${formatDate(toISODate(addDays(end, -1)))}`,
      current: i === WEEKS_IN_CHART - 1,
      completed: done.filter((t) => t.completed_at && dateOf(t.completed_at) >= start && dateOf(t.completed_at) < end).length,
    };
  });

  const people = members
    .map((m) => {
      const mine = tasks.filter((t) => t.assignee_id === m.id);
      return {
        name: m.name,
        open: mine.filter(isOpen).length,
        overdue: mine.filter((t) => overdue.includes(t)).length,
        doneInPeriod: mine.filter((t) => completedInPeriod.includes(t)).length,
        done: mine.filter((t) => !isOpen(t)).length,
      };
    })
    .filter((p) => p.open || p.done);
  const unassignedOpen = open.filter((t) => !t.assignee_id).length;
  if (unassignedOpen) people.push({ name: "Unassigned", open: unassignedOpen, overdue: overdue.filter((t) => !t.assignee_id).length, doneInPeriod: 0, done: 0 });

  const taskTitle = new Map(tasks.map((t) => [t.id, t.title]));
  const events = activity
    .filter((a) => inPeriod(a.created_at))
    .map((a) => ({
      when: a.created_at,
      who: memberName(a.actor_id),
      what: a.kind === "comment" ? (a.task_id && taskTitle.has(a.task_id) ? `commented on "${taskTitle.get(a.task_id)}"` : "commented on the project") : a.summary,
    }));

  const discussion = comments
    .filter((c) => !c.task_id && inPeriod(c.created_at))
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, 10)
    .map((c) => ({ when: c.created_at, who: memberName(c.author_id), body: c.body }));

  const statusOrder = TASK_STATUSES.map((s) => s.id);
  const allTasks = [...tasks]
    .sort((a, b) => statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status) || byDue(a, b))
    .map((t) => ({ ...t, assignee: memberName(t.assignee_id), overdue: overdue.includes(t) }));

  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const headline = [
    `${plural(completedInPeriod.length, "task")} completed ${period.days ? `in the ${period.label.toLowerCase()}` : "so far"}.`,
    open.length ? `${open.length} still open: ${overdue.length} overdue, ${blocked.length} blocked, ${dueSoon.length} due in the next 7 days.` : "No open tasks.",
    project.status !== "done" && daysLeft !== null
      ? daysLeft >= 0 ? `The project is due in ${plural(daysLeft, "day")} (${formatDate(project.due_date, { year: true })}).`
        : `The project was due ${formatDate(project.due_date, { year: true })}.`
      : "",
  ].filter(Boolean).join(" ");

  return {
    generatedAt: new Date().toISOString(),
    period: { ...period, start: toISODate(periodStart), end: toISODate(now) },
    project, client, owner: memberName(project.owner_id),
    health, headline, progress, daysLeft,
    counts: {
      total: tasks.length, done: done.length, open: open.length, overdue: overdue.length,
      blocked: blocked.length, dueSoon: dueSoon.length, completedInPeriod: completedInPeriod.length, createdInPeriod: createdInPeriod.length,
    },
    byStatus: TASK_STATUSES.map((s) => ({ ...s, count: tasks.filter((t) => t.status === s.id).length })),
    focus: { overdue, blocked, inReview, dueSoon, completedInPeriod },
    weeks, people, events, discussion, allTasks,
    memberName,
  };

  function byDue(a, b) { return (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"); }
}

// ── HTML ─────────────────────────────────────────────────────────────────────

const esc = (v) => String(v ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const when = (ts) => new Date(ts).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const dueText = (iso) => (iso ? formatDate(iso, { year: false }) : "—");

const TONES = {
  good: { fg: "#047857", bg: "#ecfdf5", icon: "✓" },
  warning: { fg: "#b45309", bg: "#fffbeb", icon: "!" },
  critical: { fg: "#b91c1c", bg: "#fef2f2", icon: "!" },
  neutral: { fg: "#4b5563", bg: "#f3f4f6", icon: "‖" },
};

function pill(option) {
  return `<span class="pill" style="background:${option.color}">${esc(option.label)}</span>`;
}

function taskList(title, tasks, { showCompleted = false, empty } = {}, memberName) {
  return `<section class="card list">
  <h3>${esc(title)} <span class="count">${tasks.length}</span></h3>
  ${tasks.length ? `<ul>${tasks.slice(0, 12).map((t) => `<li>
    <span class="t">${esc(t.title)}</span>
    <span class="m">${esc(memberName(t.assignee_id))} · ${showCompleted ? `done ${esc(formatDate(toISODate(new Date(t.completed_at))))}` : `due ${esc(dueText(t.due_date))}`}</span>
  </li>`).join("")}</ul>${tasks.length > 12 ? `<p class="more">+ ${tasks.length - 12} more</p>` : ""}` : `<p class="empty">${esc(empty)}</p>`}
</section>`;
}

/** Single-series bar chart: tasks completed per week. Hover a column for its numbers; the table below repeats them. */
function weeklyChart(weeks) {
  // Whole-number scale with headroom, so one task doesn't fill the chart.
  const peak = Math.max(...weeks.map((w) => w.completed));
  const max = peak <= 4 ? 4 : Math.ceil(peak / 2) * 2;
  const H = 120;
  return `<figure class="chart" aria-label="Tasks completed per week">
  <div class="plot" style="height:${H}px">
    ${[max / 2, max].map((v) => `<div class="grid" style="bottom:${(v / max) * H}px"><span>${v}</span></div>`).join("")}
    ${weeks.map((w) => `<div class="col${w.current ? " current" : ""}" title="${esc(w.range)}: ${w.completed} completed${w.current ? " (this week so far)" : ""}">
      <div class="bar" style="height:${w.completed ? Math.max(4, (w.completed / max) * H) : 0}px"></div>
    </div>`).join("")}
  </div>
  <table class="axis"><tr>${weeks.map((w) => `<td>${esc(w.label)}</td>`).join("")}</tr>
  <tr class="vals">${weeks.map((w) => `<td>${w.completed}</td>`).join("")}</tr></table>
  <figcaption>Tasks completed per week (week starting). This week is so far.</figcaption>
</figure>`;
}

export function renderReportHtml(r, { brand = "Madre" } = {}) {
  const status = byId(PROJECT_STATUSES, r.project.status);
  const priority = byId(PRIORITIES, r.project.priority);
  const tone = TONES[r.health.tone];
  const periodText = r.period.days ? `${formatDate(r.period.start, { year: true })} – ${formatDate(r.period.end, { year: true })}` : `Since ${formatDate(r.period.start, { year: true })}`;
  const name = r.memberName;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(r.project.title)} – project report</title>
<style>
  :root { --ink:#1b1b2b; --muted:#6b6b80; --faint:#9a9aae; --line:#e4e4ec; --soft:#f6f6f9; --accent:#4f46e5; }
  * { box-sizing:border-box; }
  body { margin:0; background:#fff; color:var(--ink); font:14px/1.5 Inter, -apple-system, "Segoe UI", Roboto, sans-serif; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  main { max-width:960px; margin:0 auto; padding:32px 24px 48px; }
  header.top { display:flex; justify-content:space-between; gap:16px; flex-wrap:wrap; border-bottom:3px solid var(--accent); padding-bottom:16px; margin-bottom:20px; }
  .brand { font-weight:800; color:#1e2a78; font-size:13px; letter-spacing:.04em; text-transform:uppercase; }
  h1 { font-size:24px; line-height:1.25; margin:4px 0 2px; }
  h2 { font-size:15px; margin:28px 0 10px; }
  h3 { font-size:13px; margin:0 0 8px; }
  .muted { color:var(--muted); } .small { font-size:12px; }
  .meta { margin-left:auto; text-align:right; font-size:12px; color:var(--muted); }
  .pill { display:inline-block; color:#fff; font-size:11px; font-weight:600; padding:2px 8px; border-radius:6px; white-space:nowrap; }
  .facts { display:flex; flex-wrap:wrap; gap:6px 18px; font-size:13px; color:var(--muted); margin-top:8px; }
  .facts b { color:var(--ink); font-weight:600; }
  .health { display:flex; gap:12px; align-items:flex-start; border-radius:12px; padding:14px 16px; }
  .health .icon { flex:none; width:26px; height:26px; border-radius:50%; color:#fff; font-weight:800; display:flex; align-items:center; justify-content:center; font-size:14px; }
  .health strong { display:block; font-size:15px; }
  .cards { display:grid; grid-template-columns:repeat(auto-fit, minmax(110px, 1fr)); gap:10px; margin-top:14px; }
  .card { border:1px solid var(--line); border-radius:10px; padding:12px 14px; break-inside:avoid; }
  .stat .label { font-size:11px; font-weight:600; color:var(--muted); text-transform:uppercase; letter-spacing:.05em; }
  .stat .value { font-size:24px; font-weight:700; line-height:1.2; margin-top:2px; font-variant-numeric:tabular-nums; }
  .stat .sub { font-size:12px; color:var(--faint); }
  .progress { height:6px; background:var(--soft); border-radius:3px; margin-top:8px; overflow:hidden; }
  .progress div { height:100%; background:#10b981; border-radius:3px; }
  .two { display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:12px; }
  .list ul { list-style:none; margin:0; padding:0; }
  .list li { padding:7px 0; border-top:1px solid var(--line); }
  .list li:first-child { border-top:0; padding-top:0; }
  .list .t { display:block; font-weight:600; font-size:13px; }
  .list .m { display:block; font-size:12px; color:var(--muted); }
  .count { color:var(--faint); font-weight:500; }
  .empty, .more { color:var(--faint); font-size:12px; margin:0; }
  .chart { margin:0; }
  .plot { position:relative; display:flex; align-items:flex-end; gap:2px; border-bottom:1px solid var(--line); margin-left:24px; }
  .grid { position:absolute; left:0; right:0; border-top:1px dashed var(--line); z-index:0; }
  .grid span { position:absolute; left:-24px; top:-8px; font-size:10px; color:var(--faint); width:20px; text-align:right; }
  .col { position:relative; z-index:1; flex:1; height:100%; display:flex; align-items:flex-end; justify-content:center; cursor:default; }
  .col:hover { background:rgba(79,70,229,.06); }
  .bar { width:min(60%, 36px); background:var(--accent); border-radius:4px 4px 0 0; }
  .col.current .bar { background:repeating-linear-gradient(45deg, var(--accent) 0 4px, #8b85f0 4px 8px); }
  .axis { width:calc(100% - 24px); margin-left:24px; border-collapse:collapse; table-layout:fixed; }
  .axis td { text-align:center; font-size:10px; color:var(--muted); padding-top:4px; }
  .axis .vals td { font-size:12px; font-weight:600; color:var(--ink); padding-top:0; }
  figcaption { font-size:11px; color:var(--faint); margin-top:6px; }
  .table-wrap { overflow-x:auto; }
  table.data { width:100%; border-collapse:collapse; font-size:12.5px; }
  table.data th { text-align:left; font-weight:600; color:var(--muted); font-size:11px; text-transform:uppercase; letter-spacing:.04em; padding:6px 8px; border-bottom:1px solid var(--line); white-space:nowrap; }
  table.data td { padding:7px 8px; border-bottom:1px solid var(--line); vertical-align:top; }
  table.data td.num { text-align:right; font-variant-numeric:tabular-nums; }
  .late { color:#b91c1c; font-weight:600; }
  .feed { list-style:none; margin:0; padding:0; }
  .feed li { display:flex; gap:12px; padding:6px 0; border-top:1px solid var(--line); font-size:13px; }
  .feed li:first-child { border-top:0; }
  .feed time { flex:none; width:118px; color:var(--faint); font-size:12px; }
  .quote { white-space:pre-wrap; margin:2px 0 0; color:var(--ink); }
  footer { margin-top:36px; padding-top:12px; border-top:1px solid var(--line); font-size:11px; color:var(--faint); }
  @media print {
    main { padding:0; max-width:none; }
    h2 { break-after:avoid; }
    .col:hover { background:none; }
    a { color:inherit; text-decoration:none; }
  }
  @page { margin:16mm 14mm; }
</style></head>
<body><main>
  <header class="top">
    <div>
      <div class="brand">${esc(brand)} · Project report</div>
      <h1>${esc(r.project.title)}</h1>
      <div class="facts">
        <span>Client <b>${esc(r.client?.name ?? "None")}</b></span>
        <span>Owner <b>${esc(r.owner)}</b></span>
        <span>${pill(status)} ${pill(priority)}</span>
        <span>Start <b>${esc(r.project.start_date ? formatDate(r.project.start_date, { year: true }) : "—")}</b></span>
        <span>Due <b>${esc(r.project.due_date ? formatDate(r.project.due_date, { year: true }) : "—")}</b></span>
        ${r.project.budget != null ? `<span>Budget <b>${esc(formatMoney(r.project.budget))}</b></span>` : ""}
      </div>
    </div>
    <div class="meta">
      <div><b>${esc(r.period.label)}</b></div>
      <div>${esc(periodText)}</div>
      <div>Generated ${esc(when(r.generatedAt))}</div>
    </div>
  </header>

  <div class="health" style="background:${tone.bg}">
    <span class="icon" style="background:${tone.fg}" aria-hidden="true">${tone.icon}</span>
    <div><strong style="color:${tone.fg}">${esc(r.health.label)}</strong><span class="muted">${esc(r.health.reason)}</span>
    <p style="margin:6px 0 0">${esc(r.headline)}</p></div>
  </div>

  <div class="cards">
    <div class="card stat"><div class="label">Progress</div><div class="value">${r.progress}%</div><div class="progress"><div style="width:${r.progress}%"></div></div><div class="sub">${r.counts.done} of ${r.counts.total} tasks done</div></div>
    <div class="card stat"><div class="label">Completed</div><div class="value">${r.counts.completedInPeriod}</div><div class="sub">${r.period.days ? `in the ${esc(r.period.label.toLowerCase())}` : "in total"}</div></div>
    <div class="card stat"><div class="label">Overdue</div><div class="value"${r.counts.overdue ? ' style="color:#b91c1c"' : ""}>${r.counts.overdue}</div><div class="sub">open past due date</div></div>
    <div class="card stat"><div class="label">Blocked</div><div class="value"${r.counts.blocked ? ' style="color:#b91c1c"' : ""}>${r.counts.blocked}</div><div class="sub">waiting on something</div></div>
    <div class="card stat"><div class="label">Due next 7 days</div><div class="value">${r.counts.dueSoon}</div><div class="sub">still open</div></div>
    <div class="card stat"><div class="label">${r.daysLeft !== null && r.daysLeft < 0 ? "Days late" : "Days left"}</div><div class="value">${r.daysLeft === null || r.project.status === "done" ? "—" : Math.abs(r.daysLeft)}</div><div class="sub">${r.project.due_date ? `due ${esc(formatDate(r.project.due_date))}` : "no due date"}</div></div>
  </div>

  <h2>Momentum</h2>
  <div class="card">${weeklyChart(r.weeks)}</div>

  <h2>Needs attention</h2>
  <div class="two">
    ${taskList("Overdue", r.focus.overdue, { empty: "Nothing overdue." }, name)}
    ${taskList("Blocked", r.focus.blocked, { empty: "Nothing blocked." }, name)}
    ${taskList("Due in the next 7 days", r.focus.dueSoon, { empty: "Nothing due this week." }, name)}
    ${taskList("Waiting for review", r.focus.inReview, { empty: "Nothing in review." }, name)}
  </div>

  <h2>Completed ${r.period.days ? `in the ${esc(r.period.label.toLowerCase())}` : "so far"}</h2>
  ${taskList("Completed", r.focus.completedInPeriod, { showCompleted: true, empty: "No tasks completed in this period." }, name)}

  <h2>Team</h2>
  <div class="card table-wrap"><table class="data">
    <thead><tr><th>Person</th><th class="num">Open</th><th class="num">Overdue</th><th class="num">Done ${r.period.days ? "in period" : "so far"}</th><th class="num">Done total</th></tr></thead>
    <tbody>${r.people.length ? r.people.map((p) => `<tr><td>${esc(p.name)}</td><td class="num">${p.open}</td><td class="num${p.overdue ? " late" : ""}">${p.overdue}</td><td class="num">${p.doneInPeriod}</td><td class="num">${p.done}</td></tr>`).join("") : `<tr><td colspan="5" class="empty">No tasks yet.</td></tr>`}</tbody>
  </table></div>

  <h2>All tasks <span class="count">${r.counts.total}</span></h2>
  <div class="card table-wrap"><table class="data">
    <thead><tr><th>Task</th><th>Assignee</th><th>Status</th><th>Priority</th><th>Due</th><th>Completed</th></tr></thead>
    <tbody>${r.allTasks.length ? r.allTasks.map((t) => `<tr>
      <td>${esc(t.title)}</td><td>${esc(t.assignee)}</td><td>${pill(byId(TASK_STATUSES, t.status))}</td>
      <td>${esc(byId(PRIORITIES, t.priority).label)}</td>
      <td${t.overdue ? ' class="late"' : ""}>${esc(dueText(t.due_date))}${t.overdue ? " · overdue" : ""}</td>
      <td>${t.completed_at ? esc(formatDate(toISODate(new Date(t.completed_at)))) : "—"}</td></tr>`).join("") : `<tr><td colspan="6" class="empty">No tasks yet.</td></tr>`}</tbody>
  </table></div>

  ${r.discussion.length ? `<h2>Discussion</h2><div class="card"><ul class="feed">${r.discussion.map((c) => `<li><time>${esc(when(c.when))}</time><div><b>${esc(c.who)}</b><p class="quote">${esc(c.body)}</p></div></li>`).join("")}</ul></div>` : ""}

  <h2>Activity <span class="count">${r.events.length}</span></h2>
  <div class="card">${r.events.length ? `<ul class="feed">${r.events.slice(0, 60).map((e) => `<li><time>${esc(when(e.when))}</time><span><b>${esc(e.who)}</b> ${esc(e.what)}</span></li>`).join("")}</ul>${r.events.length > 60 ? `<p class="more">+ ${r.events.length - 60} earlier updates</p>` : ""}` : `<p class="empty">No activity in this period.</p>`}</div>

  <footer>${esc(brand)} · ${esc(r.project.title)} · ${esc(r.period.label)} (${esc(periodText)}) · generated ${esc(when(r.generatedAt))}</footer>
</main></body></html>`;
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "project";

export function reportFileName(report) {
  return `${slug(report.project.title)}-report-${report.period.end}.html`;
}

export function downloadReport(report, html) {
  const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: reportFileName(report) });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
