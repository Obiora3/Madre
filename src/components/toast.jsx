// The dynamic island from the Pane sample, rendered once by <Toaster />.
// - Messages: toast(message, tone, { undo }) from anywhere. tone "error" is red, "focus" shows the
//   moon; `undo` adds an Undo button. The newest message wins and shows over the timer.
// - Focus timer: a compact pill while a session runs; click it to expand (+5 min, pause, end).
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CheckIcon, MoonIcon, PlayIcon, XCircleIcon } from "./icons.jsx";
import { addMinutes, endFocus, mmss, remainingSeconds, togglePause, useFocus, useTick } from "../lib/focus.js";

let current = null;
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

const PauseGlyph = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" className="ic sm" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
);
const StopGlyph = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" className="ic sm" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5" /></svg>
);

function MiniRing({ size, focus }) {
  const r = size / 2 - 2.5;
  const L = 2 * Math.PI * r;
  const p = focus.total ? remainingSeconds(focus) / focus.total : 1;
  return (
    <svg className="ring-mini" width={size} height={size} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.15)" strokeWidth="3" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--orange)" strokeWidth="3" strokeLinecap="round" strokeDasharray={L} strokeDashoffset={L * (1 - p)} />
    </svg>
  );
}

export function Toaster() {
  const t = useSyncExternalStore(subscribe, () => current);
  const focus = useFocus();
  const vw = useViewportWidth();
  const [expanded, setExpanded] = useState(false);
  const ref = useRef(null);
  const active = focus.status !== "idle";
  useTick(active);

  useEffect(() => { if (!active) setExpanded(false); }, [active]);
  useEffect(() => {
    if (!expanded) return;
    const close = (e) => { if (!ref.current?.contains(e.target)) setExpanded(false); };
    const esc = (e) => e.key === "Escape" && setExpanded(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [expanded]);

  let content = null;
  let width = 0;
  let height = 36;
  const showExpanded = expanded && active && !t;

  if (t) {
    const icon = t.tone === "error"
      ? <span className="ii" style={{ background: "var(--red)" }}><XCircleIcon className="ic sm" /></span>
      : t.tone === "focus"
        ? <span className="ii" style={{ background: "#6d5dfc" }}><MoonIcon className="ic sm" /></span>
        : <span className="ii" style={{ background: "var(--green)" }}><CheckIcon className="ic sm" /></span>;
    content = (
      <div className="island-inner">
        {icon}
        <span>{t.message}</span>
        {t.undo && <button className="undo" onClick={() => { const u = t.undo; dismiss(); u(); }}>Undo</button>}
      </div>
    );
    width = Math.min(vw - (vw <= 760 ? 150 : 120), 60 + t.message.length * 7.2 + (t.undo ? 70 : 0));
    height = 40;
  } else if (showExpanded) {
    content = (
      <div className="exp">
        <div className="head">
          <MiniRing size={32} focus={focus} />
          <div><div className="lbl">Focus session</div><div className="ttl">{Math.round(focus.total / 60)}-minute block</div></div>
        </div>
        <div className="big">{mmss(remainingSeconds(focus))}</div>
        <div className="row">
          <button className="ib" onClick={() => addMinutes(5)}>+5 min</button>
          <button className="ib yellow" onClick={togglePause} aria-label={focus.status === "paused" ? "Resume" : "Pause"}>
            {focus.status === "paused" ? <PlayIcon className="ic sm" /> : <PauseGlyph />}
          </button>
          <button className="ib red" onClick={() => endFocus(false)} aria-label="End session"><StopGlyph /></button>
        </div>
      </div>
    );
    width = Math.min(vw - 24, 360);
    height = 140;
  } else if (active) {
    content = (
      <button className="island-inner compact" onClick={() => setExpanded(true)} aria-label="Show focus timer">
        <MiniRing size={18} focus={focus} />
        <span style={{ marginRight: "auto" }}>{focus.status === "paused" ? "Paused" : "Focus"}</span>
        <span className="time">{mmss(remainingSeconds(focus))}</span>
      </button>
    );
    width = 170;
  }

  return (
    <div className="island-wrap" aria-live="polite">
      <div
        ref={ref}
        className={`island ${content ? "show" : ""} ${showExpanded ? "expanded" : ""}`}
        style={{ width, height }}
        role={t?.tone === "error" ? "alert" : "status"}
      >
        {content}
      </div>
    </div>
  );
}
