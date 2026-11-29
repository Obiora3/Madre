// Email (Resend) and WhatsApp (Meta Cloud API) delivery.
// Files in api/_lib are shared code, not endpoints (Vercel skips "_" paths).

import { normalisePhone as normalise } from "../../src/lib/phone.js";

const RESEND_ENDPOINT = "https://api.resend.com/emails";

export const isDryRun = () => process.env.ALERTS_DRY_RUN === "true";

/**
 * Reserved example/test domains never receive real email. The demo data uses
 * example.com, and sending there would bounce and hurt the sender's reputation.
 */
export function isDeliverableEmail(email) {
  const domain = String(email || "").split("@")[1]?.toLowerCase();
  if (!domain) return false;
  return !/(^|\.)(example\.(com|net|org)|example|test|invalid|localhost)$/.test(domain);
}

/** Digits-only international number; local "080…" numbers get the default country code. */
export function normalisePhone(raw) {
  return normalise(raw, process.env.ALERTS_DEFAULT_COUNTRY_CODE || "234");
}

export async function sendEmail({ to, subject, html, text, idempotencyKey }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.NOTIFICATION_EMAIL_FROM;
  if (!apiKey || !from) return { ok: false, skipped: true, reason: "Email isn't configured (RESEND_API_KEY / NOTIFICATION_EMAIL_FROM)." };
  if (isDryRun()) return { ok: true, dryRun: true };

  const payload = { from, to: [to], subject, html, text };
  if (process.env.NOTIFICATION_REPLY_TO) payload.reply_to = process.env.NOTIFICATION_REPLY_TO;

  const resp = await fetch(RESEND_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      // Resend drops repeats of the same key for 24h: a second safety net against duplicates.
      "Idempotency-Key": idempotencyKey.slice(0, 256),
    },
    body: JSON.stringify(payload),
  });
  const body = await resp.json().catch(() => ({}));
  return resp.ok ? { ok: true, id: body.id } : { ok: false, error: body?.message || `Resend error ${resp.status}` };
}

const clip = (value, max = 1024) => {
  const text = String(value ?? "-").trim() || "-";
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

// Template variables may not contain line breaks, tabs or runs of 4+ spaces (Meta rejects the send).
const param = (value, max = 300) => clip(String(value ?? "").replace(/\s*\n+\s*/g, " ").replace(/[\t ]{2,}/g, " "), max);

/**
 * The detailed alert template (set WHATSAPP_DETAILED_TEMPLATE to its name once Meta approves it).
 * Utility template, body:
 *   Hi {{1}}, {{2}}
 *
 *   *Task:* {{3}}
 *   *Project:* {{4}}
 *   *Client:* {{5}}
 *   *Due:* {{6}}
 *   *Priority:* {{7}}
 *   *Notes:* {{8}}
 *
 *   Tap Open in Madre to see the full details and reply.
 * Footer: "Madre · project alerts". One URL button "Open in Madre", dynamic:
 *   <NOTIFICATION_APP_URL>/{{1}}   e.g. https://madre.com.ng/{{1}}
 * The button variable is the path after the domain, e.g. "projects/<id>?task=<id>".
 */
function detailedPayload(to, { params, link }) {
  return {
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: process.env.WHATSAPP_DETAILED_TEMPLATE,
      language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en" },
      components: [
        { type: "body", parameters: params.map((p) => ({ type: "text", text: param(p) })) },
        ...(link ? [{ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: clip(link, 2000) }] }] : []),
      ],
    },
  };
}

/**
 * Sends one task alert using the approved template. params = [label, task title, project, due],
 * matching a Utility template whose body is (Meta rejects bodies that start or end with a {{n}}):
 *   Madre update: {{1}}
 *   Task: {{2}}
 *   Project: {{3}}
 *   Due: {{4}}
 *   Open Madre to see the details. Business-initiated WhatsApp
 * messages must use an approved template; plain text only reaches numbers with
 * an open 24h conversation, so it is opt-in via WHATSAPP_ALLOW_TEXT.
 */
export async function sendWhatsApp({ to, params, text, detailed }) {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const template = process.env.WHATSAPP_TEMPLATE_NAME;
  if (!token || !phoneNumberId) return { ok: false, skipped: true, reason: "WhatsApp isn't configured." };
  if (!template && process.env.WHATSAPP_ALLOW_TEXT !== "true") {
    return { ok: false, skipped: true, reason: "Set WHATSAPP_TEMPLATE_NAME (or WHATSAPP_ALLOW_TEXT=true for testing)." };
  }
  if (isDryRun()) return { ok: true, dryRun: true };

  const payload = process.env.WHATSAPP_DETAILED_TEMPLATE && detailed
    ? detailedPayload(to, detailed)
    : template
    ? {
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: template,
          language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en" },
          components: [{ type: "body", parameters: params.map((p) => ({ type: "text", text: clip(p) })) }],
        },
      }
    : { messaging_product: "whatsapp", to, type: "text", text: { preview_url: false, body: clip(text, 1600) } };

  const version = process.env.WHATSAPP_GRAPH_VERSION || "v25.0";
  const resp = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await resp.json().catch(() => ({}));
  return resp.ok
    ? { ok: true, id: body?.messages?.[0]?.id ?? null }
    : { ok: false, error: body?.error?.message || `WhatsApp error ${resp.status}` };
}
