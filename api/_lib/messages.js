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

function layout({ accent, label, greeting, bodyHtml, ctaUrl, ctaLabel, footer }) {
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
    ${footer ?? `Sent by ${brand}. You can change which alerts you get in Settings &rarr; Profile.`}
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

  const meetings = sections.meetings ?? [];
  const counts = [
    meetings.length && `${meetings.length} meeting${meetings.length === 1 ? "" : "s"}`,
    sections.overdue.length && `${sections.overdue.length} overdue`,
    sections.today.length && `${sections.today.length} due today`,
    sections.tomorrow.length && `${sections.tomorrow.length} due tomorrow`,
    sections.blocked.length && `${sections.blocked.length} blocked`,
  ].filter(Boolean);

  const line = (t) => `${t.title} (${projectsById.get(t.project_id)?.title ?? "project"}, ${formatDue(t.due_date)})`;
  const meetingTime = (e) => formatMeetingTime(e.starts_at, e.duration_min).split(", ").slice(1).join(", ");
  const meetingsHtml = meetings.length ? `
<p style="margin:20px 0 6px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#0c66e4">Meetings today · ${meetings.length}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #ececf2;border-radius:10px">
${meetings.map((e, i) => `<tr><td style="padding:10px 14px;${i ? "border-top:1px solid #ececf2;" : ""}">
  <span style="font-size:14px;font-weight:600;color:#1b1b2b">${esc(e.title)}</span>
  <div style="font-size:12px;color:#6b6b80;margin-top:2px">${esc(meetingTime(e))} · ${esc(e.kind || "Meeting")}${e.link ? ` · <a href="${esc(e.link)}" style="color:#0c66e4">Join</a>` : ""}</div>
</td></tr>`).join("")}
</table>` : "";
  const bodyHtml = `<p style="margin:0 0 6px">Here's what needs your attention today.</p>${meetingsHtml}
${groups.map(([title, colour, tasks]) => `
<p style="margin:20px 0 6px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:${colour}">${esc(title)} · ${tasks.length}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #ececf2;border-radius:10px">
${tasks.map((t, i) => `<tr><td style="padding:10px 14px;${i ? "border-top:1px solid #ececf2;" : ""}">
  <a href="${esc(taskUrl(base, t))}" style="font-size:14px;font-weight:600;color:#1b1b2b;text-decoration:none">${esc(t.title)}</a>
  <div style="font-size:12px;color:#6b6b80;margin-top:2px">${esc(projectsById.get(t.project_id)?.title ?? "")} · ${esc(formatDue(t.due_date))}</div>
</td></tr>`).join("")}
</table>`).join("")}`;

  return {
    subject: `Your day: ${counts.join(", ")}`,
    html: layout({ accent: "#4f46e5", label: "Daily summary", greeting: `Good morning ${first},`, bodyHtml, ctaUrl: `${base}/`, ctaLabel: `Open ${brandName()}` }),
    text: `Good morning ${first},\n\n${meetings.length ? `Meetings today:\n${meetings.map((e) => `- ${meetingTime(e)} ${e.title}${e.link ? ` (${e.link})` : ""}`).join("\n")}\n\n` : ""}${groups.map(([title, , tasks]) => `${title}:\n${tasks.map((t) => `- ${line(t)}\n  ${taskUrl(base, t)}`).join("\n")}`).join("\n\n")}\n`,
  };
}

// ── comments ─────────────────────────────────────────────────────────────────

const COMMENT = {
  mention: { label: "You were mentioned", accent: "#7c3aed" },
  reply: { label: "New reply", accent: "#0c66e4" },
  task: { label: "New comment", accent: "#4f46e5" },
};

/** Link to a comment: on its task, or on the project's Discussion tab. */
export const commentUrl = (base, comment) =>
  `${base}/projects/${comment.project_id}?${comment.task_id ? `task=${comment.task_id}` : "tab=discussion"}&comment=${comment.id}`;

/** Email about a comment. reason: "mention" | "reply" | "task" (a comment on a task assigned to you). */
export function commentMessage(reason, { comment, task, project, recipient, actor, base }) {
  const meta = COMMENT[reason];
  const first = recipient.name.split(" ")[0];
  const who = actor?.name ?? "A teammate";
  const where = task ? `"${task.title}"` : `the ${project?.title ?? "project"} discussion`;
  const intro = {
    mention: `${who} mentioned you in a comment on ${where}.`,
    reply: `${who} replied to your comment on ${where}.`,
    task: `${who} commented on ${where}, which is assigned to you.`,
  }[reason];
  const files = comment.attachments ?? [];
  const rows = [
    ...(task ? [["Task", task.title]] : []),
    ["Project", project?.title ?? "Project"],
    ...(files.length ? [["Attached", files.map((f) => f.name).join(", ")]] : []),
  ];
  const url = commentUrl(base, comment);
  const body = String(comment.body ?? "").trim();
  const quote = body
    ? `<blockquote style="margin:16px 0 4px;padding:12px 16px;background:#f9f9fb;border-left:3px solid ${meta.accent};border-radius:0 10px 10px 0;font-size:14px;line-height:22px;color:#33334a;white-space:pre-line">${esc(body.length > 1200 ? `${body.slice(0, 1199)}…` : body)}</blockquote>`
    : "";
  const subject = {
    mention: `${who} mentioned you${task ? `: ${task.title}` : ` in ${project?.title ?? "a project"}`}`,
    reply: `${who} replied${task ? `: ${task.title}` : ` in ${project?.title ?? "a project"}`}`,
    task: `New comment: ${task?.title ?? project?.title ?? "your task"}`,
  }[reason];

  return {
    subject,
    html: layout({
      accent: meta.accent, label: meta.label, greeting: `Hi ${first},`,
      bodyHtml: `<p style="margin:0">${esc(intro)}</p>${quote}${detailsTable(rows)}`,
      ctaUrl: url, ctaLabel: reason === "task" ? "Open task" : "Reply in Madre",
    }),
    text: `Hi ${first},\n\n${intro}\n\n${body ? `"${body}"\n\n` : ""}${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nOpen: ${url}\n`,
  };
}

