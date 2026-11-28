import { useEffect, useState } from "react";
import { Navigate, NavLink, Route, Routes } from "react-router";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { Button, Card, Field, Input, PageHeader } from "../../components/ui.jsx";
import { toast } from "../../components/toast.jsx";
import { useUpdateWorkspace } from "../../lib/queries.js";
import { ProfileSettings } from "./ProfileSettings.jsx";
import { TeamSettings } from "./TeamSettings.jsx";

const TABS = [
  { to: "profile", label: "Profile" },
  { to: "team", label: "Team" },
  { to: "workspace", label: "Workspace" },
];

export function Settings() {
  const { workspace } = useAuth();
  return (
    <>
      <PageHeader title="Settings" subtitle={workspace.name} />
      <nav aria-label="Settings sections" className="-mx-4 mb-6 flex gap-1 overflow-x-auto border-b border-line px-4 md:mx-0 md:px-0">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={`/settings/${t.to}`}
            className={({ isActive }) =>
              `-mb-px shrink-0 border-b-2 px-3 py-2 font-medium transition ${
                isActive ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"
              }`
            }
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      <Routes>
        <Route index element={<Navigate to="profile" replace />} />
        <Route path="profile" element={<ProfileSettings />} />
        <Route path="team" element={<TeamSettings />} />
        <Route path="workspace" element={<WorkspaceSettings />} />
        <Route path="*" element={<Navigate to="/settings/profile" replace />} />
      </Routes>
    </>
  );
}

function WorkspaceSettings() {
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
      // shown as a toast
    }
  }

  return (
    <Card className="max-w-2xl p-5">
      <h2 className="font-semibold">Workspace</h2>
      <form onSubmit={save} className="mt-4 space-y-4">
        <Field label="Agency name" hint={isAdmin ? "Shown in the sidebar and at the top of project reports." : "Only admins can rename the workspace."}>
          <Input value={name} onChange={(e) => setName(e.target.value)} required disabled={!isAdmin} />
        </Field>
        {isAdmin && (
          <div className="flex justify-end">
            <Button type="submit" loading={update.isPending} disabled={!name.trim() || name.trim() === workspace.name}>Save</Button>
          </div>
        )}
      </form>
    </Card>
  );
}
