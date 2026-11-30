// V1 → V2/V3 import, step 1: DRY RUN. Reads both databases and reports what would move,
// how each value would be translated, and what doesn't fit. It writes nothing anywhere.
//
//   node scripts/v1-import/dry-run.mjs
//
// Needs in .env.local (never printed):
//   V1_SUPABASE_URL         (defaults to the V1 project, rtbelkbhebmjghaxdtbw)
//   V1_SUPABASE_SECRET_KEY  V1's service-role / secret key (Supabase → Settings → API Keys)
//   VITE_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY for the V2/V3 database (already there)
// Report: scripts/v1-import/dry-run-report.json (contains names and emails: keep it private).
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

// Later lines win, as with Vite (the file lists the Supabase URL twice: V1 first, then V2).
for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const V1_URL = process.env.V1_SUPABASE_URL || "https://rtbelkbhebmjghaxdtbw.supabase.co";
const V1_KEY = process.env.V1_SUPABASE_SECRET_KEY;
if (!V1_KEY) {
  console.error("Add V1_SUPABASE_SECRET_KEY=<V1 secret key> to .env.local first (Supabase → V1 project → Settings → API Keys).");
  process.exit(1);
}
if (new URL(V1_URL).host === new URL(process.env.VITE_SUPABASE_URL).host) throw new Error("V1 and V2 point at the same database; stopping.");

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const v1 = createClient(V1_URL, V1_KEY, opts);
const v2 = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);

