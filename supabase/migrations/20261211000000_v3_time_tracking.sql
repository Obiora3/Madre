-- V3: time estimates and time logged.
--
-- tasks.estimate_minutes: how long a task should take. Capacity on the Team page and Insights uses it
--   (tasks without one still count by priority, as before).
-- time_entries: time someone spent on a task, logged by hand or from a focus session.
-- focus_sessions.task_id: a focus session started from a task. When it ends, the database logs its
--   time on that task (once, at least 1 minute), so it works from any device.
-- Additive only: v2 shares this database and doesn't use any of it.

alter table public.tasks add column if not exists estimate_minutes integer
  check (estimate_minutes between 1 and 100000);
alter table public.focus_sessions add column if not exists task_id uuid references public.tasks(id) on delete set null;

create table if not exists public.time_entries (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null default public.my_workspace_id() references public.workspaces(id) on delete cascade,
  task_id          uuid not null references public.tasks(id) on delete cascade,
  project_id       uuid not null references public.projects(id) on delete cascade,
  member_id        uuid not null default auth.uid() references public.members(id) on delete cascade,
  minutes          integer not null check (minutes between 1 and 1440),
  spent_on         date not null default ((now() at time zone 'Africa/Lagos')::date),
  note             text check (char_length(note) <= 500),
  source           text not null default 'manual' check (source in ('manual', 'focus')),
  focus_session_id uuid unique references public.focus_sessions(id) on delete set null,
  created_at       timestamptz not null default now()
);
create index if not exists time_entries_task_idx on public.time_entries (task_id);
create index if not exists time_entries_project_idx on public.time_entries (project_id);
create index if not exists time_entries_workspace_day_idx on public.time_entries (workspace_id, spent_on desc);

-- The entry's project and workspace always come from its task.
create or replace function public.time_entry_from_task()
returns trigger language plpgsql security definer set search_path = public as $$
declare v tasks;
begin
  select * into v from tasks where id = new.task_id;
  if not found then raise exception 'Task not found'; end if;
  new.project_id := v.project_id;
  new.workspace_id := v.workspace_id;
  return new;
end;
$$;
drop trigger if exists time_entry_from_task on public.time_entries;
create trigger time_entry_from_task before insert or update of task_id on public.time_entries
  for each row execute function public.time_entry_from_task();

alter table public.time_entries enable row level security;
drop policy if exists "workspace read" on public.time_entries;
drop policy if exists "log own" on public.time_entries;
drop policy if exists "edit own or admin" on public.time_entries;
drop policy if exists "delete own or admin" on public.time_entries;
-- Entries on trashed tasks or projects are hidden with them.
create policy "workspace read" on public.time_entries for select
  using (workspace_id = public.my_workspace_id() and public.is_task_live(task_id));
create policy "log own" on public.time_entries for insert
  with check (member_id = auth.uid() and workspace_id = public.my_workspace_id());
create policy "edit own or admin" on public.time_entries for update
  using (workspace_id = public.my_workspace_id() and (member_id = auth.uid() or public.is_admin()))
  with check (workspace_id = public.my_workspace_id());
create policy "delete own or admin" on public.time_entries for delete
  using (workspace_id = public.my_workspace_id() and (member_id = auth.uid() or public.is_admin()));
grant select, insert, update, delete on public.time_entries to authenticated;
grant all on public.time_entries to service_role;

-- A finished focus session on a task becomes a time entry.
create or replace function public.log_focus_time()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'done' and old.status is distinct from 'done' and new.task_id is not null
     and new.focused_seconds >= 60
     and exists (select 1 from tasks where id = new.task_id) then
    insert into time_entries (task_id, project_id, workspace_id, member_id, minutes, spent_on, source, focus_session_id)
    select new.task_id, t.project_id, t.workspace_id, new.member_id, least(round(new.focused_seconds / 60.0)::int, 1440),
           (coalesce(new.ended_at, now()) at time zone 'Africa/Lagos')::date, 'focus', new.id
    from tasks t where t.id = new.task_id
    on conflict (focus_session_id) do nothing;
  end if;
  return null;
end;
$$;
drop trigger if exists log_focus_time on public.focus_sessions;
create trigger log_focus_time after update of status on public.focus_sessions
  for each row execute function public.log_focus_time();
revoke all on function public.log_focus_time(), public.time_entry_from_task() from public, anon, authenticated;

-- Realtime: other people's logs show up without a reload (ignored if the publication isn't set up).
do $$ begin
  alter publication supabase_realtime add table public.time_entries;
exception when others then null;
end $$;
