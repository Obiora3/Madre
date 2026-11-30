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

// Same reds, ambers and greens as the app (see --red / --orange / --green and .prio in pane.css).
const TONES = {
  good: { fg: "#15803d", bg: "rgba(34,197,94,.10)", icon: "✓" },
  warning: { fg: "#b45309", bg: "rgba(245,158,11,.12)", icon: "!" },
  critical: { fg: "#dc2626", bg: "rgba(239,68,68,.10)", icon: "!" },
  neutral: { fg: "#2d3137", bg: "rgba(0,0,0,.045)", icon: "‖" },
};

const initials = (name) => String(name ?? "?").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

/** The app's tag: a soft chip with a coloured dot (.tag in pane.css). */
function pill(option) {
  return `<span class="tag"><i style="background:${option.color}"></i>${esc(option.label)}</span>`;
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

export function renderReportHtml(r, { brand = "Madre", accent = "#3b82f6" } = {}) {
  if (!/^#[0-9a-f]{3,8}$|^rgb/i.test(accent)) accent = "#3b82f6";
  const status = byId(PROJECT_STATUSES, r.project.status);
  const priority = byId(PRIORITIES, r.project.priority);
  const tone = TONES[r.health.tone];
  const periodText = r.period.days ? `${formatDate(r.period.start, { year: true })} – ${formatDate(r.period.end, { year: true })}` : `Since ${formatDate(r.period.start, { year: true })}`;
  const name = r.memberName;
  const late = r.project.status !== "done" && r.daysLeft !== null && r.daysLeft < 0 ? `${Math.abs(r.daysLeft)} day${Math.abs(r.daysLeft) === 1 ? "" : "s"} late` : "";

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(r.project.title)} – project report</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
  /* Matches the app (index.css tokens + pane.css): Inter, 22px cards, 16px stat tiles, soft tags. */
  :root { --ink:#15171a; --ink-2:#2d3137; --muted:#6b717b; --faint:#a1a6ae; --line:rgba(0,0,0,.08); --soft:rgba(0,0,0,.045);
    --accent:${accent}; --green:#22c55e; --red:#dc2626; --radius:22px;
    --shadow:0 1px 2px rgba(30,40,60,.04), 0 8px 24px rgba(30,40,60,.06); }
  * { box-sizing:border-box; }
  body { margin:0; background:#f4f5f7; color:var(--ink); font:14px/1.5 "Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing:antialiased; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  main { max-width:960px; margin:0 auto; padding:28px 24px 40px; }
  .hero { position:relative; overflow:hidden; background:#fff; border:1px solid var(--line); border-radius:var(--radius); box-shadow:var(--shadow);
    padding:22px 24px 18px; margin-bottom:12px; }
  .hero::before { content:""; position:absolute; inset:0; pointer-events:none;
    background:radial-gradient(110% 130% at 100% 0%, color-mix(in srgb, var(--accent) 16%, transparent), transparent 55%),
               radial-gradient(70% 90% at 0% 100%, color-mix(in srgb, var(--accent) 6%, transparent), transparent 60%); }
  .hero > * { position:relative; }
  .hero-top { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }
  .brand { display:inline-flex; align-items:center; gap:10px; font-size:12px; color:var(--muted); }
  .brand b { color:var(--ink); font-weight:600; }
  .brand .sep { margin:0 6px; color:var(--faint); }
  .mark { width:30px; height:30px; border-radius:10px; display:grid; place-items:center; color:#fff; font-size:12px; font-weight:700;
    background:linear-gradient(160deg, color-mix(in srgb, var(--accent) 75%, white), var(--accent));
    box-shadow:0 4px 14px color-mix(in srgb, var(--accent) 30%, transparent), inset 0 1px 0 rgba(255,255,255,.35); }
  .period { display:inline-flex; align-items:center; flex-wrap:wrap; gap:6px 8px; font-size:12px; color:var(--muted); }
  .period .range { white-space:nowrap; }
  .chip { white-space:nowrap; padding:4px 10px; border-radius:999px; font-weight:600; font-size:11px; color:var(--accent);
    background:color-mix(in srgb, var(--accent) 12%, white); border:1px solid color-mix(in srgb, var(--accent) 22%, transparent); }
  h1 { font-size:34px; font-weight:700; letter-spacing:-1px; line-height:1.15; margin:22px 0 0; }
  .for { margin:6px 0 0; font-size:14px; color:var(--muted); }
  .for b { color:var(--ink-2); font-weight:600; }
  .facts { display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:8px; margin-top:20px; }
  .fact { background:rgba(255,255,255,.7); border:1px solid var(--line); border-radius:14px; padding:10px 12px; min-width:0; }
  .fact.wide { grid-column:span 2; }
  .fact .k { font-size:11px; font-weight:500; color:var(--muted); margin-bottom:5px; }
  .fact .v { display:flex; align-items:center; gap:7px; font-size:13px; font-weight:600; color:var(--ink); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .fact .note { font-size:11px; margin-top:3px; }
  .fact .arrow { color:var(--faint); font-weight:400; }
  .av { width:22px; height:22px; border-radius:50%; flex:none; display:grid; place-items:center; font-size:9px; font-weight:700; color:#fff;
    background:linear-gradient(160deg, color-mix(in srgb, var(--accent) 70%, white), var(--accent)); }
  .generated { margin-top:14px; font-size:11px; color:var(--faint); text-align:right; }
  @media (max-width:520px) {
    .hero { padding:16px 16px 14px; }
    .facts { grid-template-columns:repeat(2, minmax(0, 1fr)); }
    .fact.wide, .fact.owner { grid-column:span 2; }
    h1 { font-size:26px; margin-top:16px; }
  }
  h2 { font-size:14px; font-weight:600; margin:28px 0 10px; padding:0 4px; }
  h3 { font-size:14px; font-weight:600; margin:0 0 10px; }
  .muted { color:var(--muted); } .small { font-size:12px; }
  .tag { display:inline-flex; align-items:center; gap:5px; padding:3px 8px; border-radius:8px; font-size:11px; font-weight:600;
    background:var(--soft); color:var(--ink-2); white-space:nowrap; vertical-align:middle; }
  .tag i { width:6px; height:6px; border-radius:50%; flex:none; }
  .health { display:flex; gap:12px; align-items:flex-start; border-radius:16px; padding:14px 16px; border:1px solid var(--line); }
  .health .icon { flex:none; width:26px; height:26px; border-radius:50%; color:#fff; font-weight:700; display:flex; align-items:center; justify-content:center; font-size:13px; }
  .health strong { display:block; font-size:15px; font-weight:600; }
  .cards { display:grid; grid-template-columns:repeat(auto-fit, minmax(130px, 1fr)); gap:10px; margin-top:12px; }
  .card { background:#fff; border:1px solid var(--line); border-radius:var(--radius); padding:16px; box-shadow:var(--shadow); break-inside:avoid; }
  .card.stat { border-radius:16px; padding:12px 14px; }
  .stat .label { font-size:11px; font-weight:500; color:var(--muted); }
  .stat .value { font-size:22px; font-weight:700; letter-spacing:-.3px; line-height:1.2; margin-top:3px; font-variant-numeric:tabular-nums; }
  .stat .sub { font-size:11px; color:var(--faint); margin-top:2px; }
  .progress { height:6px; background:var(--soft); border-radius:3px; margin-top:8px; overflow:hidden; }
  .progress div { height:100%; background:var(--green); border-radius:3px; }
  .two { display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:10px; }
  .list ul { list-style:none; margin:0; padding:0; }
  .list li { padding:8px 0; border-top:1px solid var(--line); }
  .list li:first-child { border-top:0; padding-top:0; }
  .list .t { display:block; font-weight:600; font-size:13px; }
  .list .m { display:block; font-size:11px; color:var(--muted); margin-top:2px; }
  .count { color:var(--faint); font-weight:500; }
  .empty, .more { color:var(--faint); font-size:12px; margin:0; }
  .chart { margin:0; }
  .plot { position:relative; display:flex; align-items:flex-end; gap:4px; border-bottom:1px solid var(--line); margin-left:24px; }
  .grid { position:absolute; left:0; right:0; border-top:1px dashed var(--line); z-index:0; }
  .grid span { position:absolute; left:-24px; top:-8px; font-size:10px; color:var(--faint); width:20px; text-align:right; }
  .col { position:relative; z-index:1; flex:1; height:100%; display:flex; align-items:flex-end; justify-content:center; cursor:default; border-radius:8px 8px 0 0; }
  .col:hover { background:var(--soft); }
  .bar { width:min(60%, 36px); background:var(--accent); border-radius:6px 6px 0 0; }
  .col.current .bar { background:repeating-linear-gradient(45deg, var(--accent) 0 4px, color-mix(in srgb, var(--accent) 45%, white) 4px 8px); }
  .axis { width:calc(100% - 24px); margin-left:24px; border-collapse:collapse; table-layout:fixed; }
  .axis td { text-align:center; font-size:10px; color:var(--muted); padding-top:6px; }
  .axis .vals td { font-size:12px; font-weight:600; color:var(--ink); padding-top:0; }
  figcaption { font-size:11px; color:var(--faint); margin-top:8px; }
  .table-wrap { overflow-x:auto; padding:6px 8px; }
  table.data { width:100%; border-collapse:collapse; font-size:13px; }
  table.data th { text-align:left; font-weight:500; color:var(--muted); font-size:11px; padding:8px; border-bottom:1px solid var(--line); white-space:nowrap; }
  table.data td { padding:9px 8px; border-bottom:1px solid var(--line); vertical-align:middle; }
  table.data tr:last-child td { border-bottom:0; }
  table.data td.num, table.data th.num { text-align:right; font-variant-numeric:tabular-nums; }
  .late { color:var(--red); font-weight:600; }
  .feed { list-style:none; margin:0; padding:0; }
  .feed li { display:flex; gap:12px; padding:8px 0; border-top:1px solid var(--line); font-size:13px; }
  .feed li:first-child { border-top:0; padding-top:0; }
  .feed time { flex:none; width:118px; color:var(--faint); font-size:12px; }
  .quote { white-space:pre-wrap; margin:2px 0 0; color:var(--ink); }
  footer { margin-top:32px; padding:12px 4px 0; border-top:1px solid var(--line); font-size:11px; color:var(--faint); }
  @media print {
    body { background:#fff; }
    main { padding:0; max-width:none; }
    .card { box-shadow:none; }
    h2 { break-after:avoid; }
    .col:hover { background:none; }
    a { color:inherit; text-decoration:none; }
  }
  @page { margin:16mm 14mm; }
</style></head>
<body><main>
  <header class="hero">
    <div class="hero-top">
      <div class="brand"><span class="mark">${esc(initials(brand))}</span><span><b>${esc(brand)}</b><span class="sep">/</span>Project report</span></div>
      <div class="period"><span class="chip">${esc(r.period.label)}</span><span class="range">${esc(periodText)}</span></div>
    </div>
    <h1>${esc(r.project.title)}</h1>
    ${r.client?.name ? `<p class="for">for <b>${esc(r.client.name)}</b></p>` : ""}
    <div class="facts">
      <div class="fact owner"><div class="k">Owner</div><div class="v"><span class="av">${esc(initials(r.owner))}</span>${esc(r.owner)}</div></div>
      <div class="fact"><div class="k">Status</div><div class="v">${pill(status)}</div></div>
      <div class="fact"><div class="k">Priority</div><div class="v">${pill(priority)}</div></div>
      <div class="fact wide"><div class="k">Timeline</div><div class="v">${esc(r.project.start_date ? formatDate(r.project.start_date, { year: !r.project.due_date }) : "No start")}<span class="arrow">→</span>${esc(r.project.due_date ? formatDate(r.project.due_date, { year: true }) : "No due date")}</div>${late ? `<div class="note late">${late}</div>` : ""}</div>
      ${r.project.budget != null ? `<div class="fact"><div class="k">Budget</div><div class="v">${esc(formatMoney(r.project.budget))}</div></div>` : ""}
    </div>
    <div class="generated">Generated ${esc(when(r.generatedAt))}</div>
  </header>

  <div class="health" style="background:${tone.bg}">
    <span class="icon" style="background:${tone.fg}" aria-hidden="true">${tone.icon}</span>
    <div><strong style="color:${tone.fg}">${esc(r.health.label)}</strong><span class="muted">${esc(r.health.reason)}</span>
    <p style="margin:6px 0 0">${esc(r.headline)}</p></div>
  </div>

  <div class="cards">
    <div class="card stat"><div class="label">Progress</div><div class="value">${r.progress}%</div><div class="progress"><div style="width:${r.progress}%"></div></div><div class="sub">${r.counts.done} of ${r.counts.total} tasks done</div></div>
    <div class="card stat"><div class="label">Completed</div><div class="value">${r.counts.completedInPeriod}</div><div class="sub">${r.period.days ? `in the ${esc(r.period.label.toLowerCase())}` : "in total"}</div></div>
    <div class="card stat"><div class="label">Overdue</div><div class="value"${r.counts.overdue ? ' style="color:var(--red)"' : ""}>${r.counts.overdue}</div><div class="sub">open past due date</div></div>
    <div class="card stat"><div class="label">Blocked</div><div class="value"${r.counts.blocked ? ' style="color:var(--red)"' : ""}>${r.counts.blocked}</div><div class="sub">waiting on something</div></div>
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
