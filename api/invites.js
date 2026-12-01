// POST /api/invites — admins invite people to their workspace by email.
//   { action: "send", emails: ["a@b.com", ...], role: "member" | "admin" }
//       Creates (or reuses) a pending invite per email and emails each person a link.
//   { action: "resend", inviteId }
//       Emails a pending invite again and gives it a fresh 14 days.
// The link is <app>/?invite=<token>. Opening it and signing in (or signing up) with the invited
// email adds the person to the workspace (public.accept_invite). Only admins can call this, and only
// for their own workspace. Invites to people already on the team are skipped.
import { adminClient, must, sendJson } from "./_lib/alerts.js";
import { isDeliverableEmail, sendEmail } from "./_lib/delivery.js";
import { appUrl, inviteMessage } from "./_lib/messages.js";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MAX_PER_REQUEST = 20;
const RESEND_GAP_MS = 60_000;
const TTL_MS = 14 * 86_400_000;

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "Use POST." });
  try {
    const db = adminClient();
    const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const { data: auth, error: authError } = await db.auth.getUser(token);
    if (authError || !auth?.user) return sendJson(res, 401, { error: "Sign in required." });

    const actor = await must(db.from("members").select("*").eq("id", auth.user.id).maybeSingle());
    if (!actor?.workspace_id || actor.role !== "admin") return sendJson(res, 403, { error: "Only admins can invite people." });
    const workspace = await must(db.from("workspaces").select("id, name").eq("id", actor.workspace_id).single());
    const base = appUrl(req);

    const { action } = req.body || {};
    if (action === "send") return sendJson(res, ...(await sendInvites(db, { actor, workspace, base, body: req.body })));
    if (action === "resend") return sendJson(res, ...(await resendInvite(db, { actor, workspace, base, inviteId: req.body.inviteId })));
    return sendJson(res, 400, { error: "Expected { action: 'send', emails, role } or { action: 'resend', inviteId }." });
  } catch (err) {
    console.error("invites:", err);
    return sendJson(res, 500, { error: err.message });
  }
}

async function sendInvites(db, { actor, workspace, base, body }) {
  const role = body.role === "admin" ? "admin" : "member";
  const emails = [...new Set((Array.isArray(body.emails) ? body.emails : [])
    .map((e) => String(e || "").trim().toLowerCase()).filter(Boolean))];
  if (!emails.length) return [400, { error: "Add at least one email address." }];
  if (emails.length > MAX_PER_REQUEST) return [400, { error: `Invite up to ${MAX_PER_REQUEST} people at a time.` }];

  const members = await must(db.from("members").select("email").eq("workspace_id", workspace.id));
  const onTeam = new Set(members.map((m) => m.email.toLowerCase()));
  const pending = await must(db.from("invites").select("*").eq("workspace_id", workspace.id).eq("status", "pending"));
  const pendingBy = new Map(pending.map((i) => [i.email.toLowerCase(), i]));

  const results = [];
  for (const email of emails) {
    if (!EMAIL.test(email)) { results.push({ email, status: "skipped", reason: "Not a valid email address" }); continue; }
    if (onTeam.has(email)) { results.push({ email, status: "skipped", reason: "Already on the team" }); continue; }

    let invite = pendingBy.get(email);
    if (invite) {
      // Re-inviting: keep the same link, refresh the role and the expiry.
      invite = await must(db.from("invites").update({ role, expires_at: new Date(Date.now() + TTL_MS).toISOString() })
        .eq("id", invite.id).select().single());
    } else {
      invite = await must(db.from("invites").insert({ workspace_id: workspace.id, email, role, invited_by: actor.id }).select().single());
    }
    results.push(await emailInvite(db, { invite, actor, workspace, base }));
  }
  return [200, { results }];
}

async function resendInvite(db, { actor, workspace, base, inviteId }) {
  const invite = await must(db.from("invites").select("*").eq("id", String(inviteId || "")).maybeSingle());
  if (!invite || invite.workspace_id !== workspace.id) return [404, { error: "Invite not found." }];
  if (invite.status !== "pending") return [400, { error: `This invite was already ${invite.status}.` }];
  if (invite.last_sent_at && Date.now() - new Date(invite.last_sent_at).getTime() < RESEND_GAP_MS) {
    return [429, { error: "It was just sent. Try again in a minute." }];
  }
  const fresh = await must(db.from("invites").update({ expires_at: new Date(Date.now() + TTL_MS).toISOString() })
    .eq("id", invite.id).select().single());
  return [200, { results: [await emailInvite(db, { invite: fresh, actor, workspace, base })] }];
}

async function emailInvite(db, { invite, actor, workspace, base }) {
  const link = `${base}/?invite=${invite.token}`;
  const out = { email: invite.email, inviteId: invite.id };
  if (!isDeliverableEmail(invite.email)) return { ...out, status: "created", reason: "Test address: copy the link instead" };

  const message = inviteMessage({ workspace, inviter: actor, role: invite.role, link, expiresAt: invite.expires_at });
  const sent = await sendEmail({
    to: invite.email, subject: message.subject, html: message.html, text: message.text,
    idempotencyKey: `invite:${invite.id}:${invite.send_count + 1}`,
  });
  if (!sent.ok) return { ...out, status: "failed", reason: sent.reason || sent.error };
  await db.from("invites").update({ send_count: invite.send_count + 1, last_sent_at: new Date().toISOString() }).eq("id", invite.id);
  return { ...out, status: sent.dryRun ? "dry-run" : "sent" };
}