// ── meetings ─────────────────────────────────────────────────────────────────

/** "Wed 2 Dec, 10:00–10:30" in the agency's time zone. */
export function formatMeetingTime(startsAt, durationMin = 30) {
  const start = new Date(startsAt);
  const end = new Date(start.getTime() + durationMin * 60_000);
  const day = start.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: timeZone() });
  const time = (d) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: timeZone() });
  return `${day}, ${time(start)}–${time(end)}`;
}

const lengthText = (n) => (n < 60 ? `${n} min` : n % 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n / 60} h`);

const MEETING = {
  invited: { label: "Meeting invite", accent: "#0c66e4", action: "Open calendar" },
  updated: { label: "Meeting moved", accent: "#d97706", action: "Open calendar" },
  cancelled: { label: "Meeting cancelled", accent: "#dc2626", action: "Open calendar" },
};

/** Invite, change or cancellation of a meeting, for one attendee. */
export function meetingMessage(change, { event, recipient, actor, attendees = [], base }) {
  const meta = MEETING[change];
  const first = recipient.name.split(" ")[0];
  const who = actor?.name ?? "A teammate";
  const when = formatMeetingTime(event.starts_at, event.duration_min);
  const others = attendees.filter((a) => a.id !== recipient.id).map((a) => a.name);
  const intro = {
    invited: `${who} invited you to a meeting.`,
    updated: `${who} changed the time of a meeting you're invited to.`,
    cancelled: `${who} cancelled a meeting you were invited to.`,
  }[change];
  const rows = [
    ["Meeting", event.title], ["When", when], ["Length", lengthText(event.duration_min ?? 30)], ["Type", event.kind || "Meeting"],
    ...(event.link && change !== "cancelled" ? [["Join link", event.link]] : []),
    ["Organiser", who], ...(others.length ? [["Also invited", others.join(", ")]] : []),
  ];
  const url = `${base}/calendar`;
  const subject = { invited: `Invite: ${event.title} · ${when}`, updated: `Moved: ${event.title} · now ${when}`, cancelled: `Cancelled: ${event.title} · ${when}` }[change];
  const join = event.link && change !== "cancelled"
    ? `<p style="margin:14px 0 0"><a href="${esc(event.link)}" style="color:${meta.accent};font-weight:700">Join the call &rarr;</a></p>` : "";

  return {
    subject,
    html: layout({
      accent: meta.accent, label: meta.label, greeting: `Hi ${first},`,
      bodyHtml: `<p style="margin:0">${esc(intro)}</p>${detailsTable(rows)}${join}`,
      ctaUrl: url, ctaLabel: meta.action,
    }),
    text: `Hi ${first},\n\n${intro}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${meta.action}: ${url}\n`,
    // Current template: Madre update {{1}} / Task {{2}} / Project {{3}} / Due {{4}}.
    whatsappParams: [meta.label, event.title, `${event.kind || "Meeting"} · organised by ${who}`, when],
    whatsappText: `*${meta.label}*: ${event.title}\n${when}\n${url}`,
    whatsappDetailed: {
      params: [first, intro, event.title, event.kind || "Meeting", `Organised by ${who}`,
        when, "—", snippet(others.length ? `Also invited: ${others.join(", ")}` : event.link || "") || "—"],
      link: "calendar",
    },
  };
}

/** Email inviting someone to join a workspace. */
export function inviteMessage({ workspace, inviter, role, link, expiresAt }) {
  const brand = brandName();
  const who = inviter?.name ?? "Your team";
  const expires = new Date(expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: timeZone() });
  const intro = `${who} invited you to join ${workspace.name} on ${brand}, where the team plans projects, tasks and meetings.`;
  const rows = [["Workspace", workspace.name], ["Invited by", who], ["Your role", role === "admin" ? "Admin" : "Member"], ["Link expires", expires]];
  const accent = "#0c66e4";
  return {
    subject: `${who} invited you to ${workspace.name} on ${brand}`,
    html: layout({
      accent, label: "You're invited", greeting: "Hi there,",
      bodyHtml: `<p style="margin:0">${esc(intro)}</p>${detailsTable(rows)}
<p style="margin:14px 0 0;font-size:13px;color:#6b6b80">Create your account (or sign in) with this email address and you'll be added to the team.</p>`,
      ctaUrl: link, ctaLabel: "Accept invite",
      footer: `Sent by ${esc(brand)} on behalf of ${esc(who)}. Not expecting this? You can ignore it; nothing happens unless you accept.`,
    }),
    text: `Hi there,\n\n${intro}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nAccept invite: ${link}\n\nCreate your account (or sign in) with this email address and you'll be added to the team.\n`,
  };
}
