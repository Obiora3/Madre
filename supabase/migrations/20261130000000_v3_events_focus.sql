-- Madre V3, phase 2: meetings (Home's Up next and meetings ring), focus sessions (the island's
-- timer, kept server-side so it survives a reload or a switch of device), and alerts held while
-- the recipient is in focus. Additive only: v2 keeps working against the same database.

-- ── events: meetings entered in Madre (Google Calendar sync can fill this later) ──
create table if not exists public.events (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null default public.my_workspace_id() references public.workspaces(id) on delete cascade,
  title         text not null,
  starts_at     timestamptz not null,
  duration_min  integer not null default 30 check (duration_min between 5 and 720),
  kind          text not null default 'Meeting',   -- shown under the title: "Video call", "Room 3"…
  link          text,                              -- Join opens this
  attendee_ids  uuid[] not null default '{}',
  created_by    uuid default auth.uid() references public.members(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists events_workspace_start_idx on public.events (workspace_id, starts_at);

alter table public.events enable row level security;
create policy "workspace read"   on public.events for select using (workspace_id = public.my_workspace_id());
create policy "workspace insert" on public.events for insert with check (workspace_id = public.my_workspace_id());
create policy "workspace update" on public.events for update using (workspace_id = public.my_workspace_id()) with check (workspace_id = public.my_workspace_id());
create policy "workspace delete" on public.events for delete using (workspace_id = public.my_workspace_id());

-- ── focus_sessions: one row per session; at most one running or paused per member ──
create table if not exists public.focus_sessions (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null default public.my_workspace_id() references public.workspaces(id) on delete cascade,
  member_id         uuid not null default auth.uid() references public.members(id) on delete cascade,
  status            text not null default 'running' check (status in ('running', 'paused', 'done')),
  total_seconds     integer not null check (total_seconds > 0),
  ends_at           timestamptz,          -- while running
  remaining_seconds integer,              -- while paused
  focused_seconds   integer not null default 0,  -- set when the session ends
  started_at        timestamptz not null default now(),
  ended_at          timestamptz
);
create unique index if not exists focus_sessions_one_active on public.focus_sessions (member_id) where status <> 'done';
create index if not exists focus_sessions_workspace_idx on public.focus_sessions (workspace_id, started_at desc);

alter table public.focus_sessions enable row level security;
-- Teammates can read sessions (Insights shows team focus hours); only the owner changes theirs.
create policy "workspace read" on public.focus_sessions for select using (workspace_id = public.my_workspace_id());
create policy "own insert" on public.focus_sessions for insert with check (member_id = auth.uid() and workspace_id = public.my_workspace_id());
create policy "own update" on public.focus_sessions for update using (member_id = auth.uid()) with check (member_id = auth.uid());
create policy "own delete" on public.focus_sessions for delete using (member_id = auth.uid());

-- ── held_alerts: instant alerts waiting for the recipient's focus session to end ──
-- Written and read only by the server (service role); no policies for app users.
create table if not exists public.held_alerts (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  recipient_id  uuid not null references public.members(id) on delete cascade,
  actor_id      uuid references public.members(id) on delete set null,
  type          text not null check (type in ('assigned', 'blocked')),
  task_id       uuid not null references public.tasks(id) on delete cascade,
  created_at    timestamptz not null default now(),
  unique (recipient_id, type, task_id)
);
alter table public.held_alerts enable row level security;

grant select, insert, update, delete on public.events, public.focus_sessions to authenticated;
grant all on public.events, public.focus_sessions, public.held_alerts to service_role;
