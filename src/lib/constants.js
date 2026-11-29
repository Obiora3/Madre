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

/** { done, total } for a task's checklist (an array of { id, text, done }). */
export function checklistProgress(task) {
  const items = Array.isArray(task?.checklist) ? task.checklist : [];
  return { done: items.filter((i) => i.done).length, total: items.length };
}
