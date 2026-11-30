// Copies V1's departments into the QVT MEDIA workspace (user-approved, 30 Nov 2026): names, colours,
// leads and people (from each department's member list and people's V1 profile department; a lead
// belongs to their department). Cletus Obiora goes to Media Planning, as in V1's list.
// Skips departments that already exist by name. V1 is only read.   node scripts/v1-import/departments.mjs [--apply]
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";
for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
const APPLY = process.argv.includes("--apply");
const opts = { auth: { persistSession: false } };
const v1 = createClient(process.env.V1_SUPABASE_URL || "https://rtbelkbhebmjghaxdtbw.supabase.co", process.env.V1_SUPABASE_SECRET_KEY, opts);
const v2 = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);
const W = JSON.parse(fs.readFileSync("scripts/v1-import/import-manifest.json", "utf8")).workspaceId;
const must = async (q, what) => { const { data, error } = await q; if (error) throw new Error(`${what}: ${error.message}`); return data; };

const [depts, profiles, members, existing] = await Promise.all([
  must(v1.from("departments").select("*"), "V1 departments"),
  must(v1.from("profiles").select("id, name, email, department, department_id"), "V1 profiles"),
  must(v2.from("members").select("id, name, email, department_id").eq("workspace_id", W), "members"),
  must(v2.from("departments").select("id, name").eq("workspace_id", W), "departments"),
]);
const memberFor = (v) => {
  if (!v) return null;
  const s = String(v).toLowerCase();
  const p = profiles.find((x) => x.id === v || x.email?.toLowerCase() === s || x.name?.toLowerCase() === s);
  return p ? members.find((m) => m.email.toLowerCase() === p.email.toLowerCase()) ?? null : null;
};
const placement = new Map(); // memberId → department name (first wins; explicit lists before profile text)
const plan = depts.map((d) => {
  const lead = memberFor(d.lead);
  const people = [
    ...(lead ? [lead] : []),
    ...(d.members ?? []).map(memberFor),
    ...profiles.filter((p) => p.department_id === d.id || (p.department ?? "").toLowerCase() === d.name.toLowerCase()).map((p) => memberFor(p.id)),
  ].filter(Boolean);
  for (const m of people) if (!placement.has(m.id)) placement.set(m.id, d.name);
  return { name: d.name.trim(), color: /^#[0-9a-f]{6}$/i.test(d.colour ?? "") ? d.colour.toLowerCase() : "#6366f1", description: d.description || null, lead };
});
const have = new Set(existing.map((d) => d.name.toLowerCase()));

for (const d of plan) {
  const people = members.filter((m) => placement.get(m.id) === d.name).map((m) => m.name);
  console.log(`${have.has(d.name.toLowerCase()) ? "exists " : APPLY ? "create " : "would  "} ${d.name.padEnd(18)} ${d.color}  lead: ${d.lead?.name ?? "-"}  people: ${people.join(", ") || "-"}`);
}
console.log(`unassigned: ${members.filter((m) => !placement.has(m.id)).map((m) => m.name).join(", ") || "nobody"}`);
if (!APPLY) process.exit(0);

const created = new Map(existing.map((d) => [d.name.toLowerCase(), d.id]));
for (const d of plan.filter((x) => !have.has(x.name.toLowerCase()))) {
  const row = await must(v2.from("departments").insert({ workspace_id: W, name: d.name, color: d.color, description: d.description, lead_id: d.lead?.id ?? null }).select("id").single(), d.name);
  created.set(d.name.toLowerCase(), row.id);
}
for (const [memberId, name] of placement) {
  await must(v2.from("members").update({ department_id: created.get(name.toLowerCase()) }).eq("id", memberId), "placing people");
}
console.log("Done.");
