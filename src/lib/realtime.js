// Live updates (V3 phase 4): teammates' changes appear within about a second.
// Listens to Supabase Realtime for this workspace and refreshes the views each change touches.
// Changes are batched (250 ms), so a burst of moves causes one refresh. Without the phase-4
// migration no events arrive and the views keep refreshing on their usual timers.
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase.js";
import { loadFocus, onFocusTimeLogged } from "./focus.js";

const TASK_VIEWS = [["tasks"], ["my-tasks"], ["my-day"], ["completed"], ["projects"]];

export function useRealtime(workspaceId, memberId) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("connecting");

  // A focus session on a task logged time (by a database trigger): show it now, even offline from Realtime.
  useEffect(() => onFocusTimeLogged(() => queryClient.invalidateQueries({ queryKey: ["time"] })), [queryClient]);

  useEffect(() => {
    if (!workspaceId || !memberId) return undefined;
    const pending = new Set();
    let timer;
    const flush = () => {
      pending.forEach((k) => queryClient.invalidateQueries({ queryKey: JSON.parse(k) }));
      pending.clear();
    };
    const mark = (keys) => {
      keys.forEach((k) => pending.add(JSON.stringify(k)));
      clearTimeout(timer);
      timer = setTimeout(flush, 250);
    };
    const inWorkspace = `workspace_id=eq.${workspaceId}`;
    const on = (channel, table, keys, filter = inWorkspace, event = "*") =>
      channel.on("postgres_changes", { event, schema: "public", table, filter }, () => mark(keys));

    let channel = supabase.channel(`workspace-${workspaceId}`);
    channel = on(channel, "tasks", TASK_VIEWS);
    channel = on(channel, "comments", [["comments"], ["tasks"]]); // tasks carry comment counts
    channel = on(channel, "events", [["events"]]);
    channel = on(channel, "projects", [["projects"]]);
    channel = on(channel, "activity", [["activity"]], inWorkspace, "INSERT");
    channel = on(channel, "focus_sessions", [["team-focus"]]);
    channel = on(channel, "time_entries", [["time"]]);
    // My own session changed (e.g. started or ended on another device): reload the timer.
    channel = channel.on(
      "postgres_changes",
      { event: "*", schema: "public", table: "focus_sessions", filter: `member_id=eq.${memberId}` },
      () => loadFocus(memberId),
    );
    channel.subscribe((s) => setStatus(s === "SUBSCRIBED" ? "live" : s === "CLOSED" || s === "CHANNEL_ERROR" || s === "TIMED_OUT" ? "offline" : "connecting"));

    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [workspaceId, memberId, queryClient]);

  return status;
}
