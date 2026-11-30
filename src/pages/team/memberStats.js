// Per-person numbers for the Team cards and the details panel, from data the page already loads.
const DAY = 86_400_000;
const STATUS_ORDER = { blocked: 0, in_progress: 1, review: 2, todo: 3 };

/** Projects a person leads or has tasks on, with progress; their tasks, open and completed. */
export function memberStats(member, { tasks, projects, focus = [] }) {
  const mine = tasks.filter((t) => t.assignee_id === member.id);
  const open = mine.filter((t) => t.status !== "done")
    .sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) || (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
  const done = mine.filter((t) => t.status === "done")
    .sort((a, b) => String(b.completed_at ?? "").localeCompare(String(a.completed_at ?? "")));

  const projectIds = new Set(mine.map((t) => t.project_id));
  const theirProjects = projects
    .filter((p) => p.owner_id === member.id || projectIds.has(p.id))
    .map((p) => {
      const all = tasks.filter((t) => t.project_id === p.id);
      const finished = all.filter((t) => t.status === "done").length;
      return {
        ...p, leads: p.owner_id === member.id, taskCount: all.length, theirs: all.filter((t) => t.assignee_id === member.id).length,
        progress: all.length ? Math.round((finished / all.length) * 100) : 0,
      };
    });
  const activeProjects = theirProjects.filter((p) => p.status !== "done").sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
  const completedProjects = theirProjects.filter((p) => p.status === "done");

  const since = (days) => Date.now() - days * DAY;
  const doneWithin = (days) => done.filter((t) => t.completed_at && Date.parse(t.completed_at) > since(days)).length;
  const focusSeconds = (days) => focus.filter((f) => f.member_id === member.id && Date.parse(f.started_at) > since(days))
    .reduce((s, f) => s + (f.focused_seconds ?? 0), 0);

  // Finished on or before the due date (tasks with a due date only).
  const dated = done.filter((t) => t.due_date && t.completed_at);
  const onTime = dated.filter((t) => t.completed_at.slice(0, 10) <= t.due_date).length;

  return {
    open, done, activeProjects, completedProjects,
    doneThisWeek: doneWithin(7), done30: doneWithin(30),
    overdue: open.filter((t) => t.due_date && t.due_date < new Date().toISOString().slice(0, 10)).length,
    focusHoursWeek: Math.round(focusSeconds(7) / 360) / 10,
    focusHours30: Math.round(focusSeconds(30) / 360) / 10,
    onTimeRate: dated.length ? Math.round((onTime / dated.length) * 100) : null,
    weeks: weeklyDone(done, 8),
  };
}

/** Tasks completed in each of the last n weeks (Monday start), oldest first. */
function weeklyDone(done, n) {
  const monday = new Date();
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return Array.from({ length: n }, (_, i) => {
    const start = new Date(monday.getTime() - (n - 1 - i) * 7 * DAY);
    const end = new Date(start.getTime() + 7 * DAY);
    return {
      label: start.toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
      count: done.filter((t) => t.completed_at && Date.parse(t.completed_at) >= start && Date.parse(t.completed_at) < end).length,
      current: i === n - 1,
    };
  });
}

/** "1.5h", "12h", "0h". */
export const hoursText = (h) => `${h % 1 ? h.toFixed(1) : h}h`;
