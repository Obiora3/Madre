// POST /api/alerts  { type: "assigned" | "blocked", taskId }
// Called by the app right after a task is assigned or marked blocked.
// The caller only says *which* task changed; the server reads the task itself and
// decides who (if anyone) to alert, so this can't be used to message arbitrary people.
import { adminClient, deliver, must, sendJson } from "./_lib/alerts.js";
import { appUrl, taskMessage } from "./_lib/messages.js";

const UUID = /^[0-9a-f-]{36}$/i;

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "Use POST." });

  try {
    const db = adminClient();
    const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const { data: auth, error: authError } = await db.auth.getUser(token);
    if (authError || !auth?.user) return sendJson(res, 401, { error: "Sign in required." });

    const { type, taskId } = req.body || {};
    if (!["assigned", "blocked"].includes(type) || !UUID.test(taskId ?? "")) {
      return sendJson(res, 400, { error: "Expected { type: 'assigned' | 'blocked', taskId }." });
    }

    const [actor, task] = await Promise.all([
      must(db.from("members").select("*").eq("id", auth.user.id).maybeSingle()),
      must(db.from("tasks").select("*").eq("id", taskId).maybeSingle()),
    ]);
    if (!actor || !task || task.workspace_id !== actor.workspace_id) return sendJson(res, 404, { error: "Task not found." });

    const project = await must(db.from("projects").select("*").eq("id", task.project_id).single());
    const client = project.client_id ? await must(db.from("clients").select("name").eq("id", project.client_id).maybeSingle()) : null;

    // Who gets it, and which change it is about (so a later re-assignment alerts again).
    let recipientId;
    let change;
    const history = await must(
      db.from("activity").select("id, kind, meta, created_at").eq("task_id", task.id)
        .order("created_at", { ascending: false }).limit(25),
    );
    if (type === "assigned") {
      recipientId = task.assignee_id;
      change = history.find((a) => (a.kind === "task_assigned" && a.meta?.to === recipientId) || a.kind === "task_created");
    } else {
      if (task.status !== "blocked") return sendJson(res, 200, { sent: [], reason: "Task isn't blocked." });
      recipientId = project.owner_id;
      change = history.find((a) => a.kind === "task_status" && a.meta?.to === "blocked") ?? history.find((a) => a.kind === "task_created");
    }

    if (!recipientId) return sendJson(res, 200, { sent: [], reason: type === "assigned" ? "Task is unassigned." : "Project has no owner." });
    if (recipientId === actor.id) return sendJson(res, 200, { sent: [], reason: "No alert for your own change." });

    const recipient = await must(db.from("members").select("*").eq("id", recipientId).maybeSingle());
    if (!recipient || recipient.workspace_id !== task.workspace_id) return sendJson(res, 200, { sent: [], reason: "Recipient isn't in this workspace." });

    const kind = type === "assigned" ? "task_assigned" : "task_blocked";
    const message = taskMessage(kind, { task, project, client, recipient, actor, base: appUrl(req) });
    const results = await deliver(db, recipient, message, {
      kind,
      entityId: task.id,
      dedupeKey: `${kind}:${task.id}:${change?.id ?? task.updated_at}`,
    });
    return sendJson(res, 200, { sent: results });
  } catch (err) {
    console.error("alerts:", err);
    return sendJson(res, 500, { error: err.message });
  }
}