/** Every row of a table (1000 per page). Missing tables come back as null. */
async function all(db, table, columns = "*") {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select(columns).range(from, from + 999);
    if (error) return /does not exist|schema cache|Could not find/i.test(error.message) ? null : Promise.reject(new Error(`${table}: ${error.message}`));
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

// ── value translation, V1 → V2/V3 ────────────────────────────────────────────
const key = (v) => String(v ?? "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
const TASK_STATUS = { "to do": "todo", todo: "todo", "not started": "todo", backlog: "todo", "in progress": "in_progress", doing: "in_progress",
  review: "review", "in review": "review", "awaiting approval": "review", blocked: "blocked", "on hold": "blocked", done: "done", completed: "done", complete: "done" };
const PROJECT_STATUS = { active: "active", "in progress": "active", planning: "planning", planned: "planning", "not started": "planning",
  "on hold": "on_hold", paused: "on_hold", completed: "done", complete: "done", done: "done", cancelled: "done", archived: "done" };
const PRIORITY = { low: "low", medium: "medium", normal: "medium", high: "high", urgent: "urgent", critical: "urgent" };
const ROLE = { owner: "admin", admin: "admin", manager: "admin", lead: "member", user: "member", member: "member", viewer: "member" };

const tally = (rows, field, map) => {
  const out = {};
  for (const r of rows ?? []) {
    const raw = r[field] ?? "(empty)";
    const to = map ? map[key(raw)] ?? "⚠ no match" : undefined;
    const k = map ? `${raw} → ${to}` : String(raw);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
};
const shapeOf = (rows, field) => {
  const shapes = {};
  for (const r of rows ?? []) {
    const v = r[field];
    const s = v == null ? "null" : Array.isArray(v) ? `array of ${v.length ? (typeof v[0] === "object" ? `{${Object.keys(v[0]).join(",")}}` : typeof v[0]) : "nothing"}` : typeof v === "object" ? `{${Object.keys(v).join(",")}}` : typeof v;
    shapes[s] = (shapes[s] ?? 0) + 1;
  }
  return shapes;
};
/** Emails found inside an assigned_to value, whatever its shape. */
const emailsIn = (v) => JSON.stringify(v ?? "").match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) ?? [];

// ── read ─────────────────────────────────────────────────────────────────────
const T = ["agencies", "profiles", "clients", "projects", "tasks", "comments", "activities", "events", "files", "kpis", "pitches", "departments", "notifications", "white_label_settings"];
const V1 = Object.fromEntries(await Promise.all(T.map(async (t) => [t, await all(v1, t)])));
const { data: authList, error: authErr } = await v1.auth.admin.listUsers({ perPage: 1000 });
if (authErr) throw new Error(`V1 users: ${authErr.message}`);
const v1Users = authList.users;

const [wsV2, membersV2, clientsV2, projectsV2] = await Promise.all([
  all(v2, "workspaces", "id, name"), all(v2, "members", "id, email, name, workspace_id"),
  all(v2, "clients", "id, name, workspace_id"), all(v2, "projects", "id, title, workspace_id"),
]);
const v2Emails = new Map(membersV2.map((m) => [m.email.toLowerCase(), m]));

// ── analyse ──────────────────────────────────────────────────────────────────
const projectIds = new Set((V1.projects ?? []).map((p) => p.id));
const clientIds = new Set((V1.clients ?? []).map((c) => c.id));
const taskIds = new Set((V1.tasks ?? []).map((t) => t.id));
const profilesByEmail = new Map((V1.profiles ?? []).map((p) => [String(p.email).toLowerCase(), p]));

const people = (V1.profiles ?? []).map((p) => {
  const email = String(p.email).toLowerCase();
  const hit = v2Emails.get(email);
  return { name: p.name, email, v1Role: p.role, v3Role: ROLE[key(p.role)] ?? "member", agency: p.agency_id ?? null,
    inV2Already: Boolean(hit), v2Workspace: hit ? wsV2.find((w) => w.id === hit.workspace_id)?.name ?? hit.workspace_id : null };
});
const assigneeEmails = new Set([...(V1.tasks ?? []), ...(V1.projects ?? [])].flatMap((r) => emailsIn(r.assigned_to)).map((e) => e.toLowerCase()));
const unknownAssignees = [...assigneeEmails].filter((e) => !profilesByEmail.has(e) && !v2Emails.has(e));

const sameName = (a, b) => key(a) === key(b);
const report = {
  generatedAt: new Date().toISOString(),
  readOnly: true,
  source: new URL(V1_URL).host,
  target: new URL(process.env.VITE_SUPABASE_URL).host,
  counts: Object.fromEntries(T.map((t) => [t, V1[t] === null ? "table missing" : V1[t].length])),
  v1LoginAccounts: v1Users.length,
  agencies: (V1.agencies ?? []).map((a) => ({ name: a.name, code: a.code,
    clients: (V1.clients ?? []).filter((c) => c.agency_id === a.id).length,
    projects: (V1.projects ?? []).filter((p) => p.agency_id === a.id).length,
    tasks: (V1.tasks ?? []).filter((t) => t.agency_id === a.id).length,
    people: (V1.profiles ?? []).filter((p) => p.agency_id === a.id).length })),
  rowsWithNoAgency: Object.fromEntries(["clients", "projects", "tasks", "profiles"].map((t) => [t, (V1[t] ?? []).filter((r) => !r.agency_id).length])),
  translations: {
    taskStatus: tally(V1.tasks, "status", TASK_STATUS),
    taskPriority: tally(V1.tasks, "priority", PRIORITY),
    projectStatus: tally(V1.projects, "status", PROJECT_STATUS),
    projectPriority: tally(V1.projects, "priority", PRIORITY),
    projectStage_keptAsNote: tally(V1.projects, "stage"),
    clientStatus_keptAsNote: tally(V1.clients, "status"),
    peopleRoles: tally(V1.profiles, "role", ROLE),
  },
  shapes: {
    taskAssignedTo: shapeOf(V1.tasks, "assigned_to"),
    projectAssignedTo: shapeOf(V1.projects, "assigned_to"),
    clientPrimaryContact: shapeOf(V1.clients, "primary_contact"),
    commentEntityTypes: tally(V1.comments, "entity_type"),
  },
  people,
  problems: {
    tasksWithoutProject: (V1.tasks ?? []).filter((t) => !t.project_id || !projectIds.has(t.project_id)).map((t) => t.title),
    projectsWithMissingClient: (V1.projects ?? []).filter((p) => p.client_id && !clientIds.has(p.client_id)).map((p) => p.title),
    commentsOnMissingItems: (V1.comments ?? []).filter((c) => (c.entity_type === "task" && !taskIds.has(c.entity_id)) || (c.entity_type === "project" && !projectIds.has(c.entity_id))).length,
    assigneesWithNoAccount: unknownAssignees,
    peopleWithoutProfile: v1Users.filter((u) => !profilesByEmail.has(String(u.email).toLowerCase())).map((u) => u.email),
  },
  possibleDuplicatesInV2: {
    clients: (V1.clients ?? []).filter((c) => clientsV2.some((x) => sameName(x.name, c.name))).map((c) => c.name),
    projects: (V1.projects ?? []).filter((p) => projectsV2.some((x) => sameName(x.title, p.title))).map((p) => p.title),
  },
  files: V1.files ? { count: V1.files.length, totalMB: +(V1.files.reduce((s, f) => s + (Number(f.size_bytes ?? f.size ?? 0) || 0), 0) / 1048576).toFixed(1) } : "no files table",
  noHomeInV3Yet: Object.fromEntries(["kpis", "pitches", "departments", "white_label_settings", "notifications"].map((t) => [t, V1[t] === null ? "table missing" : V1[t].length])),
  v2Today: { workspaces: wsV2.map((w) => w.name), members: membersV2.length, clients: clientsV2.length, projects: projectsV2.length },
};

fs.writeFileSync("scripts/v1-import/dry-run-report.json", JSON.stringify(report, null, 2));

// ── summary (counts and value names only) ────────────────────────────────────
const line = (o) => Object.entries(o).map(([k, v]) => `${k}: ${v}`).join(" · ");
console.log(`DRY RUN — nothing written. ${report.source} → ${report.target}\n`);
console.log("V1 rows:", line(report.counts));
console.log("V1 login accounts:", report.v1LoginAccounts);
console.log("Agencies:", report.agencies.map((a) => `${a.name} (${a.projects} projects, ${a.tasks} tasks, ${a.people} people)`).join("; ") || "none");
console.log("\nTask status:", line(report.translations.taskStatus));
console.log("Task priority:", line(report.translations.taskPriority));
console.log("Project status:", line(report.translations.projectStatus));
console.log("Project stages (kept as a note):", line(report.translations.projectStage_keptAsNote));
console.log("Roles:", line(report.translations.peopleRoles));
console.log("\nassigned_to shapes — tasks:", line(report.shapes.taskAssignedTo), "| projects:", line(report.shapes.projectAssignedTo));
console.log("Comments on:", line(report.shapes.commentEntityTypes));
console.log(`\nPeople: ${people.length} (${people.filter((p) => p.inV2Already).length} already have a V2/V3 account)`);
console.log("Problems:", line({
  "tasks without a project": report.problems.tasksWithoutProject.length,
  "projects whose client is missing": report.problems.projectsWithMissingClient.length,
  "comments on deleted items": report.problems.commentsOnMissingItems,
  "assignees with no account": report.problems.assigneesWithNoAccount.length,
  "logins without a profile": report.problems.peopleWithoutProfile.length,
}));
console.log("Same names already in V2/V3:", line({ clients: report.possibleDuplicatesInV2.clients.length, projects: report.possibleDuplicatesInV2.projects.length }));
console.log("Files:", typeof report.files === "string" ? report.files : `${report.files.count} (${report.files.totalMB} MB)`);
console.log("No home in V3 yet:", line(report.noHomeInV3Yet));
console.log("\nFull details: scripts/v1-import/dry-run-report.json (private: has names and emails)");
