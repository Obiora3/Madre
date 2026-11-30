// Add or edit a meeting (feeds Home's Up next and the meetings ring).
import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthProvider.jsx";
import { Button, ErrorText, Field, Input, Select } from "./ui.jsx";
import { ConfirmDialog, Modal } from "./controls.jsx";
import { toast } from "./toast.jsx";
import { TrashIcon } from "./icons.jsx";
import { toISODate } from "../lib/format.js";
import { alertsForMeetingSave, notifyMeeting } from "../lib/alerts.js";
import { useDeleteEvent, useMembers, useSaveEvent } from "../lib/queries.js";

const pad = (n) => String(n).padStart(2, "0");
const KINDS = ["Video call", "Meeting", "Client call", "Room", "Workshop", "Focus block"];

function nextSlot() {
  const d = new Date(Date.now() + 30 * 60_000);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  return d;
}

export function EventDialog({ open, event, onClose }) {
  const { me } = useAuth();
  const members = useMembers();
  const save = useSaveEvent();
  const remove = useDeleteEvent();
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirming(false);
    const start = event ? new Date(event.starts_at) : nextSlot();
    setForm({
      title: event?.title ?? "",
      date: toISODate(start),
      time: `${pad(start.getHours())}:${pad(start.getMinutes())}`,
      duration_min: event?.duration_min ?? 30,
      kind: event?.kind ?? "Video call",
      link: event?.link ?? "",
      attendee_ids: event?.attendee_ids ?? [me.id],
    });
  }, [open, event, me.id]);

  if (!form) return null;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggleAttendee = (id) => setForm((f) => ({
    ...f, attendee_ids: f.attendee_ids.includes(id) ? f.attendee_ids.filter((x) => x !== id) : [...f.attendee_ids, id],
  }));

  async function submit(e) {
    e.preventDefault();
    setError(null);
    const [y, m, d] = form.date.split("-").map(Number);
    const [hh, mm] = form.time.split(":").map(Number);
    const fields = {
      title: form.title.trim(),
      starts_at: new Date(y, m - 1, d, hh, mm).toISOString(),
      duration_min: Number(form.duration_min),
      kind: form.kind,
      link: form.link.trim() || null,
      attendee_ids: form.attendee_ids,
    };
    try {
      const saved = await save.mutateAsync(event ? { id: event.id, ...fields } : fields);
      alertsForMeetingSave(event, saved); // invited people hear about it by email, WhatsApp and the bell
      const others = saved.attendee_ids.filter((id) => id !== me.id).length;
      toast(event ? "Meeting updated" : others ? `Meeting added · ${others} ${others === 1 ? "person" : "people"} invited` : "Meeting added");
      onClose();
    } catch (err) {
      setError(/does not exist|schema cache/i.test(err.message)
        ? new Error("Meetings need the V3 phase-2 database update (supabase/migrations/20261130000000_v3_events_focus.sql).")
        : err);
    }
  }

  return (
    <>
      <Modal
        open={open && !confirming}
        onClose={onClose}
        title={event ? "Edit meeting" : "New meeting"}
        footer={
          <>
            {event && (
              <Button variant="ghost" className="mr-auto text-danger" onClick={() => setConfirming(true)}><TrashIcon className="ic sm" />Delete</Button>
            )}
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" form="event-form" loading={save.isPending}>{event ? "Save" : "Add meeting"}</Button>
          </>
        }
      >
        <form id="event-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label="Title"><Input value={form.title} onChange={set("title")} required autoFocus placeholder="e.g. Client sync" /></Field></div>
          <Field label="Date"><Input type="date" value={form.date} onChange={set("date")} required /></Field>
          <Field label="Start"><Input type="time" value={form.time} onChange={set("time")} required /></Field>
          <Field label="Length">
            <Select value={form.duration_min} onChange={set("duration_min")}>
              {[15, 30, 45, 60, 90, 120].map((n) => <option key={n} value={n}>{n < 60 ? `${n} min` : n % 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n / 60} h`}</option>)}
            </Select>
          </Field>
          <Field label="Kind">
            <Select value={form.kind} onChange={set("kind")}>{KINDS.map((k) => <option key={k}>{k}</option>)}</Select>
          </Field>
          <div className="sm:col-span-2"><Field label="Join link" hint="Optional. Join opens it."><Input type="url" value={form.link} onChange={set("link")} placeholder="https://meet.google.com/…" /></Field></div>
          <div className="sm:col-span-2">
            <span className="mb-1.5 block text-[11px] font-medium text-muted">Who's coming</span>
            <div className="flex flex-wrap gap-2">
              {(members.data ?? []).map((m) => (
                <button
                  type="button"
                  key={m.id}
                  onClick={() => toggleAttendee(m.id)}
                  className={`fsel ${form.attendee_ids.includes(m.id) ? "on" : ""}`}
                  aria-pressed={form.attendee_ids.includes(m.id)}
                >
                  {m.id === me.id ? "You" : m.name}
                </button>
              ))}
            </div>
          </div>
          <div className="sm:col-span-2"><ErrorText error={error} /></div>
        </form>
      </Modal>
      <ConfirmDialog
        open={open && confirming}
        onClose={() => setConfirming(false)}
        busy={remove.isPending}
        title="Delete meeting?"
        onConfirm={async () => {
          try {
            // Tell the invited people first: once deleted, the server can't read the meeting any more.
            if ((event.attendee_ids ?? []).some((id) => id !== me.id)) await notifyMeeting("cancelled", event.id);
            await remove.mutateAsync(event.id);
            toast("Meeting deleted");
            onClose();
          } catch { setConfirming(false); }
        }}
      >
        “{event?.title}” will be removed for everyone invited, and they'll be told it's cancelled.
      </ConfirmDialog>
    </>
  );
}
