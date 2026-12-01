// Empties the Trash: anything moved there more than 30 days ago is deleted for good, with its files.
// Runs from the daily job. Does nothing (and doesn't fail) before the Trash update is applied.
const DAYS = 30;
const BUCKET = "project-files";

export async function purgeOldTrash(db) {
  const cutoff = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const old = {};
  for (const table of ["projects", "tasks", "clients"]) {
    const { data, error } = await db.from(table).select("id, workspace_id").lt("deleted_at", cutoff);
    if (error) return { skipped: true, reason: error.message };
    old[table] = data;
  }

  const paths = [];
  // A project's own files and comment attachments live in its folder.
  for (const p of old.projects) {
    for (const folder of [`${p.workspace_id}/${p.id}`, `${p.workspace_id}/${p.id}/comments`]) {
      const { data } = await db.storage.from(BUCKET).list(folder, { limit: 1000 });
      for (const f of data ?? []) if (f.id) paths.push(`${folder}/${f.name}`);
    }
  }
  // A task's comment attachments.
  if (old.tasks.length) {
    const { data } = await db.from("comments").select("attachments").in("task_id", old.tasks.map((t) => t.id));
    for (const c of data ?? []) for (const a of c.attachments ?? []) if (a?.path) paths.push(a.path);
  }

  for (const [table, rows] of Object.entries(old)) {
    if (rows.length) await db.from(table).delete().in("id", rows.map((r) => r.id));
  }
  for (let i = 0; i < paths.length; i += 100) await db.storage.from(BUCKET).remove(paths.slice(i, i + 100));
  return { projects: old.projects.length, tasks: old.tasks.length, clients: old.clients.length, files: paths.length };
}
