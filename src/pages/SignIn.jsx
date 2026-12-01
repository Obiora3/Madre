import { useState } from "react";
import { supabase } from "../lib/supabase.js";
import { Button, Card, ErrorText, Field, Input, Logo } from "../components/ui.jsx";
import { INVITE_PROBLEMS } from "../lib/invite.js";

const copy = {
  signin: { title: "Sign in to Madre", button: "Sign in" },
  signup: { title: "Create your account", button: "Create account" },
  forgot: { title: "Reset your password", button: "Send reset link" },
};

export function AuthShell({ children }) {
  return (
    <div className="flex min-h-full items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        <Card className="p-6 shadow-sm">{children}</Card>
      </div>
    </div>
  );
}

export function SignIn({ invite }) {
  const pending = invite?.preview?.status === "pending" ? invite.preview : null;
  const [mode, setMode] = useState(invite?.token ? "signup" : "signin");
  const [form, setForm] = useState({ name: "", email: pending?.email ?? "", password: "" });
  // The preview arrives after the first render: fill in the invited email once it does.
  const [filled, setFilled] = useState(Boolean(pending));
  if (pending && !filled) {
    setFilled(true);
    setForm((f) => (f.email ? f : { ...f, email: pending.email }));
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const switchMode = (next) => { setMode(next); setError(null); setNotice(null); };

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const email = form.email.trim();
    let result;
    if (mode === "signin") {
      result = await supabase.auth.signInWithPassword({ email, password: form.password });
    } else if (mode === "signup") {
      result = await supabase.auth.signUp({
        email,
        password: form.password,
        options: { data: { name: form.name.trim() }, emailRedirectTo: invite?.token ? `${window.location.origin}/?invite=${invite.token}` : window.location.origin },
      });
      if (!result.error && !result.data.session) setNotice("Check your inbox to confirm your email, then sign in.");
    } else {
      result = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
      if (!result.error) setNotice("If that email has an account, a reset link is on its way.");
    }
    setError(result.error);
    setBusy(false);
  }

  return (
    <AuthShell>
      {invite?.token && <InviteBanner invite={invite} />}
      <h1 className="mb-5 text-lg font-semibold">{copy[mode].title}</h1>
      <form onSubmit={submit} className="space-y-4">
        {mode === "signup" && (
          <Field label="Full name">
            <Input value={form.name} onChange={set("name")} autoComplete="name" required />
          </Field>
        )}
        <Field label="Email">
          <Input type="email" value={form.email} onChange={set("email")} autoComplete="email" required />
        </Field>
        {mode !== "forgot" && (
          <Field label="Password" hint={mode === "signup" ? "At least 8 characters." : undefined}>
            <Input
              type="password"
              value={form.password}
              onChange={set("password")}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              minLength={mode === "signup" ? 8 : undefined}
              required
            />
          </Field>
        )}
        <ErrorText error={error} />
        {notice && <p className="rounded-lg bg-accent-soft px-3 py-2 text-sm text-accent">{notice}</p>}
        <Button type="submit" className="w-full" loading={busy}>{copy[mode].button}</Button>
      </form>

      <div className="mt-5 space-y-2 text-center text-sm text-muted">
        {mode === "signin" && (
          <>
            <button className="hover:text-ink" onClick={() => switchMode("forgot")}>Forgot password?</button>
            <p>
              {invite?.token ? "First time here?" : "New to Madre?"}{" "}
              <button className="font-medium text-accent" onClick={() => switchMode("signup")}>Create an account</button>
            </p>
          </>
        )}
        {mode === "signup" && invite?.token && (
          <p>
            Already have an account?{" "}
            <button className="font-medium text-accent" onClick={() => switchMode("signin")}>Sign in</button>
          </p>
        )}
        {mode !== "signin" && !(mode === "signup" && invite?.token) && (
          <button className="font-medium text-accent" onClick={() => switchMode("signin")}>Back to sign in</button>
        )}
      </div>
    </AuthShell>
  );
}

function InviteBanner({ invite }) {
  const p = invite.preview;
  if (invite.loading) return <div className="mb-5 h-14 animate-pulse rounded-lg bg-surface-2" />;
  if (!p) return <p className="mb-5 rounded-lg bg-surface-2 px-3 py-2 text-sm text-muted">This invite link isn't valid. Check you copied all of it.</p>;
  if (p.status !== "pending") return <p className="mb-5 rounded-lg bg-surface-2 px-3 py-2 text-sm text-muted">{INVITE_PROBLEMS[p.status]}</p>;
  return (
    <div className="mb-5 rounded-lg bg-accent-soft px-3 py-2.5 text-sm">
      <p className="font-medium text-ink">{p.inviter_name ?? "Your team"} invited you to join {p.workspace_name}</p>
      <p className="mt-0.5 text-muted">Use <span className="font-medium text-ink">{p.email}</span> and you'll join as {p.role === "admin" ? "an admin" : "a member"}.</p>
    </div>
  );
}

export function ResetPassword({ onDone }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) setError(error);
    else onDone();
  }

  return (
    <AuthShell>
      <h1 className="mb-5 text-lg font-semibold">Choose a new password</h1>
      <form onSubmit={submit} className="space-y-4">
        <Field label="New password" hint="At least 8 characters.">
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} autoComplete="new-password" required />
        </Field>
        <ErrorText error={error} />
        <Button type="submit" className="w-full" loading={busy}>Save password</Button>
      </form>
    </AuthShell>
  );
}
