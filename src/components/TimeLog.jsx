// Time on a task: logged vs estimate, who logged what, a quick "Log time" form and "Focus on this task"
// (a focus session whose time is logged here when it ends).
import { useState } from "react";
import { useAuth } from "../auth/AuthProvider.jsx";
import { Avatar, Button } from "./ui.jsx";
import { CloseIcon, PlayIcon, TimerIcon } from "./icons.jsx";
import { toast } from "./toast.jsx";
import { formatMinutes, parseDuration } from "../lib/constants.js";
import { formatDate } from "../lib/format.js";
import { getAppearance } from "../lib/appearance.js";
import { startFocus, useFocus } from "../lib/focus.js";
import { useDeleteTimeEntry, useLogTime, useTimeEntries } from "../lib/queries.js";

const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

export function TimeLog({ task, members, estimate }) {
  const { me, isAdmin } = useAuth();
  const entries = useTimeEntries(task.id);
  const log = useLogTime();
  const remove = useDeleteTimeEntry();
  const focus = useFocus();
  const [duration, setDuration] = useState("");
  const [day, setDay] = useState(todayIso);
  const [note, setNote] = useState("");
  if (entries.data === null) return null; // before the time-tracking update

  const list = entries.data ?? [];
  const logged = list.reduce((sum, e) => sum + e.minutes, 0);
  const minutes = parseDuration(duration);
  const bad = duration.trim() !== "" && !minutes;
  const tooLong = minutes > 1440;
  const over = estimate && logged > estimate;
  const byId = new Map(members.map((m) => [m.id, m]));
  const focusingHere = focus.status !== "idle" && focus.taskId === task.id;

  async function submit(e) {
    e.preventDefault();
    if (!minutes || tooLong) return;
    try {
      await log.mutateAsync({ taskId: task.id, minutes, spentOn: day, note: note.trim() });
      toast(`${formatMinutes(minutes)} logged`);
      setDuration(""); setNote("");
    } catch (err) {
      toast(`Couldn't log time: ${err.message}`, "error");
    }
  }

  return (
    <section className="mt-5 border-t border-line pt-4" aria-label="Time">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <h3 className="text-sm font-semibold">Time</h3>
        <span className={`text-xs ${over ? "text-danger" : "text-muted"}`}>
          {formatMinutes(logged)} logged{estimate ? ` of ${formatMinutes(estimate)}` : ""}{over ? ` · ${formatMinutes(logged - estimate)} over` : ""}
        </span>
        {estimate > 0 && (
          <span className="h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-surface-2">
            <span className={`block h-full rounded-full ${over ? "bg-danger" : "bg-accent"}`} style={{ width: `${Math.min(100, (logged / estimate) * 100)}%` }} />
          </span>
        )}
        <Button
          size="sm" variant="secondary" className="ml-auto"
          disabled={focus.status !== "idle"}
          title={focusingHere ? "Focusing on this task now" : focus.status !== "idle" ? "A focus session is already running" : "Its time is logged here when it ends"}
          onClick={() => startFocus(getAppearance().session, { id: task.id, title: task.title })}
        >
          <PlayIcon className="size-3.5" />{focusingHere ? "Focusing…" : "Focus on this task"}
        </Button>
      </div>

      {list.length > 0 && (
        <ul className="mb-2 divide-y divide-line rounded-lg border border-line">
          {list.map((e) => {
            const who = byId.get(e.member_id);
            const canRemove = e.member_id === me.id || isAdmin;
            return (
              <li key={e.id} className="group flex items-center gap-2 px-2.5 py-1.5 text-sm">
                <Avatar name={who?.name ?? "?"} src={who?.avatar_url} size={22} />
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{e.member_id === me.id ? "You" : who?.name.split(" ")[0] ?? "Someone"}</span>
                  <span className="text-muted"> · {formatDate(e.spent_on)}</span>
                  {e.source === "focus" && <span className="text-muted" title="From a focus session"> · <TimerIcon className="inline size-3.5 align-[-2px]" /> focus</span>}
                  {e.note && <span className="text-muted"> · {e.note}</span>}
                </span>
                <span className="shrink-0 font-medium tabular-nums">{formatMinutes(e.minutes)}</span>
                {canRemove && (
                  <button
                    type="button"
                    onClick={() => remove.mutate(e.id, { onError: (err) => toast(`Couldn't remove: ${err.message}`, "error") })}
                    aria-label={`Remove ${formatMinutes(e.minutes)} logged by ${who?.name ?? "someone"} on ${formatDate(e.spent_on)}`}
                    className="rounded p-0.5 text-faint opacity-0 transition hover:text-danger focus:opacity-100 group-hover:opacity-100"
                  >
                    <CloseIcon className="size-3.5" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <form onSubmit={submit} className="flex flex-wrap items-start gap-2">
        <div className="w-28">
          <input
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
            placeholder="1h 30m"
            aria-label="Time spent"
            aria-invalid={bad || tooLong}
            className="p-input h-9"
          />
        </div>
        <input type="date" value={day} max={todayIso()} onChange={(e) => setDay(e.target.value || todayIso())} aria-label="Day" className="p-input h-9 w-40" />
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="What you did (optional)" aria-label="Note" className="p-input h-9 min-w-40 flex-1" />
        <Button type="submit" size="sm" variant="secondary" loading={log.isPending} disabled={!minutes || tooLong}>Log time</Button>
        {(bad || tooLong) && (
          <p className="w-full text-xs text-danger">{tooLong ? "That's more than a day. Log each day separately." : "Try 45m, 1h 30m or 1:30."}</p>
        )}
      </form>
    </section>
  );
}
