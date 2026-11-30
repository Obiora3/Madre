// V1 → V2/V3 import, step 2. Copies the QVT MEDIA agency from the V1 database ("Madre") into a new
// workspace in the shared V2/V3 database ("Madre V2").
//
//   node scripts/v1-import/import.mjs           preview: builds and checks every row, writes nothing
//   node scripts/v1-import/import.mjs --apply   does the import (safe to re-run: same ids, upserts)
//   node scripts/v1-import/undo.mjs --confirm   removes everything the import created
//
// Decisions (agreed 30 Nov 2026):
//  - a new "QVT MEDIA" workspace, apart from the demo workspace;
//  - people keep their V1 passwords (their bcrypt hashes are copied; no emails are sent);
//  - tasks with no project go into a "From V1" project;
//  - projects at stage Delivered or Approved arrive as Done; every project keeps its V1 stage in its notes.
// V1 is only read. Needs V1_SUPABASE_SECRET_KEY in .env.local and the Supabase CLI linked to V1
// (used once, read-only, to read the password hashes, which the admin API doesn't return).
import fs from "node:fs";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";

const APPLY = process.argv.includes("--apply");
const V1_REF = "rtbelkbhebmjghaxdtbw";
const DIR = "scripts/v1-import";
const MANIFEST = `${DIR}/import-manifest.json`;

for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const V1_URL = process.env.V1_SUPABASE_URL || `https://${V1_REF}.supabase.co`;
if (!process.env.V1_SUPABASE_SECRET_KEY) throw new Error("V1_SUPABASE_SECRET_KEY is missing from .env.local.");
if (new URL(V1_URL).host === new URL(process.env.VITE_SUPABASE_URL).host) throw new Error("V1 and V2 point at the same database; stopping.");
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const v1 = createClient(V1_URL, process.env.V1_SUPABASE_SECRET_KEY, opts);
const v2 = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);

const must = async (q, what) => { const { data, error } = await q; if (error) throw new Error(`${what}: ${error.message}`); return data; };
async function all(db, table) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const data = await must(db.from(table).select("*").range(from, from + 999), table);
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

