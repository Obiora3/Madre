// Invite links: <app>/?invite=<token>. The token is kept in this browser until it's used, so it
// survives signing up, confirming the email and coming back.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase, unwrap } from "./supabase.js";

const KEY = "madre.invite";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function takeTokenFromUrl() {
  const url = new URL(window.location.href);
  const token = url.searchParams.get("invite");
  if (token && UUID.test(token)) {
    try { localStorage.setItem(KEY, token); } catch { /* private mode: keep it in memory only */ }
    url.searchParams.delete("invite");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    return token;
  }
  try {
    const saved = localStorage.getItem(KEY);
    return saved && UUID.test(saved) ? saved : null;
  } catch {
    return null;
  }
}

/** The invite this visitor arrived with (if any), what it's for, and a way to forget it. */
export function usePendingInvite() {
  const [token, setToken] = useState(takeTokenFromUrl);
  const preview = useQuery({
    queryKey: ["invite-preview", token],
    enabled: Boolean(token),
    staleTime: Infinity,
    retry: false,
    queryFn: async () => (await unwrap(supabase.rpc("invite_preview", { p_token: token })))?.[0] ?? null,
  });
  return {
    token,
    preview: preview.data ?? null,
    loading: Boolean(token) && preview.isPending,
    clear: () => {
      try { localStorage.removeItem(KEY); } catch { /* ignore */ }
      setToken(null);
    },
  };
}

export const INVITE_PROBLEMS = {
  expired: "This invite has expired. Ask your admin to send it again.",
  revoked: "This invite was cancelled. Ask your admin for a new one.",
  accepted: "This invite has already been used. Sign in to continue.",
};
