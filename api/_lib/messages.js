// Message content for alerts: subject, HTML + plain-text email, WhatsApp template params.

const esc = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export const brandName = () => process.env.NOTIFICATION_BRAND_NAME || "Madre";

/** Base URL of the v2 app, used for links in messages. */
export function appUrl(req) {
  const configured = process.env.ALERTS_APP_URL || process.env.NOTIFICATION_APP_URL;
  if (configured) return (/^https?:\/\//.test(configured) ? configured : `https://${configured}`).replace(/\/+$/, "");
  const host = req?.headers?.["x-forwarded-host"] || req?.headers?.host;
  return host ? `${host.startsWith("localhost") ? "http" : "https"}://${host}` : "";
}

export const taskUrl = (base, task) => `${base}/projects/${task.project_id}?task=${task.id}`;
/** The part of a task link after the domain: the WhatsApp button's variable. */
export const taskPath = (task) => `projects/${task.project_id}?task=${task.id}`;
const snippet = (text, max = 160) => { const t = String(text ?? "").trim(); return !t ? "" : t.length > max ? `${t.slice(0, max - 1)}…` : t; };

const timeZone = () => process.env.ALERTS_TIMEZONE || "Africa/Lagos";

/** Today's date ("YYYY-MM-DD") in the agency's time zone, plus an offset in days. */
export function localDate(offsetDays = 0) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timeZone(), year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(Date.now() + offsetDays * 86_400_000));
  return parts; // en-CA formats as YYYY-MM-DD
}

