// The focus timer the island keeps (Pane sample). One session per member at a time, saved in
// focus_sessions so it survives a reload or a switch of device. Until the V3 phase-2 migration
// is applied it runs in this browser only (same behaviour, nothing shared).
import { useEffect, useState, useSyncExternalStore } from "react";
import { supabase } from "./supabase.js";
import { toast } from "../components/toast.jsx";

const LOCAL = "madre-focus";
const LOCAL_LOG = "madre-focus-log"; // { "YYYY-MM-DD": seconds } in local mode

const IDLE = { status: "idle", id: null, total: 0, endsAt: 0, remaining: 0, taskId: null, taskTitle: null };
let state = { ...IDLE, todaySeconds: 0, loaded: false };
let mode = "db"; // "db" | "local"
let memberId = null;
const listeners = new Set();

const emit = () => listeners.forEach((fn) => fn());
const set = (patch) => { state = { ...state, ...patch }; emit(); if (mode === "local") saveLocal(); };
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

export function remainingSeconds(s = state) {
  if (s.status === "running") return Math.max(0, (s.endsAt - Date.now()) / 1000);
  if (s.status === "paused") return s.remaining;
  return 0;
}

/** Focused time so far today, including the session in progress. */
export function focusedTodaySeconds(s = state) {
  const live = s.status === "idle" ? 0 : s.total - remainingSeconds(s);
  return s.todaySeconds + Math.max(0, live);
}

// ── local mode (before the migration) ──
function saveLocal() {
  try { localStorage.setItem(LOCAL, JSON.stringify({ status: state.status, total: state.total, endsAt: state.endsAt, remaining: state.remaining })); } catch {}
}
function readLocal() {
  try {
    const s = JSON.parse(localStorage.getItem(LOCAL) || "null");
    const log = JSON.parse(localStorage.getItem(LOCAL_LOG) || "{}");
    return { ...(s && s.status ? s : IDLE), id: null, todaySeconds: log[dayKey()] || 0 };
  } catch { return { ...IDLE, todaySeconds: 0 }; }
}
function logLocal(seconds) {
  try {
    const log = JSON.parse(localStorage.getItem(LOCAL_LOG) || "{}");
    log[dayKey()] = (log[dayKey()] || 0) + seconds;
    localStorage.setItem(LOCAL_LOG, JSON.stringify(log));
  } catch {}
}

const isMissingTable = (error) => /focus_sessions|does not exist|schema cache/i.test(error?.message ?? "");

function fromRow(row) {
  if (!row) return { ...IDLE };
  return {
    status: row.status, id: row.id, total: row.total_seconds,
    endsAt: row.ends_at ? Date.parse(row.ends_at) : 0, remaining: row.remaining_seconds ?? 0,
    taskId: row.task_id ?? null, taskTitle: state.taskId === row.task_id ? state.taskTitle : null,
  };
}

/** Loads the member's session and today's total. Safe to call again (e.g. when the tab regains focus). */
export async function loadFocus(id) {
  memberId = id;
  if (mode === "local") { state = { ...readLocal(), loaded: true }; emit(); return checkExpired(); }
  const [active, done] = await Promise.all([
    supabase.from("focus_sessions").select("*").eq("member_id", id).neq("status", "done").maybeSingle(),
    supabase.from("focus_sessions").select("focused_seconds").eq("member_id", id).eq("status", "done").gte("started_at", startOfToday().toISOString()),
  ]);
  if (active.error && isMissingTable(active.error)) {
    mode = "local";
    state = { ...readLocal(), loaded: true }; emit();
    return checkExpired();
  }
  if (active.error || done.error) return; // keep what we have; the next load retries
  state = { ...fromRow(active.data), todaySeconds: (done.data ?? []).reduce((a, r) => a + r.focused_seconds, 0), loaded: true };
  emit();
  return checkExpired();
}

// A session that ran out while the app was closed counts as completed.
function checkExpired() {
  if (state.status === "running" && remainingSeconds() <= 0) return endFocus(true, { quiet: true });
}

async function write(patch) {
  if (mode === "local" || !state.id) return;
  const { error } = await supabase.from("focus_sessions").update(patch).eq("id", state.id);
  if (error) toast(`Couldn't save focus: ${error.message}`, "error");
}

