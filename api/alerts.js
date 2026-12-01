// POST /api/alerts  { type: "assigned" | "blocked", taskId }
// Called by the app right after a task is assigned or marked blocked.
// The caller only says *which* task changed; the server reads the task itself and
// decides who (if anyone) to alert, so this can't be used to message arbitrary people.
//
// V3: if the recipient is in a focus session, the alert is held (held_alerts) instead of sent.
// POST /api/alerts  { type: "release" }  — called by the app when the caller's focus session ends —
// sends everything that was held for them, through the same exactly-once delivery.
//
// Comments: POST /api/alerts { type: "comment", commentId } sent by the app after a comment is posted or
// edited. Emails (never WhatsApp) the people mentioned, the author of the comment replied to and the
// task's assignee; the author never alerts themself, and each person hears once per comment.
//
// Meetings: POST /api/alerts { type: "meeting", change: "invited" | "updated" | "cancelled", eventId, added? }
// sent by the app after a meeting is created or edited, and just before it is deleted. The server reads
// the meeting and alerts its invited teammates (never the person who made the change); "added" only
// narrows an invite (or excludes newly added people from a time-change alert) to people actually invited.
import { adminClient, deliver, must, sendJson } from "./_lib/alerts.js";
import { isDryRun } from "./_lib/delivery.js";
import { appUrl, commentMessage, meetingMessage, taskMessage } from "./_lib/messages.js";

