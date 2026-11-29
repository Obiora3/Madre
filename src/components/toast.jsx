// Tiny toast notifications: call toast("Saved") from anywhere, render <Toaster /> once.
// toast(message, tone, { undo }) adds an Undo button (shown a little longer).
import { useSyncExternalStore } from "react";

let toasts = [];
let nextId = 1;
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());
const remove = (id) => { toasts = toasts.filter((t) => t.id !== id); emit(); };

export function toast(message, tone = "info", { undo } = {}) {
  const id = nextId++;
  toasts = [...toasts.slice(-2), { id, message, tone, undo }];
  emit();
  setTimeout(() => remove(id), tone === "error" ? 6000 : undo ? 5000 : 3000);
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function Toaster() {
  const list = useSyncExternalStore(subscribe, () => toasts);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex flex-col items-center gap-2 px-4">
      {list.map((t) => (
        <div
          key={t.id}
          role={t.tone === "error" ? "alert" : "status"}
          className={`pointer-events-auto flex max-w-md items-center gap-3 rounded-lg px-4 py-2.5 text-sm shadow-lg ${
            t.tone === "error" ? "bg-danger text-white" : "border border-line bg-surface text-ink-strong"
          }`}
        >
          <span>{t.message}</span>
          {t.undo && (
            <button
              onClick={() => { remove(t.id); t.undo(); }}
              className="-my-1 rounded-md px-2 py-1 font-semibold text-accent hover:bg-surface-2"
            >
              Undo
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
