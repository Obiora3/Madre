// Alert delivery with exactly-once bookkeeping in notifications_sent.
import { createClient } from "@supabase/supabase-js";
import { isDeliverableEmail, isDryRun, normalisePhone, sendEmail, sendWhatsApp } from "./delivery.js";

let admin;

/** Service-role client: bypasses row-level security, so it must only run on the server. */
export function adminClient() {
  if (admin) return admin;
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_SERVICE_ROLE_KEY (and the Supabase URL) must be set on the server.");
  admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}

export async function must(promise) {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
}

/**
 * Records the alert before sending it. The unique (recipient, channel, dedupe_key)
 * constraint makes a second attempt a no-op, so retries, double clicks and
 * overlapping cron runs can't send twice. Returns false if it was already sent.
 */
async function claim(db, row) {
  const { error } = await db.from("notifications_sent").insert(row);
  if (!error) return true;
  if (error.code === "23505") return false; // unique violation: already sent
  throw new Error(error.message);
}

async function release(db, row) {
  await db.from("notifications_sent").delete()
    .match({ recipient_id: row.recipient_id, channel: row.channel, dedupe_key: row.dedupe_key });
}

async function alreadySent(db, row) {
  const { count } = await db.from("notifications_sent").select("id", { count: "exact", head: true })
    .match({ recipient_id: row.recipient_id, channel: row.channel, dedupe_key: row.dedupe_key });
  return count > 0;
}

/**
 * Sends `message` to a member on the channels they've opted into.
 * `channels` limits which ones to try (e.g. only email for the daily summary).
 * Returns one result per channel: sent / skipped (with reason) / duplicate / failed.
 */
export async function deliver(db, member, message, { kind, entityId, dedupeKey, channels = ["email", "whatsapp"] }) {
  const results = [];
  const targets = [];

  if (channels.includes("email")) {
    if (!member.notify_email) results.push({ channel: "email", status: "skipped", reason: "email alerts off" });
    else if (!isDeliverableEmail(member.email)) results.push({ channel: "email", status: "skipped", reason: "test address" });
    else targets.push({ channel: "email", send: () => sendEmail({ to: member.email, subject: message.subject, html: message.html, text: message.text, idempotencyKey: `${member.id}:${dedupeKey}` }) });
  }

  if (channels.includes("whatsapp") && message.whatsappParams) {
    const phone = normalisePhone(member.whatsapp);
    if (!member.notify_whatsapp) results.push({ channel: "whatsapp", status: "skipped", reason: "WhatsApp alerts off" });
    else if (!phone) results.push({ channel: "whatsapp", status: "skipped", reason: "no valid WhatsApp number" });
    else targets.push({ channel: "whatsapp", send: () => sendWhatsApp({ to: phone, params: message.whatsappParams, text: message.whatsappText, detailed: message.whatsappDetailed }) });
  }

  for (const target of targets) {
    const row = {
      workspace_id: member.workspace_id, recipient_id: member.id, kind,
      entity_id: entityId, channel: target.channel, dedupe_key: dedupeKey,
    };

    if (isDryRun()) {
      // Dry run: report what would happen without sending or recording anything.
      results.push({ channel: target.channel, status: (await alreadySent(db, row)) ? "duplicate" : "would send" });
      continue;
    }
    if (!(await claim(db, row))) {
      results.push({ channel: target.channel, status: "duplicate" });
      continue;
    }
    let outcome;
    try {
      outcome = await target.send();
    } catch (err) {
      outcome = { ok: false, error: err.message };
    }
    if (outcome.ok) {
      results.push({ channel: target.channel, status: "sent" });
    } else {
      await release(db, row); // let the next attempt retry
      results.push({ channel: target.channel, status: outcome.skipped ? "skipped" : "failed", reason: outcome.reason || outcome.error });
    }
  }
  return results.map((r) => ({ to: member.name, ...r }));
}

export function sendJson(res, status, body) {
  res.setHeader("Cache-Control", "no-store");
  return res.status(status).json(body);
}
