// GET /api/cron/daily-reminders  (Vercel Cron, every morning; see vercel.json)
//
// For each member:
//  - one summary email: their overdue tasks, tasks due today and tomorrow,
//    blocked tasks in projects they own, and today's meetings they're invited to;
//  - WhatsApp: one message per overdue or due-today task, at most
//    MAX_WHATSAPP_PER_PERSON, most urgent first.
// Every alert is recorded in notifications_sent, so re-running the job the same
// day (or running it hourly on a paid plan) never sends anything twice.
import { adminClient, deliver, must, sendJson } from "../_lib/alerts.js";
import { appUrl, digestMessage, localDate, taskMessage } from "../_lib/messages.js";
import { purgeOldTrash } from "../_lib/trash.js";

const ZONE = () => process.env.ALERTS_TIMEZONE || "Africa/Lagos";
const dayOf = (ts) => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE(), year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ts));

/** Meetings starting today in the agency's time zone ([] before the meetings table exists). */
async function todaysMeetings(db, today) {
  // A window wide enough for any time zone, then trimmed to the local day.
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 14 * 3600_000).toISOString();
  const to = new Date(Date.parse(`${today}T23:59:59Z`) + 14 * 3600_000).toISOString();
  const { data, error } = await db.from("events").select("*").gte("starts_at", from).lte("starts_at", to).order("starts_at");
  if (error) return [];
  return data.filter((e) => dayOf(e.starts_at) === today);
}

const MAX_WHATSAPP_PER_PERSON = 3;
const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };
const urgency = (a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];

export default async function handler(req, res) {
  // Vercel Cron sends "Authorization: Bearer <CRON_SECRET>".
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return sendJson(res, 401, { error: "Unauthorized." });

  try {
    const db = adminClient();
    const today = localDate(0);
    const tomorrow = localDate(1);
    const base = appUrl(req);
    const trash = await purgeOldTrash(db).catch((err) => ({ error: err.message }));

    // Open tasks due by tomorrow, plus every blocked task, in projects that are still running.
    const [dueTasks, blockedTasks, projects, meetings] = await Promise.all([
      must(db.from("tasks").select("*").neq("status", "done").not("due_date", "is", null).lte("due_date", tomorrow)),
      must(db.from("tasks").select("*").eq("status", "blocked")),
      must(db.from("projects").select("*").in("status", ["active", "planning"])),
      todaysMeetings(db, today),
    ]);
    // Nothing in the Trash gets a reminder.
    const projectsById = new Map(projects.filter((p) => !p.deleted_at).map((p) => [p.id, p]));
    const live = (t) => !t.deleted_at && projectsById.has(t.project_id);

    const memberIds = new Set();
    for (const t of dueTasks.filter(live)) if (t.assignee_id) memberIds.add(t.assignee_id);
    for (const t of blockedTasks.filter(live)) { const owner = projectsById.get(t.project_id).owner_id; if (owner) memberIds.add(owner); }
    for (const e of meetings) for (const id of e.attendee_ids ?? []) memberIds.add(id);
    if (memberIds.size === 0) return sendJson(res, 200, { date: today, people: 0, results: [], trash });

    const members = await must(db.from("members").select("*").in("id", [...memberIds]).not("workspace_id", "is", null));
    const clientIds = [...new Set(projects.map((p) => p.client_id).filter(Boolean))];
    const clients = clientIds.length ? await must(db.from("clients").select("id, name").in("id", clientIds)) : [];
    const clientsById = new Map(clients.map((c) => [c.id, c]));

    const results = [];
    for (const member of members) {
      const sameWorkspace = (t) => t.workspace_id === member.workspace_id && live(t);
      const mine = dueTasks.filter((t) => sameWorkspace(t) && t.assignee_id === member.id);
      const sections = {
        overdue: mine.filter((t) => t.due_date < today).sort(urgency),
        today: mine.filter((t) => t.due_date === today).sort(urgency),
        tomorrow: mine.filter((t) => t.due_date === tomorrow).sort(urgency),
        blocked: blockedTasks.filter((t) => sameWorkspace(t) && projectsById.get(t.project_id).owner_id === member.id).sort(urgency),
        meetings: meetings.filter((e) => e.workspace_id === member.workspace_id && (e.attendee_ids ?? []).includes(member.id)),
      };
      if (!Object.values(sections).some((list) => list.length)) continue;

      // Summary email, once per person per day.
      results.push(...(await deliver(db, member, digestMessage({ recipient: member, sections, base, projectsById }), {
        kind: "daily_digest", entityId: member.id, dedupeKey: `daily_digest:${today}`, channels: ["email"],
      })));

      // WhatsApp, per urgent task. Overdue is sent once per due date, not every day.
      const urgent = [
        ...sections.overdue.map((t) => ["task_overdue", t]),
        ...sections.today.map((t) => ["task_due_today", t]),
      ].slice(0, MAX_WHATSAPP_PER_PERSON);
      for (const [kind, task] of urgent) {
        const project = projectsById.get(task.project_id);
        const message = taskMessage(kind, { task, project, client: clientsById.get(project.client_id), recipient: member, base });
        results.push(...(await deliver(db, member, message, {
          kind, entityId: task.id, dedupeKey: `${kind}:${task.id}:${task.due_date}`, channels: ["whatsapp"],
        })));
      }
    }

    const tally = results.reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] ?? 0) + 1 }), {});
    return sendJson(res, 200, { date: today, people: new Set(results.map((r) => r.to)).size, tally, results });
  } catch (err) {
    console.error("daily-reminders:", err);
    return sendJson(res, 500, { error: err.message });
  }
}
