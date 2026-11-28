// The dynamic island from the Pane sample. Call toast("Saved") from anywhere; render <Toaster /> once.
// toast(message, tone, { undo }) — tone "error" shows red; `undo` adds an Undo button.
// Phase 2 adds the focus timer to the same island.
import { useEffect, useState, useSyncExternalStore } from "react";
import { CheckIcon, XCircleIcon } from "./icons.jsx";

let current = null; // one message at a time, like the sample: the newest wins
let nextId = 1;
let timer;
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());

export function toast(message, tone = "info", { undo } = {}) {
  clearTimeout(timer);
  current = { id: nextId++, message, tone, undo };
  emit();
  timer = setTimeout(() => { current = null; emit(); }, tone === "error" ? 6000 : undo ? 5000 : 3200);
}

function dismiss() {
  clearTimeout(timer);
  current = null;
  emit();
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function useViewportWidth() {
  const [w, setW] = useState(window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return w;
}

export function Toaster() {
  const t = useSyncExternalStore(subscribe, () => current);
  const vw = useViewportWidth();
  // The island grows to fit its message (same sizing rule as the sample).
  const width = t ? Math.min(vw - (vw <= 760 ? 150 : 120), 60 + t.message.length * 7.2 + (t.undo ? 70 : 0)) : 0;

  return (
    <div className="island-wrap" aria-live="polite">
      <div className={`island ${t ? "show" : ""}`} style={{ width, height: t ? 40 : 36 }} role={t?.tone === "error" ? "alert" : "status"}>
        {t && (
          <div className="island-inner">
            <span className="ii" style={{ background: t.tone === "error" ? "var(--red)" : "var(--green)" }}>
              {t.tone === "error" ? <XCircleIcon className="ic sm" /> : <CheckIcon className="ic sm" />}
            </span>
            <span>{t.message}</span>
            {t.undo && (
              <button className="undo" onClick={() => { const u = t.undo; dismiss(); u(); }}>Undo</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
