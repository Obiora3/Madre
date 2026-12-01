// Shared UI kit, styled with the Pane design system (src/styles/pane.css).
// Every screen builds from these so styling lives in one place.

import { useState } from "react";
import { EyeIcon, EyeOffIcon } from "./icons.jsx";

export const cx = (...parts) => parts.filter(Boolean).join(" ");

const buttonVariants = {
  primary: "primary",
  secondary: "",
  ghost: "ghost",
  danger: "danger-solid",
};

export function Button({ variant = "primary", size = "md", className, loading, disabled, children, ...props }) {
  return (
    <button
      className={cx("btn", size === "sm" && "sm", buttonVariants[variant], className)}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Spinner className="size-4" />}
      {children}
    </button>
  );
}

export function Field({ label, hint, error, children }) {
  return (
    <label className="block space-y-1.5">
      {label && <span className="block text-[11px] font-medium text-muted">{label}</span>}
      {children}
      {hint && !error && <span className="block text-xs text-faint">{hint}</span>}
      {error && <span className="block text-xs text-danger">{error}</span>}
    </label>
  );
}

export function Input({ className, ...props }) {
  return <input className={cx("p-input", className)} {...props} />;
}

/** Password field with an eye button to show or hide what's typed. */
export function PasswordInput({ className, ...props }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <input {...props} type={shown ? "text" : "password"} className={cx("p-input pr-11", className)} />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        title={shown ? "Hide password" : "Show password"}
        className="absolute inset-y-0 right-1 my-auto flex size-9 items-center justify-center rounded-lg text-muted transition hover:text-ink focus-visible:text-ink"
      >
        {shown ? <EyeOffIcon className="size-[18px]" /> : <EyeIcon className="size-[18px]" />}
      </button>
    </span>
  );
}

export function Textarea({ className, ...props }) {
  return <textarea className={cx("p-input", className)} rows={3} {...props} />;
}

export function Select({ className, children, ...props }) {
  return (
    <select className={cx("p-input", className)} {...props}>
      {children}
    </select>
  );
}

/** A glass surface. No padding of its own, so v2 layouts that set their own keep working. */
export function Card({ className, children }) {
  return <div className={cx("glass rounded-[22px]", className)}>{children}</div>;
}

export function Spinner({ className = "size-5" }) {
  return (
    <svg className={cx("animate-spin", className)} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function FullPageSpinner() {
  return (
    <div className="flex h-full items-center justify-center text-muted">
      <Spinner className="size-6" />
    </div>
  );
}

export function ErrorText({ error }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">
      {error.message ?? String(error)}
    </p>
  );
}

export function EmptyState({ title, children, action }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[22px] border border-dashed border-[var(--border-2)] px-6 py-16 text-center">
      <p className="font-semibold">{title}</p>
      {children && <p className="mt-1 max-w-sm text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <div className="sub">{subtitle}</div>}
      </div>
      {actions && <div className="head-actions">{actions}</div>}
    </div>
  );
}

/** A small stat chip ("Open 31"). */
export function Stat({ label, value, accent }) {
  return (
    <div className="stat">
      <div className="k">{label}</div>
      <div className={cx("v", accent && "accent")}>{value}</div>
    </div>
  );
}

// Avatar colours: the sample's two-tone gradient, hue picked from the name so it is stable.
function hueFor(name) {
  return [...name].reduce((sum, ch) => sum + ch.charCodeAt(0) * 7, 0) % 360;
}

export function Avatar({ name = "?", src, size = 24, className }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
  const style = { width: size, height: size, fontSize: Math.max(8, Math.round(size * 0.38)) };
  if (src) return <img src={src} alt={name} title={name} style={style} className={cx("av", className)} />;
  const h = hueFor(name);
  return (
    <span
      title={name}
      style={{ ...style, background: `linear-gradient(140deg, hsl(${h} 70% 62%), hsl(${(h + 40) % 360} 65% 42%))` }}
      className={cx("av", className)}
    >
      {initials}
    </span>
  );
}

// The Madre mark: an "M" with three connected nodes. `mono` draws it in currentColor
// (used inside the accent-coloured logo tile in the sidebar).
export function Logo({ withWordmark = true, mono = false, className }) {
  return (
    <span className={cx("inline-flex items-center gap-2 text-brand", className)}>
      <svg viewBox="0 0 32 32" className={withWordmark ? "size-7" : "size-6"} aria-hidden="true">
        <path
          d="M5 25V10a4 4 0 0 1 6.9-2.8L16 12l4.1-4.8A4 4 0 0 1 27 10v15"
          fill="none"
          stroke="currentColor"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M10.5 19.5 16 24l5.5-4.5" fill="none" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.5" />
        <circle cx="10.5" cy="19.5" r="2.4" fill={mono ? "currentColor" : "#7c5cff"} />
        <circle cx="16" cy="24" r="2.4" fill={mono ? "currentColor" : "#f59e0b"} />
        <circle cx="21.5" cy="19.5" r="2.4" fill={mono ? "currentColor" : "#06b6d4"} />
      </svg>
      {withWordmark && <span className="text-lg font-bold tracking-tight">Madre</span>}
    </span>
  );
}
