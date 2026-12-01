// Settings → Trash: deleted projects, tasks and clients, kept for 30 days. Projects follow v2's rules
// (owner or admin restores and deletes for good); tasks and clients can be restored by anyone and
// deleted for good by an admin or whoever deleted them. The daily job empties anything older.
import { useState } from "react";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { Button, ErrorText } from "../../components/ui.jsx";
import { ConfirmDialog } from "../../components/controls.jsx";
import { toast } from "../../components/toast.jsx";
import { FolderIcon, TasksIcon, TrashIcon, UsersIcon } from "../../components/icons.jsx";
import { TRASH_DAYS, usePurgeTrashItem, useRestoreTrashItem, useTrash } from "../../lib/queries.js";

const KIND = {
  project: { label: "Project", icon: FolderIcon, color: "#3b82f6" },
  task: { label: "Task", icon: TasksIcon, color: "#10b981" },
  client: { label: "Client", icon: UsersIcon, color: "#f59e0b" },
};

function ago(iso) {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (days < 1) {
    const hours = Math.floor((Date.now() - Date.parse(iso)) / 3_600_000);
    return hours < 1 ? "just now" : `${hours}h ago`;
  }
  return days === 1 ? "yesterday" : `${days} days ago`;
}
const daysLeft = (iso) => Math.max(0, TRASH_DAYS - Math.floor((Date.now() - Date.parse(iso)) / 86_400_000));

function describe(item) {
  if (item.kind === "project") {
    const n = item.item_count ?? 0;
    return [item.detail, `${n} ${n === 1 ? "task" : "tasks"}`].filter(Boolean).join(" · ");
  }
  if (item.kind === "task") return `in ${item.detail}`;
  const n = item.item_count ?? 0;
  return n ? `${n} ${n === 1 ? "project" : "projects"} shown without a client` : null;
}

export function TrashSection() {
  const { me, isAdmin } = useAuth();
  const trash = useTrash();
  const restore = useRestoreTrashItem();
  const purge = usePurgeTrashItem();
  const [confirm, setConfirm] = useState(null); // an item, or "all"
  const [emptying, setEmptying] = useState(false);
  const items = trash.data ?? [];

  async function doRestore(item) {
    try {
      await restore.mutateAsync({ kind: item.kind, id: item.id });
      toast(`${KIND[item.kind].label} restored`);
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function doPurge() {
    const list = confirm === "all" ? items.filter((i) => i.can_purge) : [confirm];
    setEmptying(true);
    try {
      for (const item of list) await purge.mutateAsync({ kind: item.kind, id: item.id });
      toast(list.length === 1 ? `${KIND[list[0].kind].label} deleted for good` : `Trash emptied (${list.length} items)`);
    } catch (err) {
      toast(`Couldn't delete: ${err.message}`, "error");
    } finally {
      setEmptying(false);
      setConfirm(null);
    }
  }

  return (
    <section className="glass card" id="sec-trash">
      <div className="card-h">
        <div>
          <h3>Trash</h3>
          <div className="sub">Deleted projects, tasks and clients stay here for {TRASH_DAYS} days, then go for good.</div>
        </div>
        {isAdmin && items.some((i) => i.can_purge) && (
          <Button size="sm" variant="secondary" className="hover:text-danger" onClick={() => setConfirm("all")}>Empty trash</Button>
        )}
      </div>

      {trash.isPending ? null : trash.data === null ? (
        <p className="text-sm text-muted">The Trash needs a database update: run supabase/migrations/20261209000000_v3_trash.sql in Supabase.</p>
      ) : trash.error ? (
        <ErrorText error={trash.error} />
      ) : !items.length ? (
        <div className="srow">
          <span className="sq" style={{ background: "#94a3b8" }}><TrashIcon /></span>
          <div className="grow">
            <div className="t">The Trash is empty</div>
            <div className="d">When someone deletes a project, task or client, it waits here so it can be brought back.</div>
          </div>
        </div>
      ) : (
        items.map((item) => {
          const k = KIND[item.kind];
          const left = daysLeft(item.deleted_at);
          return (
            <div key={`${item.kind}-${item.id}`} className="srow">
              <span className="sq" style={{ background: k.color }}><k.icon /></span>
              <div className="grow min-w-0">
                <div className="t truncate">{item.title}</div>
                <div className="d">
                  {[k.label, describe(item), `deleted by ${item.deleted_by === me.id ? "you" : item.deleted_by_name ?? "someone"} ${ago(item.deleted_at)}`].filter(Boolean).join(" · ")}
                  {" · "}
                  <span className={left <= 3 ? "text-danger" : ""}>{left === 0 ? "goes today" : `${left} ${left === 1 ? "day" : "days"} left`}</span>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {item.can_restore ? (
                  <Button
                    size="sm" variant="secondary"
                    loading={restore.isPending && restore.variables?.id === item.id}
                    onClick={() => doRestore(item)}
                    aria-label={`Restore ${item.title}`}
                  >Restore</Button>
                ) : (
                  <span className="px-2 text-xs text-muted" title="Only the project owner, the person who deleted it or an admin can restore it">Owner or admin can restore</span>
                )}
                {item.can_purge && (
                  <Button size="sm" variant="ghost" className="hover:text-danger" onClick={() => setConfirm(item)} aria-label={`Delete ${item.title} for good`}>
                    Delete forever
                  </Button>
                )}
              </div>
            </div>
          );
        })
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={doPurge}
        busy={emptying}
        confirmLabel={confirm === "all" ? "Empty trash" : "Delete forever"}
        title={confirm === "all" ? "Empty the Trash?" : `Delete “${confirm?.title}” for good?`}
      >
        {confirm === "all"
          ? `All ${items.filter((i) => i.can_purge).length} items will be deleted for good, with their tasks, comments and files. This can't be undone.`
          : confirm?.kind === "project"
            ? "The project, its tasks, comments and files will be deleted for good. This can't be undone."
            : confirm?.kind === "task"
              ? "The task and its comments will be deleted for good. This can't be undone."
              : "The client will be deleted for good. Its projects stay, without a client. This can't be undone."}
      </ConfirmDialog>
    </section>
  );
}
