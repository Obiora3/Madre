import { useState } from "react";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { Avatar, Button, Card, ErrorText, Input, Select, Spinner } from "../../components/ui.jsx";
import { ConfirmDialog } from "../../components/controls.jsx";
import { CopyIcon, MailIcon, RefreshIcon, SendIcon } from "../../components/icons.jsx";
import { toast } from "../../components/toast.jsx";
import {
  inviteLink, useInvites, useMembers, useRemoveMember, useResendInvite, useResetJoinCode, useRevokeInvite, useSendInvites, useSetMemberRole,
} from "../../lib/queries.js";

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
        show as unassigned, so hand them to someone else. They can rejoin later with an invite or the join code.
      </ConfirmDialog>
    </div>
  );
}

const splitEmails = (text) => text.split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean);
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const shortDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const OK = ["sent", "dry-run", "created"];

async function copyText(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    done();
  } catch {
    toast("Couldn't copy. Select it and copy it instead.", "error");
  }
}

export function InviteCard({ code }) {
  const { isAdmin } = useAuth();
  const invitesQuery = useInvites();
  const canEmail = isAdmin && invitesQuery.data != null; // null until the invites update is applied
  return (
    <Card className="p-5">
      <h2 className="font-semibold">Invite your team</h2>
      {canEmail ? (
        <>
          <p className="mt-1 text-sm text-muted">
            Send an email invite. They open the link, create an account with that email and land straight in your workspace.
          </p>
          <EmailInviteForm />
          <PendingInvites invites={invitesQuery.data} />
          <div className="mt-5 border-t border-line pt-4">
            <JoinCode code={code} />
          </div>
        </>
      ) : (
        <JoinCode code={code} first />
      )}
    </Card>
  );
}

