// Appearance settings from the Pane sample: theme, wallpaper, accent, glass, reduce transparency,
// plus the focus session/break lengths shown in Settings → Focus.
// Saved in this browser straight away (so the first paint is right) and on the member row
// (members.appearance) so the choice follows the person to other devices.
import { useSyncExternalStore } from "react";
import { supabase } from "./supabase.js";

const KEY = "madre-appearance";

export const ACCENTS = {
  blue: "#3b82f6", purple: "#8b5cf6", pink: "#ec4899", orange: "#ea580c", green: "#16a34a", graphite: "#6b7280",
};

export const WALLPAPERS = {
  ash: "radial-gradient(120% 80% at 70% 0%, #2a2d31 0%, #1c1e20 60%)",
  sand: "radial-gradient(100% 80% at 20% 10%, #3a2f22 0%, #221d18 55%, #1a1816 100%)",
  sage: "radial-gradient(100% 80% at 20% 10%, #263427 0%, #1b231c 55%, #171a17 100%)",
  aurora: "radial-gradient(60% 50% at 80% 10%, #3b4fd8aa, transparent 70%), radial-gradient(50% 50% at 10% 80%, #5b2bb5aa, transparent 70%), linear-gradient(160deg, #141a3a, #120f24)",
  smoke: "radial-gradient(40% 30% at 70% 30%, #ffffff22, transparent 70%), linear-gradient(130deg, #2b2b2e 0%, #121214 50%, #2a2a2d 100%)",
  tide: "radial-gradient(50% 50% at 15% 20%, #0ea5e9bb, transparent 70%), radial-gradient(50% 50% at 85% 30%, #14b8a6aa, transparent 70%), radial-gradient(60% 60% at 50% 100%, #6d28d9aa, transparent 70%), #0b1a2e",
  bloom: "radial-gradient(50% 50% at 20% 20%, #a855f7bb, transparent 70%), radial-gradient(50% 50% at 85% 40%, #ec4899aa, transparent 70%), radial-gradient(60% 60% at 40% 100%, #f97316aa, transparent 70%), #1d0f2b",
  ember: "radial-gradient(50% 50% at 20% 30%, #f97316bb, transparent 70%), radial-gradient(50% 50% at 80% 20%, #ef4444aa, transparent 70%), radial-gradient(60% 60% at 60% 100%, #f59e0b99, transparent 70%), #2a1208",
  grove: "radial-gradient(50% 50% at 20% 30%, #22c55eaa, transparent 70%), radial-gradient(50% 50% at 80% 30%, #14b8a6aa, transparent 70%), radial-gradient(60% 60% at 50% 100%, #65a30d88, transparent 70%), #0b2015",
  dusk: "radial-gradient(50% 50% at 25% 25%, #6366f188, transparent 70%), radial-gradient(60% 60% at 80% 80%, #a855f777, transparent 70%), #1a1830",
};

export const DEFAULT_APPEARANCE = {
  theme: "dark", wallpaper: "ash", accent: "blue", glass: "tinted", reduce: false, session: 25, brk: 5,
};

function clean(raw) {
  const a = { ...DEFAULT_APPEARANCE, ...(raw && typeof raw === "object" ? raw : {}) };
  if (!["light", "dark", "auto"].includes(a.theme)) a.theme = DEFAULT_APPEARANCE.theme;
  if (!WALLPAPERS[a.wallpaper]) a.wallpaper = DEFAULT_APPEARANCE.wallpaper;
  if (!ACCENTS[a.accent]) a.accent = DEFAULT_APPEARANCE.accent;
  if (!["clear", "tinted"].includes(a.glass)) a.glass = DEFAULT_APPEARANCE.glass;
  a.reduce = Boolean(a.reduce);
  a.session = Math.min(120, Math.max(5, Math.round(Number(a.session) || 25)));
  a.brk = Math.min(30, Math.max(1, Math.round(Number(a.brk) || 5)));
  return a;
}

function readLocal() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return clean(JSON.parse(saved));
    const legacy = localStorage.getItem("madre-theme"); // v2 stored only the theme
    if (legacy === "light" || legacy === "dark") return clean({ theme: legacy });
  } catch {}
  return clean();
}

let current = readLocal();
const listeners = new Set();
const mql = window.matchMedia("(prefers-color-scheme: light)");

export const effectiveTheme = (a = current) => (a.theme === "auto" ? (mql.matches ? "light" : "dark") : a.theme);

let shownWall = null;

// Gradients can't be transitioned, so a wallpaper change lays the old one on top and fades it out.
function crossFadeWall(next) {
  const old = shownWall;
  shownWall = next;
  if (!old || old === next || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const wall = document.querySelector(".wall");
  if (!wall) return;
  const veil = document.createElement("div");
  veil.className = "wall wall-fade";
  veil.style.background = old;
  wall.after(veil);
  setTimeout(() => { veil.style.opacity = "0"; }, 30);
  setTimeout(() => veil.remove(), 700);
}

export function applyAppearance(a = current) {
  const root = document.documentElement;
  root.classList.toggle("dark", effectiveTheme(a) === "dark");
  root.style.setProperty("--accent", ACCENTS[a.accent]);
  root.style.setProperty("--wall", WALLPAPERS[a.wallpaper]);
  crossFadeWall(WALLPAPERS[a.wallpaper]);
  document.body.classList.toggle("glass-clear", a.glass === "clear");
  document.body.classList.toggle("reduce", a.reduce);
}

mql.addEventListener?.("change", () => {
  if (current.theme === "auto") { applyAppearance(); listeners.forEach((fn) => fn()); }
});

function commit(next) {
  current = next;
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch {}
  applyAppearance();
  listeners.forEach((fn) => fn());
}

let saveTimer;
/** Change one or more settings. `memberId` saves them to the member row too. */
export function setAppearance(patch, memberId) {
  commit(clean({ ...current, ...patch }));
  if (!memberId) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    // Quietly ignored if the v3 migration (members.appearance) hasn't been applied yet:
    // the setting still holds in this browser.
    await supabase.from("members").update({ appearance: current }).eq("id", memberId);
  }, 400);
}

/** Adopt the settings saved on the member row (called once the member has loaded). */
export function syncFromMember(member) {
  const saved = member?.appearance;
  if (saved && typeof saved === "object" && Object.keys(saved).length) commit(clean(saved));
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const getAppearance = () => current;

/**
 * Measures the frame rate once, a few seconds after load, while the app is on screen. If frames
 * take longer than ~28 ms (under ~35 fps) the glass blur is what's costing it, so it switches to
 * low-power glass (solid surfaces) for this visit. The member's own settings are not changed.
 */
function probeFrameRate() {
  if (document.visibilityState !== "visible") {
    document.addEventListener("visibilitychange", probeFrameRate, { once: true });
    return;
  }
  const times = [];
  let last = performance.now();
  const step = (now) => {
    times.push(now - last);
    last = now;
    if (times.length < 60) return requestAnimationFrame(step);
    if (document.visibilityState !== "visible") return; // throttled in the background: measurement is meaningless
    const median = [...times].sort((a, b) => a - b)[30];
    document.body.classList.toggle("lowfx", median > 28);
  };
  requestAnimationFrame(step);
}
setTimeout(probeFrameRate, 3000);

export function useAppearance() {
  return useSyncExternalStore(subscribe, () => current);
}