/** Stable UUID for a V1 row, so re-running updates instead of duplicating. */
function uid(kind, id) {
  const h = crypto.createHash("sha1").update(`madre-v1:${kind}:${id}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

const key = (v) => String(v ?? "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
const TASK_STATUS = { "to do": "todo", todo: "todo", "not started": "todo", "in progress": "in_progress", review: "review", "in review": "review", blocked: "blocked", done: "done", completed: "done" };
const PROJECT_STATUS = { active: "active", planning: "planning", "on hold": "on_hold", completed: "done", done: "done" };
const DONE_STAGES = new Set(["delivered", "approved"]);
const PRIORITY = { low: "low", medium: "medium", high: "high", urgent: "urgent", critical: "urgent" };
const ROLE = { owner: "admin", admin: "admin", manager: "admin", member: "member", user: "member" };
const emailIn = (v) => (JSON.stringify(v ?? "").match(/[\w.+-]+@[\w-]+\.[\w.-]+/) ?? [])[0]?.toLowerCase() ?? null;
const notes = (...parts) => parts.filter((p) => p != null && String(p).trim() !== "").join("\n") || null;

// ── 1. read V1 ───────────────────────────────────────────────────────────────
const [agencies, profiles, clients, projects, tasks, comments, events, files] = await Promise.all(
  ["agencies", "profiles", "clients", "projects", "tasks", "comments", "events", "files"].map((t) => all(v1, t)),
);
if (agencies.length !== 1) throw new Error(`Expected one V1 agency, found ${agencies.length}.`);
const agency = agencies[0];
const v1Users = (await must(v1.auth.admin.listUsers({ perPage: 1000 }), "V1 users")).users;

// Password hashes, read-only, through the CLI's link to V1 (checked first).
const linked = fs.readFileSync("supabase/.temp/project-ref", "utf8").trim();
if (linked !== V1_REF) throw new Error(`The Supabase CLI is linked to ${linked}, not V1 (${V1_REF}); stopping.`);
const sqlFile = `${DIR}/.hashes.sql`;
fs.writeFileSync(sqlFile, "select id::text, lower(email) as email, encrypted_password from auth.users;");
const out = spawnSync("npx", ["--no-install", "supabase", "db", "query", "--linked", "-f", sqlFile, "-o", "json"], { shell: true, encoding: "utf8" });
fs.unlinkSync(sqlFile);
const jsonStart = out.stdout.indexOf("[") >= 0 && (out.stdout.indexOf("{") < 0 || out.stdout.indexOf("[") < out.stdout.indexOf("{")) ? out.stdout.indexOf("[") : out.stdout.indexOf("{");
let hashRows = JSON.parse(out.stdout.slice(jsonStart));
hashRows = Array.isArray(hashRows) ? hashRows : hashRows.rows ?? hashRows.result ?? [];
const hashByEmail = new Map(hashRows.map((r) => [r.email, r.encrypted_password]));

// ── 2. people ────────────────────────────────────────────────────────────────
const v2Users = (await must(v2.auth.admin.listUsers({ perPage: 1000 }), "V2 users")).users;
const v2UserByEmail = new Map(v2Users.map((u) => [String(u.email).toLowerCase(), u]));
const profileById = new Map(profiles.map((p) => [p.id, p]));
const people = v1Users.map((u) => {
  const email = String(u.email).toLowerCase();
  const p = profileById.get(u.id) ?? profiles.find((x) => String(x.email).toLowerCase() === email) ?? {};
  return {
    v1Id: u.id, email, name: p.name || u.user_metadata?.name || email.split("@")[0],
    role: ROLE[key(p.role)] ?? "member", job_title: p.job_title || p.department || null, avatar_url: p.avatar_url || null,
    hash: hashByEmail.get(email) ?? null, existing: v2UserByEmail.get(email) ?? null,
  };
});
const missingHash = people.filter((p) => !p.existing && !/^\$2[aby]?\$/.test(p.hash ?? ""));
if (missingHash.length) throw new Error(`No usable password hash for: ${missingHash.map((p) => p.email).join(", ")}`);
const owner = people.find((p) => p.v1Id === agency.owner_id) ?? people.find((p) => p.role === "admin");
if (owner && owner.role !== "admin") owner.role = "admin";

// ── 3. build V2 rows (member ids are filled in once the logins exist) ────────
const W = uid("agency", agency.id);
const byEmail = (email) => (email ? people.find((p) => p.email === email) : null);
const byV1Id = (id) => people.find((p) => p.v1Id === id) ?? null;
const byName = (name) => people.find((p) => key(p.name) === key(name)) ?? null;

const clientRows = clients.map((c) => {
  const pc = c.primary_contact ?? {};
  return {
    id: uid("client", c.id), workspace_id: W, name: c.name,
    contact_name: pc.name || null, contact_email: pc.email || null, contact_phone: pc.phone || null,
    notes: notes(c.notes, c.brand && `Brand: ${c.brand}`, c.industry && `Industry: ${c.industry}`, c.status && `V1 status: ${c.status}`, c.health_score != null && `V1 health score: ${c.health_score}`),
    created_at: c.created_at,
  };
});
const clientIds = new Set(clients.map((c) => c.id));

const projectIds = new Set(projects.map((p) => p.id));
const looseTasks = tasks.filter((t) => !t.project_id || !projectIds.has(t.project_id));
const FROM_V1 = uid("project", "__from_v1__");
const projectRows = projects.map((p) => {
  const lead = byEmail(emailIn(p.assigned_to)) ?? (p.assigned_to?.name ? byName(p.assigned_to.name) : null) ?? byV1Id(p.owner_id);
  const status = DONE_STAGES.has(key(p.stage)) ? "done" : PROJECT_STATUS[key(p.status)] ?? "active";
  return {
    id: uid("project", p.id), workspace_id: W, client_id: p.client_id && clientIds.has(p.client_id) ? uid("client", p.client_id) : null,
    _owner: lead, _creator: byV1Id(p.owner_id), title: p.title,
    description: notes(p.description, "", `From V1 — stage: ${p.stage}${p.progress != null ? `, progress: ${p.progress}%` : ""}${p.kpi_summary ? `, KPIs: ${p.kpi_summary}` : ""}`),
    status, priority: PRIORITY[key(p.priority)] ?? "medium", start_date: p.start_date, due_date: p.due_date, created_at: p.created_at,
  };
});
if (looseTasks.length) {
  projectRows.push({
    id: FROM_V1, workspace_id: W, client_id: null, _owner: owner, _creator: owner, title: "From V1",
    description: "Tasks that had no project in V1. Move them to the right project, then delete this one.",
    status: "active", priority: "medium", start_date: null, due_date: null, created_at: new Date().toISOString(),
  });
}

const taskProject = (t) => (t.project_id && projectIds.has(t.project_id) ? uid("project", t.project_id) : FROM_V1);
const sortedTasks = [...tasks].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
const positions = new Map();
const taskRows = sortedTasks.map((t) => {
  const pid = taskProject(t);
  const status = TASK_STATUS[key(t.status)] ?? "todo";
  const pos = (positions.get(`${pid}:${status}`) ?? 0) + 1;
  positions.set(`${pid}:${status}`, pos);
  const hours = [Number(t.estimated_hours) > 0 && `estimated ${t.estimated_hours}h`, Number(t.actual_hours) > 0 && `actual ${t.actual_hours}h`].filter(Boolean).join(", ");
  const assignee = byEmail(emailIn(t.assigned_to)) ?? (t.assigned_to?.name ? byName(t.assigned_to.name) : null);
  // V1 sometimes assigned a task to a department ("Media Planning") rather than a person: keep it as a note.
  const team = !assignee && t.assigned_to?.name ? `V1 team: ${t.assigned_to.name}` : null;
  return {
    id: uid("task", t.id), workspace_id: W, project_id: pid, _assignee: assignee, _creator: byV1Id(t.owner_id),
    title: t.title, description: notes(t.description, team, hours && `Hours: ${hours}`, t.depends_on && `Depended on a V1 task (${t.dependency_type ?? "after"})`),
    status, priority: PRIORITY[key(t.priority)] ?? "medium", due_date: t.due_date, position: pos, created_at: t.created_at,
  };
});
const v1TaskById = new Map(tasks.map((t) => [t.id, t]));

const commentRows = comments.flatMap((c) => {
  const isTask = c.entity_type === "task";
  const task = isTask ? v1TaskById.get(c.entity_id) : null;
  if (isTask && !task) return [];
  if (!isTask && !projectIds.has(c.entity_id)) return [];
  return [{
    id: uid("comment", c.id), workspace_id: W, project_id: isTask ? taskProject(task) : uid("project", c.entity_id),
    task_id: isTask ? uid("task", c.entity_id) : null, _author: byEmail(c.user_email?.toLowerCase()) ?? byV1Id(c.user_id) ?? byName(c.user_name),
    body: c.body, created_at: c.created_at,
  }];
});

// History worth keeping (skips V1's automatic escalation and deadline-warning noise).
const v1ProjectById = new Map(projects.map((p) => [p.id, p]));
const activityRows = events.flatMap((e) => {
  const actor = byName(e.user_name);
  if (e.entity_type === "project" && e.event_type === "created" && v1ProjectById.has(e.entity_id)) {
    return [{ id: uid("event", e.id), workspace_id: W, project_id: uid("project", e.entity_id), task_id: null, _actor: actor, kind: "project_created", summary: "created the project", meta: { from: "v1" }, created_at: e.created_at }];
  }
  if (e.entity_type === "task" && v1TaskById.has(e.entity_id)) {
    const t = v1TaskById.get(e.entity_id);
    const base = { id: uid("event", e.id), workspace_id: W, project_id: taskProject(t), task_id: uid("task", t.id), _actor: actor, created_at: e.created_at };
    if (e.event_type === "task_added") return [{ ...base, kind: "task_created", summary: `created task "${t.title}"`, meta: { from: "v1" } }];
    if (e.event_type === "task_completed") return [{ ...base, kind: "task_status", summary: `moved "${t.title}" to done`, meta: { from: "v1", to: "done" } }];
    if (e.event_type === "task_blocked" || e.event_type === "blocked") return [{ ...base, kind: "task_status", summary: `moved "${t.title}" to blocked`, meta: { from: "v1", to: "blocked" } }];
  }
  return [];
});

const fileJobs = files.map((f) => {
  const pid = f.project_id && projectIds.has(f.project_id) ? uid("project", f.project_id) : looseTasks.length ? FROM_V1 : null;
  return { name: f.name, from: f.storage_path, to: pid ? `${W}/${pid}/${f.name}` : null, type: f.mime_type };
});

// ── preview ──────────────────────────────────────────────────────────────────
const unassigned = taskRows.filter((t) => !t._assignee).length;
console.log(`${APPLY ? "IMPORT" : "PREVIEW — nothing written"}: V1 agency "${agency.name}" → new workspace "${agency.name}" (${W})\n`);
console.log(`People:   ${people.length} — ${people.filter((p) => p.existing).length} already have a login, ${people.filter((p) => !p.existing).length} get one with their V1 password`);
console.log(`          admins: ${people.filter((p) => p.role === "admin").length}, members: ${people.filter((p) => p.role === "member").length}; workspace owner: ${owner?.name ?? "?"}`);
console.log(`Clients:  ${clientRows.length}`);
console.log(`Projects: ${projectRows.length} (${projectRows.filter((p) => p.status === "done").length} done${looseTasks.length ? `, incl. "From V1" with ${looseTasks.length} tasks` : ""})`);
console.log(`Tasks:    ${taskRows.length} — ${Object.entries(taskRows.reduce((a, t) => ({ ...a, [t.status]: (a[t.status] ?? 0) + 1 }), {})).map(([k, v]) => `${k} ${v}`).join(", ")}; ${unassigned} unassigned`);
console.log(`Comments: ${commentRows.length} of ${comments.length}`);
console.log(`History:  ${activityRows.length} of ${events.length} V1 events (escalation and deadline-warning noise left out)`);
console.log(`Files:    ${fileJobs.filter((f) => f.to).length} of ${fileJobs.length} copied to project-files`);
console.log(`Left in V1 only: KPIs, pitches, departments, white-label settings, V1 notifications`);

if (!APPLY) {
  console.log("\nRun again with --apply to import.");
  process.exit(0);
}

// ── apply ────────────────────────────────────────────────────────────────────
const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, "utf8")) : { workspaceId: W, createdUserIds: [] };
const save = () => fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));
const started = new Date().toISOString();

// Logins, keeping each person's V1 password.
for (const p of people) {
  if (p.existing) { p.id = p.existing.id; continue; }
  const { data, error } = await v2.auth.admin.createUser({ email: p.email, password_hash: p.hash, email_confirm: true, user_metadata: { name: p.name } });
  if (error) throw new Error(`login for ${p.email}: ${error.message}`);
  p.id = data.user.id;
  manifest.createdUserIds.push(p.id);
  save();
}
const mid = (person) => person?.id ?? null;

// Workspace, then members (role and workspace set directly: the service role is allowed to).
const existingWs = await must(v2.from("workspaces").select("id, join_code").eq("id", W).maybeSingle(), "workspace");
const joinCode = existingWs?.join_code ?? crypto.randomBytes(4).toString("hex").toUpperCase();
await must(v2.from("workspaces").upsert({ id: W, name: agency.name, join_code: joinCode, created_by: mid(owner) }), "workspace");
save();
await must(v2.from("members").upsert(people.map((p) => ({
  id: p.id, workspace_id: W, name: p.name, email: p.email, role: p.role, job_title: p.job_title, avatar_url: p.avatar_url,
}))), "members");

const strip = (row) => Object.fromEntries(Object.entries(row).filter(([k]) => !k.startsWith("_")));
await must(v2.from("clients").upsert(clientRows), "clients");
await must(v2.from("projects").upsert(projectRows.map((p) => ({ ...strip(p), owner_id: mid(p._owner), created_by: mid(p._creator) }))), "projects");
for (let i = 0; i < taskRows.length; i += 200) {
  await must(v2.from("tasks").upsert(taskRows.slice(i, i + 200).map((t) => ({ ...strip(t), assignee_id: mid(t._assignee), created_by: mid(t._creator) }))), "tasks");
}
if (commentRows.length) await must(v2.from("comments").upsert(commentRows.map((c) => ({ ...strip(c), author_id: mid(c._author) }))), "comments");

// The task/project triggers just logged "created" rows dated today with no actor: replace them with V1's dated history.
await must(v2.from("activity").delete().eq("workspace_id", W).gte("created_at", started).is("actor_id", null), "activity cleanup");
if (activityRows.length) await must(v2.from("activity").upsert(activityRows.map((a) => ({ ...strip(a), actor_id: mid(a._actor) }))), "activity");
// The comment trigger logs "commented" entries dated today: give them the comment's V1 date.
for (const c of commentRows) {
  await must(v2.from("activity").update({ created_at: c.created_at }).eq("workspace_id", W).eq("kind", "comment").eq("meta->>comment_id", c.id), "comment activity dates");
}

// Files: V1 bucket "agency-files" → V2 bucket "project-files/<workspace>/<project>/<name>".
let copied = 0;
for (const f of fileJobs.filter((j) => j.to)) {
  const { data: blob, error } = await v1.storage.from("agency-files").download(f.from);
  if (error) { console.warn(`file "${f.name}" not copied: ${error.message}`); continue; }
  const up = await v2.storage.from("project-files").upload(f.to, blob, { upsert: true, contentType: f.type || undefined });
  if (up.error) console.warn(`file "${f.name}" not uploaded: ${up.error.message}`); else copied++;
}

manifest.completedAt = new Date().toISOString();
manifest.joinCode = joinCode;
save();
console.log(`\nDone. Workspace "${agency.name}" (join code ${joinCode}); ${people.length} people, ${clientRows.length} clients, ${projectRows.length} projects, ${taskRows.length} tasks, ${commentRows.length} comments, ${activityRows.length} history entries, ${copied} files.`);