function EmailInviteForm() {
  const send = useSendInvites();
  const [text, setText] = useState("");
  const [role, setRole] = useState("member");
  const emails = splitEmails(text);
  const bad = emails.filter((e) => !EMAIL.test(e));

  async function submit(e) {
    e.preventDefault();
    if (!emails.length || bad.length) return;
    try {
      const results = await send.mutateAsync({ emails, role });
      const ok = results.filter((r) => OK.includes(r.status));
      const problems = results.filter((r) => !OK.includes(r.status));
      if (ok.length) {
        const mailed = ok.filter((r) => r.status !== "created").length;
        toast(mailed === ok.length
          ? `Invite sent to ${ok.length === 1 ? ok[0].email : `${ok.length} people`}`
          : `${ok.length === 1 ? "Invite" : `${ok.length} invites`} created${mailed ? `, ${mailed} emailed` : ""}. Copy the link to share it yourself.`);
      }
      for (const r of problems) toast(`${r.email}: ${r.reason}`, "error");
      setText(problems.map((r) => r.email).join(", "));
    } catch (err) {
      toast(err.message, "error");
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 flex flex-wrap items-start gap-2">
      <div className="min-w-0 flex-1 basis-64">
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="name@agency.com, another@agency.com"
          aria-label="Email addresses to invite"
          aria-invalid={bad.length > 0}
          autoComplete="off"
        />
        {bad.length > 0 && <p className="mt-1 text-xs text-danger">Check {bad.slice(0, 2).join(", ")}{bad.length > 2 ? "…" : ""}</p>}
      </div>
      <div className="w-28">
        <Select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role for the people invited">
          <option value="member">Member</option>
          <option value="admin">Admin</option>
        </Select>
      </div>
      <Button type="submit" loading={send.isPending} disabled={!emails.length || bad.length > 0}>
        <SendIcon className="size-4" />{emails.length > 1 ? `Invite ${emails.length}` : "Send invite"}
      </Button>
    </form>
  );
}

function PendingInvites({ invites }) {
  const resend = useResendInvite();
  const revoke = useRevokeInvite();
  const [copiedId, setCopiedId] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  if (!invites.length) return null;
  const now = Date.now();
  return (
    <div className="mt-4">
      <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted">Pending invites · {invites.length}</p>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {invites.map((inv) => {
          const expired = new Date(inv.expires_at).getTime() < now;
          return (
            <li key={inv.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
              <MailIcon className="size-4 shrink-0 text-muted" />
              <div className="min-w-0 flex-1 basis-40">
                <p className="truncate font-medium">{inv.email}</p>
                <p className="text-xs text-muted">
                  {inv.role === "admin" ? "Admin" : "Member"} ·{" "}
                  {inv.last_sent_at ? `sent ${shortDate(inv.last_sent_at)}` : "not emailed"} ·{" "}
                  <span className={expired ? "text-danger" : ""}>{expired ? "expired" : `expires ${shortDate(inv.expires_at)}`}</span>
                </p>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost" size="sm"
                  onClick={() => copyText(inviteLink(inv), () => { setCopiedId(inv.id); setTimeout(() => setCopiedId(null), 1500); })}
                  aria-label={`Copy invite link for ${inv.email}`}
                >
                  <CopyIcon className="size-3.5" />{copiedId === inv.id ? "Copied" : "Link"}
                </Button>
                <Button
                  variant="ghost" size="sm"
                  loading={resend.isPending && resend.variables === inv.id}
                  aria-label={`Resend invite to ${inv.email}`}
                  onClick={async () => {
                    try {
                      const [r] = await resend.mutateAsync(inv.id);
                      if (r.status === "failed") toast(`${r.email}: ${r.reason}`, "error");
                      else toast(r.status === "created" ? "Invite renewed. Copy the link to share it." : `Invite sent again to ${r.email}`);
                    } catch (err) { toast(err.message, "error"); }
                  }}
                >Resend</Button>
                <Button variant="ghost" size="sm" className="hover:text-danger" onClick={() => setCancelling(inv)} aria-label={`Cancel invite to ${inv.email}`}>
                  Cancel
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <ConfirmDialog
        open={Boolean(cancelling)}
        onClose={() => setCancelling(null)}
        busy={revoke.isPending}
        confirmLabel="Cancel invite"
        onConfirm={async () => {
          try { await revoke.mutateAsync(cancelling.id); toast(`Invite to ${cancelling.email} cancelled`); } catch (err) { toast(err.message, "error"); }
          setCancelling(null);
        }}
        title="Cancel this invite?"
      >
        The link sent to {cancelling?.email} will stop working. You can invite them again later.
      </ConfirmDialog>
    </div>
  );
}

function JoinCode({ code, first = false }) {
  const { isAdmin } = useAuth();
  const reset = useResetJoinCode();
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  return (
    <div>
      {first ? (
        <p className="mt-1 text-sm text-muted">Teammates sign up at this site, choose “Join a team” and enter this code.</p>
      ) : (
        <>
          <p className="text-sm font-medium">Or share the join code</p>
          <p className="mt-0.5 text-xs text-muted">Anyone with this code can join as a member from the “Join a team” screen.</p>
        </>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code className="rounded-lg bg-surface-2 px-4 py-2 font-mono text-base tracking-[0.3em]">{code}</code>
        <button
          onClick={() => copyText(code, () => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}
          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-muted hover:bg-surface-2 hover:text-ink"
        >
          <CopyIcon className="size-4" />{copied ? "Copied" : "Copy"}
        </button>
        {isAdmin && (
          <button onClick={() => setConfirming(true)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-muted hover:bg-surface-2 hover:text-ink">
            <RefreshIcon className="size-4" />Reset code
          </button>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        busy={reset.isPending}
        confirmLabel="Reset code"
        onConfirm={async () => {
          try { await reset.mutateAsync(); toast("New join code ready. The old one no longer works."); } catch (err) { toast(err.message, "error"); }
          setConfirming(false);
        }}
        title="Reset the join code?"
      >
        The current code ({code}) stops working straight away. People already on the team aren't affected, and email invites still work.
      </ConfirmDialog>
    </div>
  );
}
