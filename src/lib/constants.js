// Status and priority definitions. The ids match the database check constraints.
// Colours are used as solid pill backgrounds with white text, so they work in both themes.

export const PROJECT_STATUSES = [
  { id: "active", label: "Active", color: "#3b82f6" },
  { id: "planning", label: "Planning", color: "#8b5cf6" },
  { id: "on_hold", label: "On hold", color: "#f59e0b" },
  { id: "done", label: "Done", color: "#10b981" },
];

export const TASK_STATUSES = [
  { id: "todo", label: "To do", color: "#94a3b8" },
  { id: "in_progress", label: "In progress", color: "#f59e0b" },
  { id: "review", label: "In review", color: "#8b5cf6" },
  { id: "blocked", label: "Blocked", color: "#ef4444" },
  { id: "done", label: "Done", color: "#10b981" },
];

export const PRIORITIES = [
  { id: "low", label: "Low", color: "#60a5fa" },
  { id: "medium", label: "Medium", color: "#6366f1" },
  { id: "high", label: "High", color: "#7c3aed" },
  { id: "urgent", label: "Urgent", color: "#dc2626" },
];

export const byId = (list, id) => list.find((o) => o.id === id) ?? list[0];

// V3: project colours for the sample's tags, dots and cards. v2 projects have no colour of
// their own, so each gets a stable one from its id.
const PROJECT_COLORS = ["#8b5cf6", "#3b82f6", "#14b8a6", "#22c55e", "#ec4899", "#f97316", "#eab308", "#06b6d4"];
export function projectColor(id = "") {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PROJECT_COLORS[h % PROJECT_COLORS.length];
}

// The sample's four board columns. Blocked tasks sit in In progress with a red Blocked badge.
export const BOARD_COLUMNS = [
  { id: "todo", label: "To do", color: "#8a8f98" },
  { id: "in_progress", label: "In progress", color: "#3b82f6" },
  { id: "review", label: "In review", color: "#a855f7" },
  { id: "done", label: "Done", color: "#22c55e" },
];
export const boardColumnOf = (status) => (status === "blocked" ? "in_progress" : status);

/** How often a task repeats (tasks.recurrence). */
export const REPEATS = [
  { id: "daily", label: "Every day", short: "Daily" },
  { id: "weekdays", label: "Every weekday (Mon–Fri)", short: "Weekdays" },
  { id: "weekly", label: "Every week", short: "Weekly" },
  { id: "biweekly", label: "Every 2 weeks", short: "2 weeks" },
  { id: "monthly", label: "Every month", short: "Monthly" },
  { id: "quarterly", label: "Every 3 months", short: "Quarterly" },
];

/** The next due date ("YYYY-MM-DD") after iso for a repeat rule; mirrors public.next_due_date. */
export function nextDueDate(iso, rule) {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const addMonths = (n) => {
    const target = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d, last)));
  };
  let next;
  if (rule === "daily") next = new Date(date.getTime() + 86_400_000);
  else if (rule === "weekdays") {
    next = new Date(date.getTime() + 86_400_000);
    while ([0, 6].includes(next.getUTCDay())) next = new Date(next.getTime() + 86_400_000);
  } else if (rule === "weekly") next = new Date(date.getTime() + 7 * 86_400_000);
  else if (rule === "biweekly") next = new Date(date.getTime() + 14 * 86_400_000);
  else if (rule === "monthly") next = addMonths(1);
  else if (rule === "quarterly") next = addMonths(3);
  else return null;
  return next.toISOString().slice(0, 10);
}

/** { done, total } for a task's subtasks (tasks.checklist: [{ id, text, done }]). */
export function checklistProgress(task) {
  const items = Array.isArray(task?.checklist) ? task.checklist : [];
  return { done: items.filter((i) => i.done).length, total: items.length };
}

/**
 * Minutes from what someone typed: "90", "1h", "1.5h", "1h 30m", "1:30", "45m", "2 hrs".
 * Plain numbers up to 12 are hours ("2" = 2h); bigger ones are minutes ("90" = 1h 30m). null if unclear.
 */
export function parseDuration(input) {
  const s = String(input ?? "").trim().toLowerCase().replace(/,/g, ".");
  if (!s) return null;
  let m = s.match(/^(\d+):(\d{1,2})$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]) || null;
  m = s.match(/^(\d+(?:\.\d+)?)$/);
  if (m) { const n = Number(m[1]); return Math.round(n <= 12 ? n * 60 : n) || null; }
  m = s.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?|r)?)?\s*(?:(\d+)\s*m(?:in(?:ute)?s?)?)?$/);
  if (m && (m[1] || m[2])) return Math.round(Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) || null;
  return null;
}

/** "1h 30m", "45m", "3h". */
export function formatMinutes(total) {
  const n = Math.max(0, Math.round(total ?? 0));
  const h = Math.floor(n / 60);
  const m = n % 60;
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`;
}
