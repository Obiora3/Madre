import { useState } from "react";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { Avatar, Button, Card, ErrorText, Select, Spinner } from "../../components/ui.jsx";
import { ConfirmDialog } from "../../components/controls.jsx";
import { CopyIcon } from "../../components/icons.jsx";
import { toast } from "../../components/toast.jsx";
import { useMembers, useRemoveMember, useSetMemberRole } from "../../lib/queries.js";

export function TeamSettings() {
  const { me, workspace, isAdmin } = useAuth();
  const membersQuery = useMembers();
  const setRole = useSetMemberRole();
  const remove = useRemoveMember();
  const [removing, setRemoving] = useState(null);

  const admins = (membersQuery.data ?? []).filter((m) => m.role === "admin").length;

  async function changeRole(member, role) {
    try {
      await setRole.mutateAsync({ memberId: member.id, role });
      toast(`${member.name} is now ${role === "admin" ? "an admin" : "a member"}`);
    } catch {
      // shown as a toast (e.g. "A workspace needs at least one admin")
    }
  }

  return (
    <div className="max-w-3xl space-y-6">
      <InviteCard code={workspace.join_code} />

      <section>
        <h2 className="mb-3 text-base font-semibold">
          Team <span className="text-sm font-normal text-muted">{membersQuery.data?.length}</span>
        </h2>
        {membersQuery.isPending ? (
          <div className="flex justify-center py-8 text-muted"><Spinner /></div>
        ) : membersQuery.error ? (
          <ErrorText error={membersQuery.error} />
        ) : (
          <Card>
            <ul className="divide-y divide-line">
              {membersQuery.data.map((m) => {
                const isMe = m.id === me.id;
                const lastAdmin = m.role === "admin" && admins === 1;
                return (
                  <li key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <Avatar name={m.name} src={m.avatar_url} size={36} />
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="truncate font-medium">{m.name}{isMe && <span className="font-normal text-muted"> (you)</span>}</p>
                      <p className="truncate text-xs text-muted">{[m.job_title, m.email].filter(Boolean).join(" · ")}</p>
                    </div>
                    {isAdmin ? (
                      <div className="flex items-center gap-2">
                        <div className="w-28">
                          <Select
                            value={m.role}
                            onChange={(e) => changeRole(m, e.target.value)}
                            disabled={lastAdmin || setRole.isPending}
                            aria-label={`Role for ${m.name}`}
                            title={lastAdmin ? "A workspace needs at least one admin" : undefined}
                            className="h-8 text-xs"
                          >
                            <option value="admin">Admin</option>
                            <option value="member">Member</option>
                          </Select>
                        </div>
                        {!isMe && (
                          <Button variant="ghost" size="sm" onClick={() => setRemoving(m)} className="hover:text-danger">Remove</Button>
                        )}
                      </div>
                    ) : (
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${m.role === "admin" ? "bg-accent-soft text-accent" : "bg-surface-2 text-muted"}`}>
                        {m.role === "admin" ? "Admin" : "Member"}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
        <p className="mt-2 text-xs text-faint">
          Admins can change roles, remove people and rename the workspace. Everyone can create and edit projects, tasks and clients.
        </p>
      </section>

      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        busy={remove.isPending}
        confirmLabel="Remove"
        onConfirm={async () => {
          try { await remove.mutateAsync(removing.id); toast(`${removing.name} was removed`); } catch { /* toast */ }
          setRemoving(null);
        }}
        title={`Remove ${removing?.name}?`}
      >
        They'll lose access to this workspace straight away and stop getting alerts. Their tasks stay but will
        show as unassigned, so hand them to someone else. They can rejoin later with the workspace code.
      </ConfirmDialog>
    </div>
  );
}

export function InviteCard({ code }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast("Couldn't copy. Select the code and copy it instead.", "error");
    }
  }
  return (
    <Card className="p-5">
      <h2 className="font-semibold">Invite your team</h2>
      <p className="mt-1 text-sm text-muted">
        Teammates sign up at this site, choose “Join a team” and enter this code.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <code className="rounded-lg bg-surface-2 px-4 py-2 font-mono text-base tracking-[0.3em]">{code}</code>
        <button onClick={copy} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-muted hover:bg-surface-2 hover:text-ink">
          <CopyIcon className="size-4" />{copied ? "Copied" : "Copy"}
        </button>
      </div>
    </Card>
  );
}
