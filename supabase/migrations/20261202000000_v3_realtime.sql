-- Madre V3, phase 4: live updates. Adds the shared tables to Supabase Realtime so teammates'
-- changes appear within a second. Row-level security still applies: each member only receives
-- rows from their own workspace. Safe to run twice.

do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['tasks', 'comments', 'events', 'focus_sessions', 'activity', 'projects'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null; -- already published
    end;
  end loop;
end $$;

-- Deletes carry the whole old row, so a deleted task or comment can be matched to its workspace.
alter table public.tasks    replica identity full;
alter table public.comments replica identity full;
alter table public.events   replica identity full;