export function formatDue(iso) {
  if (!iso) return "No due date";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

const PRIORITY = { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };

const KINDS = {
  task_assigned: { label: "New task assigned", accent: "#4f46e5", action: "Open task" },
  task_blocked: { label: "Task blocked", accent: "#dc2626", action: "Review task" },
  task_due_today: { label: "Due today", accent: "#d97706", action: "Open task" },
  task_overdue: { label: "Overdue", accent: "#dc2626", action: "Update task" },
};

function layout({ accent, label, greeting, bodyHtml, ctaUrl, ctaLabel }) {
  const brand = esc(brandName());
  const logo = process.env.NOTIFICATION_LOGO_URL;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f4f7;font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#1b1b2b">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f4f7;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #e4e4ec;border-radius:14px;overflow:hidden">
  <tr><td style="padding:22px 26px 16px;border-bottom:3px solid ${accent}">
    ${logo ? `<img src="${esc(logo)}" alt="${brand}" height="32" style="display:block;height:32px;width:auto;border:0;margin-bottom:12px">` : `<div style="font-size:15px;font-weight:800;color:#1e2a78;margin-bottom:12px">${brand}</div>`}
    <span style="display:inline-block;background:${accent}1a;color:${accent};font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;padding:4px 10px;border-radius:20px">${esc(label)}</span>
  </td></tr>
  <tr><td style="padding:24px 26px 8px;font-size:15px;line-height:24px;color:#33334a">
    <p style="margin:0 0 14px">${esc(greeting)}</p>
    ${bodyHtml}
  </td></tr>
  ${ctaUrl ? `<tr><td style="padding:12px 26px 28px"><a href="${esc(ctaUrl)}" style="display:inline-block;background:${accent};color:#ffffff;text-decoration:none;border-radius:8px;padding:12px 22px;font-size:14px;font-weight:700">${esc(ctaLabel)} &rarr;</a></td></tr>` : ""}
  <tr><td style="padding:16px 26px;background:#f9f9fb;border-top:1px solid #ececf2;font-size:12px;line-height:18px;color:#8a8aa0">
    Sent by ${brand}. You can change which alerts you get in Settings &rarr; Profile.
  </td></tr>
</table></td></tr></table></body></html>`;
}

function detailsTable(rows) {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:16px 0 8px;background:#f9f9fb;border:1px solid #ececf2;border-radius:10px">
${rows.map(([k, v], i) => `<tr><td style="padding:9px 14px;font-size:13px;color:#6b6b80;width:34%;${i ? "border-top:1px solid #ececf2;" : ""}">${esc(k)}</td><td style="padding:9px 14px;font-size:13px;font-weight:600;color:#1b1b2b;${i ? "border-top:1px solid #ececf2;" : ""}">${esc(v)}</td></tr>`).join("")}
</table>`;
}

/** One-task alert (assignment, blocked, due today, overdue). */
export function taskMessage(kind, { task, project, client, recipient, actor, base }) {
  const meta = KINDS[kind];
  const first = recipient.name.split(" ")[0];
  const projectName = project?.title ?? "a project";
  const due = formatDue(task.due_date);
  const intro = {
    task_assigned: `${actor?.name ?? "A teammate"} assigned you a task on ${projectName}.`,
    task_blocked: `${actor?.name ?? "A teammate"} marked a task on ${projectName} as blocked. You own this project, so it may need your help.`,
    task_due_today: `This task on ${projectName} is due today.`,
    task_overdue: `This task on ${projectName} is past its due date and still open.`,
  }[kind];

  const url = taskUrl(base, task);
  const rows = [["Task", task.title], ["Project", projectName], ...(client ? [["Client", client.name]] : []), ["Due", due], ["Priority", PRIORITY[task.priority] ?? task.priority]];
  const subject = {
    task_assigned: `New task: ${task.title}`,
    task_blocked: `Blocked: ${task.title}`,
    task_due_today: `Due today: ${task.title}`,
    task_overdue: `Overdue: ${task.title}`,
  }[kind];

  return {
    subject,
    html: layout({
      accent: meta.accent, label: meta.label, greeting: `Hi ${first},`,
      bodyHtml: `<p style="margin:0">${esc(intro)}</p>${detailsTable(rows)}${task.description ? `<p style="margin:12px 0 0;font-size:14px;color:#55556a;white-space:pre-line">${esc(task.description)}</p>` : ""}`,
      ctaUrl: url, ctaLabel: meta.action,
    }),
    text: `Hi ${first},\n\n${intro}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${meta.action}: ${url}\n`,
    whatsappParams: [meta.label, task.title, projectName, due],
    whatsappDetailed: {
      params: [
        first,
        {
          task_assigned: `${actor?.name ?? "A teammate"} assigned you a new task.`,
          task_blocked: `${actor?.name ?? "A teammate"} marked a task as blocked${task.blocked_reason ? ` (${snippet(task.blocked_reason, 80)})` : ""}. You own this project, so it may need your help.`,
          task_due_today: "this task is due today.",
          task_overdue: "this task is past its due date and still open.",
        }[kind],
        task.title,
        projectName,
        client?.name ?? "No client",
        due,
        PRIORITY[task.priority] ?? task.priority ?? "Medium",
        snippet(task.description) || "No notes",
      ],
      link: taskPath(task),
    },
    whatsappText: `*${meta.label}*: ${task.title}\nProject: ${projectName}\nDue: ${due}\n${url}`,
  };
}

/** The morning summary email: overdue, due today, due tomorrow, blocked in projects you own. */
export function digestMessage({ recipient, sections, base, projectsById }) {
  const first = recipient.name.split(" ")[0];
  const groups = [
    ["Overdue", "#dc2626", sections.overdue],
    ["Due today", "#d97706", sections.today],
    ["Due tomorrow", "#4f46e5", sections.tomorrow],
    ["Blocked in your projects", "#dc2626", sections.blocked],
  ].filter(([, , tasks]) => tasks.length);

  const counts = [
    sections.overdue.length && `${sections.overdue.length} overdue`,
    sections.today.length && `${sections.today.length} due today`,
    sections.tomorrow.length && `${sections.tomorrow.length} due tomorrow`,
    sections.blocked.length && `${sections.blocked.length} blocked`,
  ].filter(Boolean);

  const line = (t) => `${t.title} (${projectsById.get(t.project_id)?.title ?? "project"}, ${formatDue(t.due_date)})`;
  const bodyHtml = `<p style="margin:0 0 6px">Here's what needs your attention today.</p>
${groups.map(([title, colour, tasks]) => `
<p style="margin:20px 0 6px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:${colour}">${esc(title)} · ${tasks.length}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #ececf2;border-radius:10px">
${tasks.map((t, i) => `<tr><td style="padding:10px 14px;${i ? "border-top:1px solid #ececf2;" : ""}">
  <a href="${esc(taskUrl(base, t))}" style="font-size:14px;font-weight:600;color:#1b1b2b;text-decoration:none">${esc(t.title)}</a>
  <div style="font-size:12px;color:#6b6b80;margin-top:2px">${esc(projectsById.get(t.project_id)?.title ?? "")} · ${esc(formatDue(t.due_date))}</div>
</td></tr>`).join("")}
</table>`).join("")}`;

  return {
    subject: `Your tasks today: ${counts.join(", ")}`,
    html: layout({ accent: "#4f46e5", label: "Daily summary", greeting: `Good morning ${first},`, bodyHtml, ctaUrl: `${base}/`, ctaLabel: `Open ${brandName()}` }),
    text: `Good morning ${first},\n\n${groups.map(([title, , tasks]) => `${title}:\n${tasks.map((t) => `- ${line(t)}\n  ${taskUrl(base, t)}`).join("\n")}`).join("\n\n")}\n`,
  };
}

/** Someone @mentioned you in a comment on a task or in a project's discussion. */
export function mentionMessage({ comment, task, project, recipient, actor, base }) {
  const accent = "#0c66e4";
  const label = "Mentioned you";
  const first = recipient.name.split(" ")[0];
  const who = actor?.name ?? "A teammate";
  const projectName = project?.title ?? "a project";
  const where = task ? `the task “${task.title}”` : `the ${projectName} discussion`;
  const url = task ? taskUrl(base, task) : `${base}/projects/${project?.id}?tab=discussion`;
  const quote = comment.body.length > 400 ? `${comment.body.slice(0, 400)}…` : comment.body;
  const intro = `${who} mentioned you in ${where}.`;
  return {
    subject: `${who} mentioned you${task ? `: ${task.title}` : ` on ${projectName}`}`,
    html: layout({
      accent, label, greeting: `Hi ${first},`,
      bodyHtml: `<p style="margin:0">${esc(intro)}</p><blockquote style="margin:14px 0 0;padding:10px 14px;border-left:3px solid ${accent};background:#f4f7fd;border-radius:6px;font-size:14px;color:#33334a;white-space:pre-line">${esc(quote)}</blockquote>`,
      ctaUrl: url, ctaLabel: "Reply",
    }),
    text: `Hi ${first},\n\n${intro}\n\n“${quote}”\n\nReply: ${url}\n`,
    whatsappParams: [label, task ? task.title : "Project discussion", projectName, task ? formatDue(task.due_date) : "—"],
    whatsappDetailed: {
      params: [
        first,
        `${who} mentioned you in a comment.`,
        task ? task.title : "Project discussion",
        projectName,
        "—",
        task ? formatDue(task.due_date) : "—",
        task ? PRIORITY[task.priority] ?? task.priority : "—",
        `“${snippet(comment.body)}”`,
      ],
      link: task ? taskPath(task) : `projects/${project?.id}?tab=discussion`,
    },
    whatsappText: `*${who} mentioned you*: ${quote.slice(0, 200)}\n${url}`,
  };
}
