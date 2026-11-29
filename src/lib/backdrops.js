// Board backdrops: painted scenes (CSS only, nothing downloaded). Each project gets a stable
// one from its id; anyone can pick another from the board's menu (remembered in this browser).
import { useSyncExternalStore } from "react";

export const BACKDROPS = {
  sunset: {
    label: "Sunset city",
    css: "linear-gradient(180deg, rgba(0,0,0,0) 55%, rgba(20,10,4,.55) 100%), radial-gradient(120% 70% at 50% 100%, #3a1a08 0%, transparent 60%), linear-gradient(180deg, #e8a24a 0%, #c86b2a 38%, #7a3a17 70%, #2e160a 100%)",
  },
  ocean: {
    label: "Ocean",
    css: "radial-gradient(90% 60% at 30% 10%, #6cc3e8 0%, transparent 60%), linear-gradient(180deg, #2a7fb8 0%, #145a8a 45%, #0b2f4f 100%)",
  },
  forest: {
    label: "Forest",
    css: "radial-gradient(80% 60% at 70% 0%, #9bd27a 0%, transparent 55%), linear-gradient(180deg, #3d7a45 0%, #24502c 50%, #0f2515 100%)",
  },
  dusk: {
    label: "Dusk",
    css: "radial-gradient(70% 50% at 80% 15%, #f28fb1 0%, transparent 60%), linear-gradient(180deg, #5b3a8c 0%, #3a2766 45%, #161029 100%)",
  },
  aurora: {
    label: "Aurora",
    css: "radial-gradient(60% 45% at 25% 25%, #3fe0b0aa 0%, transparent 70%), radial-gradient(60% 50% at 80% 30%, #6a7bff99 0%, transparent 70%), linear-gradient(180deg, #0f2a3d 0%, #0a1726 100%)",
  },
  desert: {
    label: "Desert",
    css: "radial-gradient(90% 50% at 50% 100%, #b8743d 0%, transparent 70%), linear-gradient(180deg, #f3c98b 0%, #e0a15f 45%, #9b5a2b 100%)",
  },
  slate: {
    label: "Slate",
    css: "linear-gradient(160deg, #3b4752 0%, #232a31 60%, #171b20 100%)",
  },
  berry: {
    label: "Berry",
    css: "radial-gradient(70% 60% at 20% 10%, #ff7aa8 0%, transparent 60%), linear-gradient(160deg, #a23b72 0%, #5e1f4a 55%, #2a0d22 100%)",
  },
};

const KEYS = Object.keys(BACKDROPS);
const STORE = "madre-backdrops";

function read() {
  try { return JSON.parse(localStorage.getItem(STORE) || "{}"); } catch { return {}; }
}
let chosen = read();
const listeners = new Set();

/** The backdrop id for a project: the one picked here, else a stable one from its id. */
export function backdropFor(projectId = "") {
  if (chosen[projectId] && BACKDROPS[chosen[projectId]]) return chosen[projectId];
  let h = 0;
  for (const ch of String(projectId)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return KEYS[h % KEYS.length];
}

export function setBackdrop(projectId, id) {
  chosen = { ...chosen, [projectId]: id };
  try { localStorage.setItem(STORE, JSON.stringify(chosen)); } catch {}
  listeners.forEach((fn) => fn());
}

/** Style object for an element with the .backdrop class. Re-renders when a backdrop is picked. */
export function useBackdrop(projectId) {
  useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, () => chosen);
  const id = backdropFor(projectId);
  return { id, style: { "--backdrop": BACKDROPS[id].css } };
}
