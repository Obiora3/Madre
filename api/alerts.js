// POST /api/alerts  { type: "assigned" | "blocked", taskId }
// Called by the app right after a task is assigned or marked blocked.
// The caller only says *which* task changed; the server reads the task itself and
// decides who (if anyone) to alert, so this can't be used to message arbitrary people.
//
// V3: if the recipient is in a focus session, the alert is held (held_alerts) instead of sent.
// POST /api/alerts  { type: "release" }  — called by the app when the caller's focus session ends —
// sends everything that was held for them, through the same exactly-once delivery.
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
    if (type === "release") return sendJson(res, 200, await releaseHeld(db, req, auth.user.id));
    if (!["assigned", "blocked"].includes(type) || !UUID.test(taskId ?? "")) {
      return sendJson(res, 400, { error: "Expected { type: 'assigned' | 'blocked', taskId } or { type: 'release' }." });
    }

    const [actor, task] = await Promise.all([
      must(db.from("members").select("*").eq("id", auth.user.id).maybeSingle()),
      must(db.from("tasks").select("*").eq("id", taskId).maybeSingle()),
    ]);
    if (!actor || !task || task.workspace_id !== actor.workspace_id) return sendJson(res, 404, { error: "Task not found." });

    const result = await sendTaskAlert(db, req, { type, task, actor });
    return sendJson(res, 200, result);
  } catch (err) {
    console.error("alerts:", err);
    return sendJson(res, 500, { error: err.message });
  }
}

/** Works out who should hear about this change and alerts them (or holds it during their focus). */
async function sendTaskAlert(db, req, { type, task, actor, holdIfFocused = true }) {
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
    if (task.status !== "blocked") return { sent: [], reason: "Task isn't blocked." };
    recipientId = project.owner_id;
    change = history.find((a) => a.kind === "task_status" && a.meta?.to === "blocked") ?? history.find((a) => a.kind === "task_created");
  }

  if (!recipientId) return { sent: [], reason: type === "assigned" ? "Task is unassigned." : "Project has no owner." };
  if (recipientId === actor.id) return { sent: [], reason: "No alert for your own change." };

  const recipient = await must(db.from("members").select("*").eq("id", recipientId).maybeSingle());
  if (!recipient || recipient.workspace_id !== task.workspace_id) return { sent: [], reason: "Recipient isn't in this workspace." };

  if (holdIfFocused && (await inFocus(db, recipient.id))) {
    const { error } = await db.from("held_alerts").upsert(
      { workspace_id: task.workspace_id, recipient_id: recipient.id, actor_id: actor.id, type, task_id: task.id },
      { onConflict: "recipient_id,type,task_id", ignoreDuplicates: true },
    );
    if (!error) return { sent: [], held: true, reason: `${recipient.name} is in focus; sent when the session ends.` };
    // If holding fails (e.g. the phase-2 migration isn't applied), fall through and send now.
  }

  const kind = type === "assigned" ? "task_assigned" : "task_blocked";
  const message = taskMessage(kind, { task, project, client, recipient, actor, base: appUrl(req) });
  const results = await deliver(db, recipient, message, {
    kind,
    entityId: task.id,
    dedupeKey: `${kind}:${task.id}:${change?.id ?? task.updated_at}`,
  });
  return { sent: results };
}

/** True while the member has a running session that hasn't run out, or a paused one. */
async function inFocus(db, memberId) {
  const { data, error } = await db.from("focus_sessions").select("status, ends_at")
    .eq("member_id", memberId).neq("status", "done").maybeSingle();
  if (error || !data) return false; // no table yet, or no session: send as normal
  return data.status === "paused" || (data.ends_at && Date.parse(data.ends_at) > Date.now());
}

/** Sends the alerts held for this member during focus. Each alert still goes out at most once. */
async function releaseHeld(db, req, memberId) {
  if (await inFocus(db, memberId)) return { sent: [], reason: "Still in focus." };
  const { data: held, error } = await db.from("held_alerts").select("*").eq("recipient_id", memberId).order("created_at");
  if (error || !held?.length) return { sent: [] };
  await db.from("held_alerts").delete().in("id", held.map((h) => h.id));

  const sent = [];
  for (const h of held) {
    try {
      const [task, actor] = await Promise.all([
        must(db.from("tasks").select("*").eq("id", h.task_id).maybeSingle()),
        h.actor_id ? must(db.from("members").select("*").eq("id", h.actor_id).maybeSingle()) : null,
      ]);
      if (!task || !actor) continue; // task deleted or actor left: nothing to say
      const result = await sendTaskAlert(db, req, { type: h.type, task, actor, holdIfFocused: false });
      sent.push(...(result.sent ?? []));
    } catch (err) {
      console.error("alerts release:", err);
    }
  }
  return { sent, released: held.length };
}