const UUID = /^[0-9a-f-]{36}$/i;
const MEETING_CHANGES = ["invited", "updated", "cancelled"];

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "Use POST." });

  try {
    const db = adminClient();
    const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const { data: auth, error: authError } = await db.auth.getUser(token);
    if (authError || !auth?.user) return sendJson(res, 401, { error: "Sign in required." });

    const { type, taskId } = req.body || {};
    if (type === "release") return sendJson(res, 200, await releaseHeld(db, req, auth.user.id));
    if (type === "meeting") return sendJson(res, ...(await meetingRequest(db, req, auth.user.id, req.body)));
    if (type === "comment") return sendJson(res, ...(await commentRequest(db, req, auth.user.id, req.body)));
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
  if (task.deleted_at || project.deleted_at) return { sent: [], reason: "It's in the Trash." };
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

// ── meetings ─────────────────────────────────────────────────────────────────

/** Checks a meeting alert request and works out who to tell. Returns [status, body]. */
async function meetingRequest(db, req, actorId, { change, eventId, added } = {}) {
  if (!MEETING_CHANGES.includes(change) || !UUID.test(eventId ?? "")) {
    return [400, { error: "Expected { type: 'meeting', change: 'invited' | 'updated' | 'cancelled', eventId }." }];
  }
  const [actor, event] = await Promise.all([
    must(db.from("members").select("*").eq("id", actorId).maybeSingle()),
    must(db.from("events").select("*").eq("id", eventId).maybeSingle()),
  ]);
  if (!actor || !event || event.workspace_id !== actor.workspace_id) return [404, { error: "Meeting not found." }];
  const invited = event.attendee_ids ?? [];
  if (event.created_by !== actor.id && !invited.includes(actor.id)) return [403, { error: "Only the organiser or someone invited can do that." }];

  const addedIds = Array.isArray(added) ? added.filter((id) => UUID.test(String(id))) : [];
  let recipientIds = invited;
  if (change === "invited" && addedIds.length) recipientIds = invited.filter((id) => addedIds.includes(id));
  if (change === "updated") recipientIds = invited.filter((id) => !addedIds.includes(id)); // the newly added get an invite instead
  recipientIds = recipientIds.filter((id) => id !== actor.id);
  if (!recipientIds.length) return [200, { sent: [], reason: "Nobody else to tell." }];

  return [200, await sendMeetingAlert(db, req, { change, event, actor, recipientIds })];
}

/** Alerts each recipient about a meeting (or holds it during their focus) and logs it for the bell. */
async function sendMeetingAlert(db, req, { change, event, actor, recipientIds, holdIfFocused = true, logActivity = true }) {
  const everyone = await must(db.from("members").select("*").in("id", [...new Set([...(event.attendee_ids ?? []), ...recipientIds])]));
  const attendees = everyone.filter((m) => (event.attendee_ids ?? []).includes(m.id) && m.workspace_id === event.workspace_id);
  const recipients = everyone.filter((m) => recipientIds.includes(m.id) && m.workspace_id === event.workspace_id);
  const kind = `meeting_${change}`;
  // Each person hears once per meeting invite, once per new time, and once on cancellation.
  const dedupeKey = change === "updated" ? `${kind}:${event.id}:${event.starts_at}:${event.duration_min}` : `${kind}:${event.id}`;

  if (logActivity && !isDryRun()) {
    const summary = { invited: `invited people to "${event.title}"`, updated: `moved "${event.title}"`, cancelled: `cancelled "${event.title}"` }[change];
    await db.from("activity").insert({
      workspace_id: event.workspace_id, actor_id: actor.id, kind, summary,
      meta: { to: recipients.map((r) => r.id), event_id: event.id, title: event.title, starts_at: event.starts_at, duration_min: event.duration_min },
    }); // best effort: the bell is a convenience, the alert below is what matters
  }

  const sent = [];
  let held = 0;
  for (const recipient of recipients) {
    if (holdIfFocused && (await inFocus(db, recipient.id))) {
      const { error } = await db.from("held_alerts").upsert(
        { workspace_id: event.workspace_id, recipient_id: recipient.id, actor_id: actor.id, type: kind, task_id: null, event_id: event.id, payload: { event } },
        { onConflict: "recipient_id,type,event_id", ignoreDuplicates: true },
      );
      if (!error) { held++; continue; }
      // Holding meetings needs the 20261204 migration; without it, send now.
    }
    const message = meetingMessage(change, { event, recipient, actor, attendees, base: appUrl(req) });
    sent.push(...(await deliver(db, recipient, message, { kind, entityId: event.id, dedupeKey })).map((r) => ({ ...r, to: r.to ?? recipient.name })));
  }
  return { sent, ...(held ? { held } : {}) };
}

// ── comments ─────────────────────────────────────────────────────────────────
// Email only (the bell entry comes from the activity the database writes). One email per person per
// comment, whatever the reason, so editing a comment only reaches people newly mentioned in it.

/** Checks a comment alert request. Only the comment's author can trigger it. Returns [status, body]. */
async function commentRequest(db, req, actorId, { commentId } = {}) {
  if (!UUID.test(commentId ?? "")) return [400, { error: "Expected { type: 'comment', commentId }." }];
  const [actor, comment] = await Promise.all([
    must(db.from("members").select("*").eq("id", actorId).maybeSingle()),
    must(db.from("comments").select("*").eq("id", commentId).maybeSingle()),
  ]);
  if (!actor || !comment || comment.workspace_id !== actor.workspace_id) return [404, { error: "Comment not found." }];
  if (comment.author_id !== actor.id) return [403, { error: "Only the author can send alerts for a comment." }];
  return [200, await sendCommentAlerts(db, req, { comment, actor })];
}

/** Who should hear about a comment, and why: mentioned first, then the person replied to, then the assignee. */
async function commentRecipients(db, comment, task) {
  const reasons = new Map();
  for (const id of comment.mentions ?? []) reasons.set(id, "mention");
  if (comment.parent_id) {
    const parent = await must(db.from("comments").select("author_id").eq("id", comment.parent_id).maybeSingle());
    if (parent?.author_id && !reasons.has(parent.author_id)) reasons.set(parent.author_id, "reply");
  }
  if (task?.assignee_id && !reasons.has(task.assignee_id)) reasons.set(task.assignee_id, "task");
  reasons.delete(comment.author_id);
  return reasons;
}

async function sendCommentAlerts(db, req, { comment, actor, onlyId = null, holdIfFocused = true }) {
  const [task, project] = await Promise.all([
    comment.task_id ? must(db.from("tasks").select("*").eq("id", comment.task_id).maybeSingle()) : null,
    must(db.from("projects").select("*").eq("id", comment.project_id).single()),
  ]);
  if (project.deleted_at || task?.deleted_at) return { sent: [], reason: "It's in the Trash." };
  const reasons = await commentRecipients(db, comment, task);
  if (onlyId) for (const id of [...reasons.keys()]) if (id !== onlyId) reasons.delete(id);
  if (!reasons.size) return { sent: [], reason: "Nobody else to tell." };

  const people = await must(db.from("members").select("*").in("id", [...reasons.keys()]));
  const sent = [];
  let held = 0;
  for (const recipient of people) {
    if (recipient.workspace_id !== comment.workspace_id) continue;
    const reason = reasons.get(recipient.id);
    const dedupeKey = `comment:${comment.id}`;
    if (holdIfFocused && (await inFocus(db, recipient.id))) {
      const { error } = await db.from("held_alerts").insert({
        workspace_id: comment.workspace_id, recipient_id: recipient.id, actor_id: actor.id, type: "comment",
        task_id: null, payload: { comment_id: comment.id },
      });
      if (!error) { held++; continue; }
      // Holding comments needs the 20261207 migration; without it, send now.
    }
    const message = commentMessage(reason, { comment, task, project, recipient, actor, base: appUrl(req) });
    sent.push(...(await deliver(db, recipient, message, { kind: `comment_${reason}`, entityId: comment.id, dedupeKey, channels: ["email"] })));
  }
  return { sent, ...(held ? { held } : {}) };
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
      if (h.type === "comment") {
        const [comment, actor] = await Promise.all([
          must(db.from("comments").select("*").eq("id", h.payload?.comment_id).maybeSingle()),
          h.actor_id ? must(db.from("members").select("*").eq("id", h.actor_id).maybeSingle()) : null,
        ]);
        if (!comment || !actor) continue; // comment deleted meanwhile
        const result = await sendCommentAlerts(db, req, { comment, actor, onlyId: memberId, holdIfFocused: false });
        sent.push(...(result.sent ?? []));
        continue;
      }
      if (String(h.type).startsWith("meeting_")) {
        const change = h.type.slice("meeting_".length);
        const actor = h.actor_id ? await must(db.from("members").select("*").eq("id", h.actor_id).maybeSingle()) : null;
        // A cancelled meeting is gone, so use the copy saved when the alert was held; otherwise re-read it.
        const event = change === "cancelled" ? h.payload?.event : await must(db.from("events").select("*").eq("id", h.event_id).maybeSingle());
        if (!event || !actor) continue;
        if (change !== "cancelled" && !(event.attendee_ids ?? []).includes(memberId)) continue; // uninvited meanwhile
        const result = await sendMeetingAlert(db, req, { change, event, actor, recipientIds: [memberId], holdIfFocused: false, logActivity: false });
        sent.push(...(result.sent ?? []));
        continue;
      }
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
