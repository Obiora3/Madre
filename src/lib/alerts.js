// Tells the server a task was just assigned or blocked, or a comment mentions someone, so it
// can alert the right person. Fire-and-forget: a failed alert must never block or undo the save.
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

/** A new comment mentions teammates: the server alerts each of them. */
export function notifyMentions(commentId) {
  return postAlert({ type: "mentioned", commentId });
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
