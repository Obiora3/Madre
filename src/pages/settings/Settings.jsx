// Settings, built to the Pane sample: a section menu on the left, and Profile, Notifications,
// Appearance, Focus and Data on the right. Madre-specific rows (WhatsApp, password, sign out)
// use the sample's row style.
import { useEffect, useRef, useState } from "react";
import { Navigate, useLocation } from "react-router";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { Avatar, Button, ErrorText, Field, Input, PageHeader, PasswordInput } from "../../components/ui.jsx";
import { Modal } from "../../components/controls.jsx";
import { toast } from "../../components/toast.jsx";
import {
  AutoIcon, BadgeIcon, BellIcon, CheckIcon, ChevronRightIcon, DatabaseIcon, DownloadIcon, DropIcon, KeyIcon,
  LayersIcon, LogOutIcon, MailIcon, MinusIcon, MoonIcon, PaletteIcon, PhoneIcon, PlayIcon, PlusIcon, ShieldIcon, SunIcon,
  TimerIcon, TrashIcon, UserIcon,
} from "../../components/icons.jsx";
import { TrashSection } from "./TrashSection.jsx";
import { ACCENTS, WALLPAPERS, setAppearance, useAppearance } from "../../lib/appearance.js";
import { endFocus, mmss, remainingSeconds, startFocus, useFocus, useTick } from "../../lib/focus.js";
import { TASK_STATUSES, byId } from "../../lib/constants.js";
import { formatPhone, normalisePhone } from "../../lib/phone.js";
import { useDeleteTaskTemplate, useMembers, useLookup, useSaveTaskTemplate, useTaskTemplates, useUpdateProfile } from "../../lib/queries.js";
import { STARTER_TEMPLATES, TemplateEditor, templateSummary } from "../../components/TaskTemplates.jsx";
import { supabase, unwrap } from "../../lib/supabase.js";

const SECTIONS = [
  { id: "profile", label: "Profile", icon: UserIcon, color: "#3b82f6" },
  { id: "notifications", label: "Notifications", icon: BellIcon, color: "#ec4899" },
  { id: "appearance", label: "Appearance", icon: PaletteIcon, color: "#8b5cf6" },
  { id: "focus", label: "Focus", icon: TimerIcon, color: "#f97316" },
  { id: "templates", label: "Task templates", icon: LayersIcon, color: "#6366f1" },
  { id: "trash", label: "Trash", icon: TrashIcon, color: "#94a3b8" },
  { id: "data", label: "Data", icon: DatabaseIcon, color: "#14b8a6" },
];

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const Sq = ({ icon: Icon, color }) => <span className="sq" style={{ background: color }}><Icon /></span>;

// Flips at once; the saved value takes over again when the member row reloads (or the save fails).
function Toggle({ on, onChange, disabled, label }) {
  const [shown, setShown] = useState(on);
  useEffect(() => setShown(on), [on]);
  return (
    <button
      type="button"
      className={`toggle ${shown ? "on" : ""}`}
      role="switch"
      aria-checked={shown}
      aria-label={label}
      disabled={disabled}
      onClick={() => { setShown(!shown); onChange(!shown); }}
    />
  );
}

export function Settings() {
  const { me } = useAuth();
  const location = useLocation();
  const sub = location.pathname.split("/")[2];
  const [active, setActive] = useState(SECTIONS.some((s) => s.id === sub) ? sub : "profile");

  // v2 links to /settings/team and /settings/workspace now live on the Team page.
  if (sub === "team" || sub === "workspace") return <Navigate to="/team" replace />;

  return (
    <>
      <PageHeader title="Settings" subtitle="Your profile, the look of Madre, and how it nudges you" />
      <div className="set-layout">
        <SectionNav me={me} active={active} setActive={setActive} />
        <div className="set-stack">
          <ProfileSection />
          <NotificationsSection />
          <AppearanceSection />
          <FocusSection />
          <TemplatesSection />
          <TrashSection />
          <DataSection />
        </div>
      </div>
      <ScrollSpy initial={sub} onChange={setActive} />
    </>
  );
}

