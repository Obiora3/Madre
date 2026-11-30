// One-off fix after the V1 import: V1 kept no completion date on tasks, so imported done tasks were all
// stamped with the import day. This sets each one's completed_at to when V1 recorded it as completed
// (its "task_completed" history), falling back to V1's last update of the task. Only touches imported,
// done tasks whose completed_at is still the import day. V1 is only read.
//   node scripts/v1-import/fix-completed-dates.mjs           preview
//   node scripts/v1-import/fix-completed-dates.mjs --apply   update
import fs from "node:fs";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";

for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const APPLY = process.argv.includes("--apply");
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const v1 = createClient(process.env.V1_SUPABASE_URL || "https://rtbelkbhebmjghaxdtbw.supabase.co", process.env.V1_SUPABASE_SECRET_KEY, opts);
const v2 = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);
const manifest = JSON.parse(fs.readFileSync("scripts/v1-import/import-manifest.json", "utf8"));
const importDay = (manifest.completedAt ?? "").slice(0, 10);

// Same stable ids as import.mjs.
function uid(kind, id) {
  const h = crypto.createHash("sha1").update(`madre-v1:${kind}:${id}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
const must = async (q, what) => { const { data, error } = await q; if (error) throw new Error(`${what}: ${error.message}`); return data; };

const [v1Tasks, v1Events, v2Done] = await Promise.all([
  must(v1.from("tasks").select("id, status, updated_at, created_at"), "V1 tasks"),
  must(v1.from("events").select("entity_id, event_type, created_at").eq("entity_type", "task").eq("event_type", "task_completed"), "V1 events"),
  must(v2.from("tasks").select("id, title, completed_at").eq("workspace_id", manifest.workspaceId).eq("status", "done"), "V2 tasks"),
]);
const completedAt = new Map();
for (const e of v1Events) if (!completedAt.has(e.entity_id) || e.created_at > completedAt.get(e.entity_id)) completedAt.set(e.entity_id, e.created_at);

const v2ById = new Map(v2Done.map((t) => [t.id, t]));
const updates = [];
for (const t of v1Tasks) {
  const target = v2ById.get(uid("task", t.id));
  if (!target || String(target.completed_at).slice(0, 10) !== importDay) continue; // changed in V3 since, or not done
  const when = completedAt.get(t.id) ?? t.updated_at ?? t.created_at;
  updates.push({ id: target.id, title: target.title, completed_at: when, source: completedAt.has(t.id) ? "V1 history" : "V1 last update" });
}

console.log(`${APPLY ? "UPDATING" : "PREVIEW"}: ${updates.length} of ${v2Done.length} done tasks (import day ${importDay})`);
console.log(`  from V1 history: ${updates.filter((u) => u.source === "V1 history").length}, from V1 last update: ${updates.filter((u) => u.source === "V1 last update").length}`);
const months = updates.reduce((a, u) => ({ ...a, [u.completed_at.slice(0, 7)]: (a[u.completed_at.slice(0, 7)] ?? 0) + 1 }), {});
console.log("  completed by month:", Object.entries(months).sort().map(([k, v]) => `${k}: ${v}`).join(", "));
if (!APPLY) process.exit(0);

// completed_at alone: the status trigger only fires when status is written, so this sticks.
for (const u of updates) await must(v2.from("tasks").update({ completed_at: u.completed_at }).eq("id", u.id), u.title);
console.log("Done.");