/** Starts a session. With a task ({ id, title }), its time is logged on that task when it ends. */
export async function startFocus(minutes, task = null) {
  if (state.status !== "idle") return;
  const total = Math.round(minutes * 60);
  const endsAt = Date.now() + total * 1000;
  set({ status: "running", id: null, total, endsAt, remaining: total, taskId: task?.id ?? null, taskTitle: task?.title ?? null });
  toast(task ? `Focus started on “${task.title}” — notifications are held` : "Focus started — notifications are held", "focus");
  if (mode === "local") return;
  const row = { member_id: memberId, total_seconds: total, ends_at: new Date(endsAt).toISOString(), status: "running" };
  let { data, error } = await supabase.from("focus_sessions").insert(task ? { ...row, task_id: task.id } : row).select().single();
  // Before the time-tracking update there's no task link: focus anyway, without logging.
  if (error && task && /task_id/.test(error.message)) {
    ({ data, error } = await supabase.from("focus_sessions").insert(row).select().single());
    set({ taskId: null, taskTitle: null });
  }
  if (error) {
    if (isMissingTable(error)) { mode = "local"; saveLocal(); return; }
    // Another device already has a session running: adopt that one.
    if (error.code === "23505") return loadFocus(memberId);
    toast(`Couldn't start focus: ${error.message}`, "error");
    set({ ...IDLE });
    return;
  }
  set({ id: data.id });
}

export function togglePause() {
  if (state.status === "running") {
    const remaining = Math.round(remainingSeconds());
    set({ status: "paused", remaining });
    write({ status: "paused", remaining_seconds: remaining, ends_at: null });
  } else if (state.status === "paused") {
    const endsAt = Date.now() + state.remaining * 1000;
    set({ status: "running", endsAt });
    write({ status: "running", ends_at: new Date(endsAt).toISOString(), remaining_seconds: null });
  }
}

export function addMinutes(min) {
  if (state.status === "idle") return;
  const extra = min * 60;
  if (state.status === "running") {
    const endsAt = state.endsAt + extra * 1000;
    set({ endsAt, total: state.total + extra });
    write({ ends_at: new Date(endsAt).toISOString(), total_seconds: state.total });
  } else {
    set({ remaining: state.remaining + extra, total: state.total + extra });
    write({ remaining_seconds: state.remaining, total_seconds: state.total });
  }
}

export async function endFocus(completed = false, { quiet = false, breakMinutes } = {}) {
  if (state.status === "idle") return;
  const focused = Math.max(0, Math.round(completed ? state.total : state.total - remainingSeconds()));
  const id = state.id;
  const onTask = state.taskId && focused >= 60 ? state.taskTitle ?? "the task" : null;
  set({ ...IDLE, todaySeconds: state.todaySeconds + focused });
  if (mode === "local") logLocal(focused);
  else if (id) {
    const { error } = await supabase.from("focus_sessions")
      .update({ status: "done", focused_seconds: focused, ended_at: new Date().toISOString(), ends_at: null, remaining_seconds: null })
      .eq("id", id);
    if (error) toast(`Couldn't save focus: ${error.message}`, "error");
  }
  if (!quiet) {
    const mins = Math.round(focused / 60);
    const logged = onTask ? ` · ${mins} min logged on “${onTask}”` : "";
    toast(completed ? `Session complete${logged} — take ${breakMinutes ?? breakGetter()} min` : `Focus ended · ${mins} min${onTask ? ` logged on “${onTask}”` : " logged"}`);
    if (onTask) timeListeners.forEach((fn) => fn());
  }
  releaseHeldAlerts();
}

// Alerts that arrived during focus were held by the server; ask it to send them now.
async function releaseHeldAlerts() {
  if (mode === "local") return;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    await fetch("/api/alerts", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ type: "release" }),
    });
  } catch { /* the next session end retries */ }
}

// Completes a running session when its time is up, even if no timer is on screen.
setInterval(() => {
  if (state.status === "running" && remainingSeconds() <= 0) endFocus(true);
}, 1000);

// Screens showing logged time refresh when a focus session on a task ends.
const timeListeners = new Set();
export const onFocusTimeLogged = (fn) => { timeListeners.add(fn); return () => timeListeners.delete(fn); };

// The break length lives in the appearance settings; the shell wires it in.
let breakGetter = () => 5;
export const setBreakGetter = (fn) => { breakGetter = fn; };

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const getFocusStatus = () => state.status;

export function useFocus() {
  return useSyncExternalStore(subscribe, () => state);
}

/** Re-renders every second while a session is running (for countdowns). */
export function useTick(active) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setN((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [active]);
}

export const mmss = (s) => {
  s = Math.max(0, Math.ceil(s));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};
