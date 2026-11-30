-- V3: meeting alerts can be held during a focus session, like task alerts.
-- held_alerts gains meeting types, an event id and a saved copy of the meeting (a cancelled meeting is
-- deleted, so the alert needs its details). Additive and safe to re-run. Until it is applied, meeting
-- alerts are simply sent straight away instead of being held.

alter table public.held_alerts drop constraint if exists held_alerts_type_check;
alter table public.held_alerts add constraint held_alerts_type_check
  check (type in ('assigned', 'blocked', 'meeting_invited', 'meeting_updated', 'meeting_cancelled'));

alter table public.held_alerts alter column task_id drop not null;
alter table public.held_alerts add column if not exists event_id uuid;   -- no foreign key: cancelled meetings are deleted
alter table public.held_alerts add column if not exists payload jsonb not null default '{}'::jsonb;

-- A task alert needs a task; a meeting alert needs a meeting.
alter table public.held_alerts drop constraint if exists held_alerts_target_check;
alter table public.held_alerts add constraint held_alerts_target_check
  check ((type like 'meeting_%' and event_id is not null) or (type not like 'meeting_%' and task_id is not null));

-- One held alert per person, kind and meeting (the API upserts on these columns).
alter table public.held_alerts drop constraint if exists held_alerts_recipient_type_event_key;
alter table public.held_alerts add constraint held_alerts_recipient_type_event_key unique (recipient_id, type, event_id);
