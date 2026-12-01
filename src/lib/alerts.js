// Tells the server a task was just assigned or blocked, or a meeting was set up, moved or cancelled,
// so it can alert the right people. Fire-and-forget: a failed alert must never block or undo the save.
import { supabase } from "./supabase.js";

async function postAlert(body) {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    const resp = await fetch("/api/alerts", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    if (!resp.ok) console.warn("Alert not sent:", (await resp.json().catch(() => ({}))).error ?? resp.status);
  } catch (err) {
    console.warn("Alert not sent:", err.message);
  }
}

export function notifyTaskChange(type, taskId) {
  return postAlert({ type, taskId });
}

/** change: "invited" (new meeting or people added), "updated" (time changed), "cancelled" (before deleting). */
export function notifyMeeting(change, eventId, added = []) {
  return postAlert({ type: "meeting", change, eventId, added });
}

/** Decides which meeting alerts a save should trigger, comparing before and after. */
export function alertsForMeetingSave(before, after) {
  if (!before) {
    notifyMeeting("invited", after.id);
    return;
  }
  const added = (after.attendee_ids ?? []).filter((id) => !(before.attendee_ids ?? []).includes(id));
  if (added.length) notifyMeeting("invited", after.id, added);
  const moved = Date.parse(before.starts_at) !== Date.parse(after.starts_at) || before.duration_min !== after.duration_min;
  if (moved) notifyMeeting("updated", after.id, added);
}

/** Decides which alerts a task save should trigger, comparing before and after. */
export function alertsForTaskSave(before, after, meId) {
  if (after.assignee_id && after.assignee_id !== meId && after.assignee_id !== before?.assignee_id) {
    notifyTaskChange("assigned", after.id);
  }
  if (after.status === "blocked" && before?.status !== "blocked") {
    notifyTaskChange("blocked", after.id);
  }
}

/** After a comment is posted or edited: the server emails people mentioned, replied to, or assigned to the task. */
export function notifyComment(commentId) {
  return postAlert({ type: "comment", commentId });
}
