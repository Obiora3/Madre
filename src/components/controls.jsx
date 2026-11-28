// Interactive controls: dropdowns, coloured status pills, assignee and date pickers, modals.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Avatar, Button } from "./ui.jsx";
import { CheckIcon, CloseIcon, UserIcon } from "./icons.jsx";
import { dueInfo, dueToneClass } from "../lib/format.js";

const cx = (...parts) => parts.filter(Boolean).join(" ");

/**
 * A button that opens a floating menu. The menu is portalled and fixed-positioned,
 * so it is never clipped by scrolling tables or boards. `children` may be a function
 * receiving `close`.
 */
export function Dropdown({ button, buttonClassName, label, width = 190, disabled, children }) {
  const [pos, setPos] = useState(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const close = () => setPos(null);

  function toggle(e) {
    e.stopPropagation();
    if (pos) return close();
    const r = buttonRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom;
    const openUp = spaceBelow < 280 && r.top > spaceBelow;
    const minWidth = Math.max(width, r.width);
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - minWidth - 8)),
      minWidth,
      ...(openUp ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
    });
  }

  useEffect(() => {
    if (!pos) return;
    const onScroll = (e) => { if (!menuRef.current?.contains(e.target)) close(); };
    const onKey = (e) => e.key === "Escape" && close();
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [pos]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        disabled={disabled}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={Boolean(pos)}
        className={buttonClassName}
      >
        {button}
      </button>
      {pos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-40" onClick={(e) => { e.stopPropagation(); close(); }} />
            <div
              ref={menuRef}
              role="menu"
              style={{ position: "fixed", ...pos }}
              onClick={(e) => e.stopPropagation()}
              className="z-50 max-h-72 overflow-y-auto rounded-lg border border-line bg-surface p-1.5 shadow-xl"
            >
              {typeof children === "function" ? children(close) : children}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

export function Pill({ option, className }) {
  return (
    <span
      style={{ background: option.color }}
      className={cx("inline-flex h-7 items-center justify-center whitespace-nowrap rounded-md px-2.5 text-xs font-medium text-white", className)}
    >
      {option.label}
    </span>
  );
}

/** A coloured pill that opens a menu of the other options (monday.com-style status cell). */
export function PillSelect({ options, value, onChange, label, className }) {
  const current = options.find((o) => o.id === value) ?? options[0];
  return (
    <Dropdown
      label={`${label}: ${current.label}`}
      width={160}
      buttonClassName={cx("block w-full rounded-md transition hover:brightness-110", className)}
      button={<Pill option={current} className="w-full" />}
    >
      {(close) => (
        <div className="space-y-1">
          {options.map((o) => (
            <button
              key={o.id}
              role="menuitemradio"
              aria-checked={o.id === value}
              onClick={() => { close(); if (o.id !== value) onChange(o.id); }}
              className="block w-full rounded-md hover:brightness-110"
            >
              <Pill option={o} className={cx("w-full", o.id === value && "ring-2 ring-ink/30 ring-offset-1 ring-offset-surface")} />
            </button>
          ))}
        </div>
      )}
    </Dropdown>
  );
}

/** Avatar button that opens a list of workspace members. */
export function MemberSelect({ members, value, onChange, label = "Assignee", showName = false }) {
  const current = members.find((m) => m.id === value);
  return (
    <Dropdown
      label={`${label}: ${current?.name ?? "Unassigned"}`}
      width={220}
      buttonClassName="flex max-w-full items-center gap-2 rounded-md p-1 hover:bg-surface-2"
      button={
        <>
          {current ? (
            <Avatar name={current.name} src={current.avatar_url} size={26} />
          ) : (
            <span className="inline-flex size-[26px] items-center justify-center rounded-full border border-dashed border-faint text-faint">
              <UserIcon className="size-3.5" />
            </span>
          )}
          {showName && <span className={cx("truncate", !current && "text-muted")}>{current?.name ?? "Unassigned"}</span>}
        </>
      }
    >
      {(close) => (
        <>
          {[{ id: null, name: "Unassigned" }, ...members].map((m) => (
            <button
              key={m.id ?? "none"}
              role="menuitemradio"
              aria-checked={m.id === (value ?? null)}
              onClick={() => { close(); if (m.id !== (value ?? null)) onChange(m.id); }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-surface-2"
            >
              {m.id ? (
                <Avatar name={m.name} src={m.avatar_url} size={22} />
              ) : (
                <span className="inline-flex size-[22px] items-center justify-center rounded-full border border-dashed border-faint text-faint">
                  <UserIcon className="size-3" />
                </span>
              )}
              <span className="min-w-0 flex-1 truncate">{m.name}</span>
              {m.id === (value ?? null) && <CheckIcon className="size-4 text-accent" />}
            </button>
          ))}
        </>
      )}
    </Dropdown>
  );
}

/** Shows a due date ("Tomorrow", "3 days overdue") and opens the native date picker on click. */
export function DateButton({ value, onChange, done = false, label = "Due date", placeholder = "Set date" }) {
  const inputRef = useRef(null);
  const info = dueInfo(value, done);

  function open() {
    try { inputRef.current.showPicker(); } catch { inputRef.current.focus(); }
  }

  return (
    <span className="group relative inline-flex items-center">
      <button type="button" onClick={open} aria-label={`${label}: ${info?.text ?? "none"}`} className="rounded-md px-1.5 py-1 text-left hover:bg-surface-2">
        {info ? <span className={dueToneClass[info.tone]}>{info.text}</span> : <span className="text-faint">{placeholder}</span>}
      </button>
      {value && (
        <button
          type="button"
          onClick={() => onChange(null)}
          aria-label={`Clear ${label.toLowerCase()}`}
          className="hidden rounded p-0.5 text-faint hover:text-ink group-hover:inline-flex"
        >
          <CloseIcon className="size-3.5" />
        </button>
      )}
      <input
        ref={inputRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
        className="pointer-events-none absolute bottom-0 left-0 h-0 w-0 opacity-0"
      />
    </span>
  );
}

export function Modal({ open, onClose, title, children, footer, size = "md" }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx(
          "relative flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-surface shadow-2xl sm:rounded-2xl",
          size === "lg" ? "sm:max-w-2xl" : "sm:max-w-lg",
        )}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <h2 className="font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink">
            <CloseIcon />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title, children, confirmLabel = "Delete", busy }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="danger" onClick={onConfirm} loading={busy}>{confirmLabel}</Button>
        </>
      }
    >
      <p className="text-muted">{children}</p>
    </Modal>
  );
}

/** Small icon-button tab switcher, e.g. Table / Board / Timeline. */
export function ViewSwitcher({ views, value, onChange }) {
  return (
    <div role="tablist" className="inline-flex rounded-lg border border-line bg-surface p-0.5">
      {views.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          role="tab"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={cx(
            "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium",
            value === id ? "bg-accent-soft text-accent" : "text-muted hover:text-ink",
          )}
        >
          <Icon className="size-4" />
          <span className="hidden sm:inline">{label}</span>
        </button>
      ))}
    </div>
  );
}

export function ProgressBar({ done, total }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2" title={`${done} of ${total} tasks done`}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
      </div>
      <span className="w-9 text-right text-xs tabular-nums text-muted">{pct}%</span>
    </div>
  );
}
