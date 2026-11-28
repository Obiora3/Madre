// Small pieces from the Pane sample shared by Home and the Tasks board.
import { FlagIcon } from "./icons.jsx";
import { projectColor } from "../lib/constants.js";
import { daysFromToday, formatDate, parseDate } from "../lib/format.js";

/** Coloured-dot tag: a project (coloured from its id) or a client (grey dot). */
export function Tag({ label, color = "var(--muted)" }) {
  if (!label) return null;
  return <span className="tag"><i style={{ background: color }} />{label}</span>;
}

export const ProjectTag = ({ project }) => (project ? <Tag label={project.title} color={projectColor(project.id)} /> : null);

/** The sample shows a badge for Urgent and High only; Madre adds Blocked (decision: keep, styled like Urgent). */
export function PriorityBadge({ priority, status }) {
  if (status === "blocked") return <span className="prio blocked"><FlagIcon className="ic xs" />Blocked</span>;
  if (priority === "urgent") return <span className="prio urgent"><FlagIcon className="ic xs" />Urgent</span>;
  if (priority === "high") return <span className="prio high">High</span>;
  return null;
}

/** The sample's due labels: Today, Tomorrow, Yesterday, a weekday this week, else "Oct 23". */
export function dueLabel(iso) {
  const d = daysFromToday(iso);
  if (d === null) return "";
  if (d === 0) return "Today";
  if (d === 1) return "Tomorrow";
  if (d === -1) return "Yesterday";
  if (d > 1 && d < 7) return parseDate(iso).toLocaleDateString(undefined, { weekday: "short" });
  return formatDate(iso);
}

export const dueTone = (iso, done) => {
  if (done || !iso) return "";
  const d = daysFromToday(iso);
  return d < 0 ? "late" : d === 0 ? "today" : "";
};
