// Removes everything scripts/v1-import/import.mjs created in the V2/V3 database: the QVT MEDIA workspace
// (its clients, projects, tasks, comments and activity go with it), the logins it created, and the copied
// files. V1 is never touched.   node scripts/v1-import/undo.mjs            (shows what would go)
//                                 node scripts/v1-import/undo.mjs --confirm  (removes it)
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const MANIFEST = "scripts/v1-import/import-manifest.json";
if (!fs.existsSync(MANIFEST)) { console.log("No import manifest: nothing to undo."); process.exit(0); }
const { workspaceId, createdUserIds = [] } = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
const v2 = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const ws = (await v2.from("workspaces").select("name").eq("id", workspaceId).maybeSingle()).data;
const count = async (t) => (await v2.from(t).select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId)).count ?? 0;
console.log(`Workspace: ${ws?.name ?? "(already gone)"} — ${await count("projects")} projects, ${await count("tasks")} tasks; ${createdUserIds.length} logins created by the import.`);
if (!process.argv.includes("--confirm")) { console.log("Run with --confirm to remove them."); process.exit(0); }

// Copied files first (storage isn't removed by the cascade).
const folders = (await v2.storage.from("project-files").list(workspaceId)).data ?? [];
for (const folder of folders) {
  const items = (await v2.storage.from("project-files").list(`${workspaceId}/${folder.name}`)).data ?? [];
  if (items.length) await v2.storage.from("project-files").remove(items.map((i) => `${workspaceId}/${folder.name}/${i.name}`));
}
const del = await v2.from("workspaces").delete().eq("id", workspaceId);
if (del.error) throw new Error(del.error.message);
for (const id of createdUserIds) {
  const { error } = await v2.auth.admin.deleteUser(id);
  if (error && !/not found/i.test(error.message)) console.warn(`login ${id}: ${error.message}`);
}
fs.renameSync(MANIFEST, MANIFEST.replace(".json", `.undone-${Date.now()}.json`));
console.log("Removed. V1 is unchanged.");
