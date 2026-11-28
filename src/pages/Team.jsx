// Team page. Until Phase 3 rebuilds it to the sample (workload cards per member), it holds
// v2's team admin: invite code, members and roles, and the workspace name.
import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthProvider.jsx";
import { Button, Card, Field, Input, PageHeader } from "../components/ui.jsx";
import { toast } from "../components/toast.jsx";
import { useMembers, useUpdateWorkspace } from "../lib/queries.js";
import { TeamSettings } from "./settings/TeamSettings.jsx";

export function Team() {
  const { workspace } = useAuth();
  const members = useMembers();
  return (
    <>
      <PageHeader
        title="Team"
        subtitle={`${workspace.name}${members.data ? ` · ${members.data.length} people` : ""}`}
      />
      <div className="max-w-3xl space-y-6">
        <TeamSettings />
        <WorkspaceCard />
      </div>
    </>
  );
}

function WorkspaceCard() {
  const { workspace, isAdmin } = useAuth();
  const update = useUpdateWorkspace();
  const [name, setName] = useState(workspace.name);
  useEffect(() => setName(workspace.name), [workspace.name]);

  async function save(e) {
    e.preventDefault();
    try {
      await update.mutateAsync({ name: name.trim() });
      toast("Workspace renamed");
    } catch {
      // shown in the island
    }
  }

  return (
    <Card className="p-4">
      <div className="card-h"><div><h3>Workspace</h3><div className="sub">Shown at the top of project reports</div></div></div>
      <form onSubmit={save} className="space-y-4">
        <Field label="Agency name" hint={isAdmin ? null : "Only admins can rename the workspace."}>
          <Input value={name} onChange={(e) => setName(e.target.value)} required disabled={!isAdmin} />
        </Field>
        {isAdmin && (
          <div className="flex justify-end">
            <Button type="submit" size="sm" loading={update.isPending} disabled={!name.trim() || name.trim() === workspace.name}>Save</Button>
          </div>
        )}
      </form>
    </Card>
  );
}
