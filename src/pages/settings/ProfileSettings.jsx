import { useEffect, useState } from "react";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { Avatar, Button, Card, ErrorText, Field, Input } from "../../components/ui.jsx";
import { toast } from "../../components/toast.jsx";
import { supabase } from "../../lib/supabase.js";
import { formatPhone, normalisePhone } from "../../lib/phone.js";
import { useUpdateProfile } from "../../lib/queries.js";

export function ProfileSettings() {
  const { me } = useAuth();
  const update = useUpdateProfile();
  const [form, setForm] = useState(null);

  useEffect(() => {
    setForm({
      name: me.name ?? "", job_title: me.job_title ?? "", whatsapp: me.whatsapp ?? "",
      notify_email: me.notify_email, notify_whatsapp: me.notify_whatsapp,
    });
  }, [me]);

  if (!form) return null;
  const phone = normalisePhone(form.whatsapp);
  const phoneInvalid = form.whatsapp.trim() !== "" && !phone;
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  async function save(e) {
    e.preventDefault();
    if (phoneInvalid) return;
    try {
      await update.mutateAsync({
        name: form.name.trim(),
        job_title: form.job_title.trim() || null,
        whatsapp: phone, // stored normalised so alerts can use it as-is
        notify_email: form.notify_email,
        notify_whatsapp: form.notify_whatsapp && Boolean(phone),
      });
      toast("Profile saved");
    } catch {
      // shown as a toast
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <Card className="p-5">
        <form onSubmit={save} className="space-y-5">
          <div className="flex items-center gap-3">
            <Avatar name={form.name || me.name} src={me.avatar_url} size={48} />
            <div className="min-w-0">
              <p className="truncate font-semibold">{form.name || me.name}</p>
              <p className="truncate text-sm text-muted">{me.email} · {me.role === "admin" ? "Admin" : "Member"}</p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name">
              <Input value={form.name} onChange={set("name")} required />
            </Field>
            <Field label="Job title">
              <Input value={form.job_title} onChange={set("job_title")} placeholder="e.g. Designer" />
            </Field>
          </div>

          <fieldset className="space-y-3 border-t border-line pt-5">
            <legend className="mb-1 text-sm font-semibold">Alerts</legend>
            <p className="text-sm text-muted">
              Madre tells you when you're assigned a task, when a task in a project you lead is blocked,
              and each morning about anything overdue or due soon.
            </p>
            <Toggle checked={form.notify_email} onChange={set("notify_email")} label="Email" hint={`Sent to ${me.email}`} />
            <Toggle
              checked={form.notify_whatsapp && Boolean(phone)}
              onChange={set("notify_whatsapp")}
              disabled={!phone}
              label="WhatsApp"
              hint={phone ? `Sent to ${formatPhone(phone)}` : "Add your WhatsApp number below to turn this on."}
            />
            <Field
              label="WhatsApp number"
              hint="Include the country code, or start with 0 for a Nigerian number."
              error={phoneInvalid ? "That doesn't look like a phone number." : null}
            >
              <Input type="tel" inputMode="tel" value={form.whatsapp} onChange={set("whatsapp")} placeholder="0803 123 4567" className="sm:max-w-xs" />
            </Field>
          </fieldset>

          <div className="flex justify-end border-t border-line pt-4">
            <Button type="submit" loading={update.isPending} disabled={phoneInvalid}>Save profile</Button>
          </div>
        </form>
      </Card>

      <PasswordCard />
    </div>
  );
}

function Toggle({ checked, onChange, disabled, label, hint }) {
  return (
    <label className={`flex items-start gap-3 ${disabled ? "opacity-60" : "cursor-pointer"}`}>
      <input type="checkbox" checked={checked} onChange={onChange} disabled={disabled} className="peer sr-only" />
      <span
        aria-hidden="true"
        className="relative mt-0.5 h-5 w-9 shrink-0 rounded-full bg-line transition peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent after:absolute after:top-0.5 after:left-0.5 after:size-4 after:rounded-full after:bg-white after:shadow after:transition peer-checked:after:translate-x-4"
      />
      <span>
        <span className="block font-medium">{label}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
    </label>
  );
}

function PasswordCard() {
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
    setPassword("");
    setConfirm("");
    toast("Password changed");
  }

  return (
    <Card className="p-5">
      <h2 className="font-semibold">Change password</h2>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="New password">
            <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Field label="Confirm new password">
            <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
        </div>
        <ErrorText error={error} />
        <div className="flex justify-end">
          <Button type="submit" variant="secondary" loading={busy} disabled={!password}>Change password</Button>
        </div>
      </form>
    </Card>
  );
}
