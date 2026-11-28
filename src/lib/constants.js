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