function SectionNav({ me, active, setActive }) {
  return (
    <nav className="glass card set-nav" aria-label="Settings sections">
      <div className="who">
        <Avatar name={me.name} src={me.avatar_url} size={40} />
        <div><b>{me.name}</b><span>{me.email}</span></div>
      </div>
      {SECTIONS.map((s) => (
        <button
          key={s.id}
          className={`set-link ${active === s.id ? "on" : ""}`}
          onClick={() => { setActive(s.id); document.getElementById(`sec-${s.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
        >
          <Sq icon={s.icon} color={s.color} />{s.label}<ChevronRightIcon className="ic sm" />
        </button>
      ))}
    </nav>
  );
}

/** Highlights the section in view, and scrolls to /settings/<section> on arrival. */
function ScrollSpy({ initial, onChange }) {
  useEffect(() => {
    if (initial) document.getElementById(`sec-${initial}`)?.scrollIntoView({ block: "start" });
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && onChange(e.target.id.replace("sec-", ""))),
      { rootMargin: "-30% 0px -60% 0px" },
    );
    document.querySelectorAll('[id^="sec-"]').forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function SectionHead({ title, sub }) {
  return <div className="card-h"><div><h3>{title}</h3><div className="sub">{sub}</div></div></div>;
}

/** A sample-style row whose value is edited in place and saved when you leave the field. */
function InlineRow({ icon, color, label, value, placeholder, onSave, validate, type = "text", disabled }) {
  const [v, setV] = useState(value ?? "");
  useEffect(() => setV(value ?? ""), [value]);
  const bad = validate ? !validate(v) : false;
  const commit = () => { if (!bad && v.trim() !== (value ?? "")) onSave(v.trim()); };
  return (
    <label className="srow">
      <Sq icon={icon} color={color} />
      <div className="grow t">{label}</div>
      <input
        className={`inline ${bad ? "bad" : ""}`}
        type={type}
        value={v}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setV(value ?? ""); e.currentTarget.blur(); } }}
      />
    </label>
  );
}

function useSaveProfile() {
  const update = useUpdateProfile();
  return async (fields, message = "Profile saved") => {
    try { await update.mutateAsync(fields); toast(message); } catch { /* shown in the island */ }
  };
}

function ProfileSection() {
  const { me } = useAuth();
  const save = useSaveProfile();
  const [pw, setPw] = useState(false);
  return (
    <section className="glass card" id="sec-profile">
      <SectionHead title="Profile" sub="How the team sees you" />
      <div className="flex items-center gap-4 pt-1 pb-3.5">
        <span className="online"><Avatar name={me.name} src={me.avatar_url} size={64} /></span>
        <div className="min-w-0">
          <div className="truncate text-[19px] font-bold">{me.name}</div>
          <div className="mt-0.5 font-semibold text-[var(--text-2)]">{me.job_title || (me.role === "admin" ? "Admin" : "Member")}</div>
          <div className="mt-0.5 truncate text-xs text-muted">{me.email}</div>
        </div>
      </div>
      <InlineRow icon={UserIcon} color="#3b82f6" label="Name" value={me.name} validate={(v) => v.trim().length > 0} onSave={(name) => save({ name })} />
      <div className="srow">
        <Sq icon={MailIcon} color="#8b5cf6" />
        <div className="grow t">Email</div>
        <span className="px-2 text-[13px] text-muted">{me.email}</span>
      </div>
      <InlineRow icon={BadgeIcon} color="#14b8a6" label="Role" value={me.job_title ?? ""} placeholder="e.g. Designer" onSave={(job_title) => save({ job_title: job_title || null })} />
      <button type="button" className="srow click w-full text-left" onClick={() => setPw(true)}>
        <Sq icon={KeyIcon} color="#64748b" />
        <div className="grow"><div className="t">Password</div><div className="d">Change the password you sign in with</div></div>
        <ChevronRightIcon className="ic sm" />
      </button>
      <PasswordDialog open={pw} onClose={() => setPw(false)} />
    </section>
  );
}

function PasswordDialog({ open, onClose }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError(new Error("Use at least 8 characters."));
    if (password !== confirm) return setError(new Error("The two passwords don't match."));
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return setError(error);
    setPassword(""); setConfirm(""); onClose();
    toast("Password changed");
  }

  return (
    <Modal open={open} onClose={onClose} title="Change password">
      <form onSubmit={submit} className="space-y-3">
        <Field label="New password"><PasswordInput autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Field label="Confirm new password"><PasswordInput autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
        <ErrorText error={error} />
        <div className="modal-foot">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy} disabled={!password}>Change password</Button>
        </div>
      </form>
    </Modal>
  );
}

function NotificationsSection() {
  const { me } = useAuth();
  const save = useSaveProfile();
  const phone = me.whatsapp ? normalisePhone(me.whatsapp) : null;
  return (
    <section className="glass card" id="sec-notifications">
      <SectionHead title="Notifications" sub="Madre taps you on the shoulder when you're assigned a task, when a task in a project you lead is blocked, and each morning about anything due" />
      <div className="srow">
        <Sq icon={MailIcon} color="#3b82f6" />
        <div className="grow"><div className="t">Email</div><div className="d">Sent to {me.email}</div></div>
        <Toggle label="Email alerts" on={me.notify_email} onChange={(v) => save({ notify_email: v }, v ? "Email alerts on" : "Email alerts off")} />
      </div>
      <div className="srow">
        <Sq icon={PhoneIcon} color="#22c55e" />
        <div className="grow"><div className="t">WhatsApp</div><div className="d">{phone ? `Sent to ${formatPhone(phone)}` : "Add your number below to turn this on"}</div></div>
        <Toggle label="WhatsApp alerts" on={me.notify_whatsapp && Boolean(phone)} disabled={!phone} onChange={(v) => save({ notify_whatsapp: v }, v ? "WhatsApp alerts on" : "WhatsApp alerts off")} />
      </div>
      <InlineRow
        icon={PhoneIcon}
        color="#14b8a6"
        label="WhatsApp number"
        type="tel"
        value={phone ? formatPhone(phone) : ""}
        placeholder="0803 123 4567"
        validate={(v) => v.trim() === "" || Boolean(normalisePhone(v))}
        onSave={(v) => {
          const n = v ? normalisePhone(v) : null;
          save({ whatsapp: n, notify_whatsapp: n ? me.notify_whatsapp : false }, n ? "WhatsApp number saved" : "WhatsApp number removed");
        }}
      />
    </section>
  );
}

function AppearanceSection() {
  const { me } = useAuth();
  const a = useAppearance();
  const set = (patch) => setAppearance(patch, me.id);
  return (
    <section className="glass card" id="sec-appearance">
      <SectionHead title="Appearance" sub="The whole app re-tints through its glass" />
      <div className="srow">
        <Sq icon={MoonIcon} color="#6366f1" />
        <div className="grow"><div className="t">Theme</div><div className="d">Auto follows your system</div></div>
        <div className="seg">
          {[["light", SunIcon, "Light"], ["dark", MoonIcon, "Dark"], ["auto", AutoIcon, "Auto"]].map(([v, Icon, l]) => (
            <button key={v} className={a.theme === v ? "on" : ""} onClick={() => set({ theme: v })}><Icon className="ic xs" />{l}</button>
          ))}
        </div>
      </div>
      <div className="srow" style={{ borderBottom: 0 }}>
        <Sq icon={DropIcon} color="#f43f5e" />
        <div className="grow"><div className="t">Wallpaper</div><div className="d">{cap(a.wallpaper)}</div></div>
      </div>
      <div className="walls">
        {Object.keys(WALLPAPERS).map((w) => (
          <button key={w} className={`wall-opt ${a.wallpaper === w ? "on" : ""}`} onClick={() => set({ wallpaper: w })} aria-pressed={a.wallpaper === w}>
            <div className="th" style={{ background: WALLPAPERS[w] }}>
              {a.wallpaper === w && <span className="ck"><CheckIcon className="ic xs" /></span>}
            </div>
            <span className="nm">{cap(w)}</span>
          </button>
        ))}
      </div>
      <div className="srow">
        <Sq icon={PaletteIcon} color="#f97316" />
        <div className="grow"><div className="t">Accent</div><div className="d">{cap(a.accent)}</div></div>
      </div>
      <div className="swatches">
        {Object.entries(ACCENTS).map(([k, c]) => (
          <button key={k} className={`sw ${a.accent === k ? "on" : ""}`} style={{ background: c, color: c }} onClick={() => set({ accent: k })} aria-label={cap(k)} aria-pressed={a.accent === k}>
            {a.accent === k && <span style={{ color: "#fff" }}><CheckIcon className="ic sm" /></span>}
          </button>
        ))}
      </div>
      <div className="srow">
        <Sq icon={LayersIcon} color="#3b82f6" />
        <div className="grow"><div className="t">Glass</div><div className="d">Clear shows more of the wallpaper</div></div>
        <div className="seg">
          {["clear", "tinted"].map((v) => <button key={v} className={a.glass === v ? "on" : ""} onClick={() => set({ glass: v })}>{cap(v)}</button>)}
        </div>
      </div>
      <div className="srow">
        <Sq icon={ShieldIcon} color="#22c55e" />
        <div className="grow"><div className="t">Reduce transparency</div><div className="d">Solid surfaces, no frost</div></div>
        <Toggle label="Reduce transparency" on={a.reduce} onChange={(v) => set({ reduce: v })} />
      </div>
    </section>
  );
}

function Stepper({ label, value, min, max, step, onChange }) {
  return (
    <div className="stepper">
      <div className="k">{label}</div>
      <div className="ctl">
        <button className="rbtn" disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))} aria-label={`Shorter ${label.toLowerCase()}`}><MinusIcon className="ic sm" /></button>
        <b>{value}<small>min</small></b>
        <button className="rbtn" disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))} aria-label={`Longer ${label.toLowerCase()}`}><PlusIcon className="ic sm" /></button>
      </div>
    </div>
  );
}

function FocusSection() {
  const { me } = useAuth();
  const a = useAppearance();
  const focus = useFocus();
  useTick(focus.status !== "idle");
  const idle = focus.status === "idle";
  return (
    <section className="glass card" id="sec-focus">
      <SectionHead title="Focus" sub="The timer the island keeps" />
      <div className="steppers">
        <Stepper label="Session" value={a.session} min={5} max={120} step={5} onChange={(session) => setAppearance({ session }, me.id)} />
        <Stepper label="Break" value={a.brk} min={1} max={30} step={1} onChange={(brk) => setAppearance({ brk }, me.id)} />
      </div>
      <div className="srow">
        <Sq icon={PlayIcon} color="#f97316" />
        <div className="grow">
          <div className="t">Start a session now</div>
          <div className="d">{idle ? `${a.session} minutes of focus, alerts held` : `In focus · ${mmss(remainingSeconds(focus))} left`}</div>
        </div>
        {idle
          ? <Button size="sm" onClick={() => startFocus(a.session)}><PlayIcon className="ic xs" />Start</Button>
          : <Button size="sm" variant="secondary" onClick={() => endFocus(false)}>End session</Button>}
      </div>
    </section>
  );
}

/** Reusable lists of tasks; add one to a project from its page (From template). */
function TemplatesSection() {
  const { me, isAdmin } = useAuth();
  const templates = useTaskTemplates();
  const save = useSaveTaskTemplate();
  const remove = useDeleteTaskTemplate();
  const [editing, setEditing] = useState(null); // template, or {} for new
  const [deleting, setDeleting] = useState(null);
  const canEdit = (t) => isAdmin || t.created_by === me.id;

  async function addStarters() {
    try {
      for (const t of STARTER_TEMPLATES) await save.mutateAsync(t);
      toast(`Added ${STARTER_TEMPLATES.length} starter templates`);
    } catch (err) {
      toast(`Couldn't add them: ${err.message}`, "error");
    }
  }

  return (
    <section className="glass card" id="sec-templates">
      <div className="card-h">
        <div><h3>Task templates</h3><div className="sub">Reusable lists of tasks. Add one to a project from its page with From template.</div></div>
        {templates.data && <Button size="sm" onClick={() => setEditing({})}><PlusIcon className="ic xs" />New template</Button>}
      </div>

      {templates.isPending ? null : templates.data === null ? (
        <p className="text-sm text-muted">Task templates need a database update: run supabase/migrations/20261205000000_v3_task_templates.sql in Supabase.</p>
      ) : templates.error ? (
        <ErrorText error={templates.error} />
      ) : !templates.data.length ? (
        <div className="srow">
          <Sq icon={LayersIcon} color="#6366f1" />
          <div className="grow">
            <div className="t">No templates yet</div>
            <div className="d">Start with two common agency workflows (Social media campaign, Media plan), or make your own.</div>
          </div>
          <Button size="sm" variant="secondary" onClick={addStarters} loading={save.isPending}>Add starter templates</Button>
        </div>
      ) : (
        templates.data.map((t) => (
          <div key={t.id} className="srow">
            <Sq icon={LayersIcon} color="#6366f1" />
            <div className="grow">
              <div className="t">{t.name}</div>
              <div className="d">{templateSummary(t)}{t.description ? ` · ${t.description}` : ""}</div>
            </div>
            {canEdit(t) ? (
              <div className="flex shrink-0 gap-1.5">
                <Button size="sm" variant="secondary" onClick={() => setEditing(t)}>Edit</Button>
                <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDeleting(t)} aria-label={`Delete ${t.name}`}>Delete</Button>
              </div>
            ) : <Button size="sm" variant="secondary" onClick={() => setEditing({ ...t, id: undefined, name: `${t.name} (copy)` })}>Copy</Button>}
          </div>
        ))
      )}

      <TemplateEditor open={Boolean(editing)} template={editing?.id || editing?.name ? editing : null} onClose={() => setEditing(null)} />
      <Modal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete template?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={async () => {
                try { await remove.mutateAsync(deleting.id); toast("Template deleted"); } catch (err) { toast(err.message, "error"); }
                setDeleting(null);
              }}
            >Delete</Button>
          </>
        }
      >
        <p className="text-muted">“{deleting?.name}” will be deleted. Tasks already added to projects from it stay as they are.</p>
      </Modal>
    </section>
  );
}

function DataSection() {
  const { signOut } = useAuth();
  const members = useLookup(useMembers());
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  async function exportCsv() {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try {
      const rows = await unwrap(
        supabase.from("tasks").select("title, status, priority, due_date, completed_at, assignee_id, project:projects(title)").order("created_at"),
      );
      const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const lines = [
        ["Task", "Project", "Status", "Priority", "Due", "Owner", "Completed"].join(","),
        ...rows.map((t) => [
          t.title, t.project?.title, byId(TASK_STATUSES, t.status).label, t.priority, t.due_date,
          members.get(t.assignee_id)?.name, t.completed_at,
        ].map(q).join(",")),
      ];
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
      a.download = `madre-tasks-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast(`Exported ${rows.length} tasks`);
    } catch (err) {
      toast(`Couldn't export: ${err.message}`, "error");
    } finally {
      busyRef.current = false; setBusy(false);
    }
  }

  return (
    <section className="glass card" id="sec-data">
      <SectionHead title="Data" sub="Everything is stored in your Madre workspace" />
      <button type="button" className="srow click w-full text-left" onClick={exportCsv} disabled={busy}>
        <Sq icon={DownloadIcon} color="#22c55e" />
        <div className="grow"><div className="t">Export tasks as CSV</div><div className="d">{busy ? "Preparing…" : "Every task in the workspace, one row each"}</div></div>
        <ChevronRightIcon className="ic sm" />
      </button>
      <button type="button" className="srow click w-full text-left" onClick={signOut}>
        <Sq icon={LogOutIcon} color="#ef4444" />
        <div className="grow"><div className="t" style={{ color: "#f87171" }}>Sign out</div><div className="d">You can sign back in any time</div></div>
        <ChevronRightIcon className="ic sm" />
      </button>
    </section>
  );
}
