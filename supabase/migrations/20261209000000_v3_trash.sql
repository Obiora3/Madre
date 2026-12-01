-- V3: Trash. Deleting a project, task or client moves it to the Trash for 30 days instead of
-- erasing it. Trashed rows are hidden everywhere by row-level security (so every screen, search and
-- report skips them without extra code), and can be restored or deleted for good from Settings → Trash.
-- A project in the Trash takes its tasks, comments, files and activity out of sight with it.
-- The daily job (/api/cron/daily-reminders) deletes anything trashed more than 30 days ago.
--
-- Shared with v2 (same database): v2's "Now" update already added projects.deleted_at/deleted_by,
-- is_project_live(), trash_project(), restore_project(), purge_project() and list_trash(). This keeps
-- all of those working and uses the same project columns, so a project trashed in either version
-- shows in both Trash lists. V3 adds tasks and clients, and its own list_trash_items().
-- Project rules match v2: only the project owner or an admin can trash, restore or purge a project.

alter table public.projects add column if not exists deleted_at timestamptz;
alter table public.projects add column if not exists deleted_by uuid references public.members(id) on delete set null;
alter table public.tasks    add column if not exists deleted_at timestamptz;
alter table public.tasks    add column if not exists deleted_by uuid references public.members(id) on delete set null;
alter table public.clients  add column if not exists deleted_at timestamptz;
alter table public.clients  add column if not exists deleted_by uuid references public.members(id) on delete set null;

create index if not exists projects_trash_idx on public.projects (workspace_id, deleted_at) where deleted_at is not null;
create index if not exists tasks_trash_idx    on public.tasks    (workspace_id, deleted_at) where deleted_at is not null;
create index if not exists clients_trash_idx  on public.clients  (workspace_id, deleted_at) where deleted_at is not null;

-- ── is it live? (run as owner, so they can see trashed rows) ─────────────────
create or replace function public.is_project_live(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select deleted_at is null from projects where id = p), true);
$$;

-- A task is live when neither it nor its project is in the Trash.
create or replace function public.is_task_live(t uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select tk.deleted_at is null and pr.deleted_at is null
                   from tasks tk join projects pr on pr.id = tk.project_id where tk.id = t), true);
$$;

revoke execute on function public.is_project_live(uuid), public.is_task_live(uuid) from public, anon;
grant execute on function public.is_project_live(uuid), public.is_task_live(uuid) to authenticated, service_role;

-- ── hide trashed rows ────────────────────────────────────────────────────────
drop policy if exists "workspace read" on public.projects;
create policy "workspace read" on public.projects for select
  using (workspace_id = public.my_workspace_id() and deleted_at is null);

drop policy if exists "workspace read" on public.clients;
create policy "workspace read" on public.clients for select
  using (workspace_id = public.my_workspace_id() and deleted_at is null);

drop policy if exists "workspace read" on public.tasks;
create policy "workspace read" on public.tasks for select
  using (workspace_id = public.my_workspace_id() and deleted_at is null and public.is_project_live(project_id));

drop policy if exists "workspace read" on public.comments;
create policy "workspace read" on public.comments for select
  using (workspace_id = public.my_workspace_id() and public.is_project_live(project_id)
         and (task_id is null or public.is_task_live(task_id)));

drop policy if exists "workspace read" on public.activity;
create policy "workspace read" on public.activity for select
  using (workspace_id = public.my_workspace_id()
         and (project_id is null or public.is_project_live(project_id))
         and (task_id is null or public.is_task_live(task_id)));

-- Delete policies are left as they are: v2 still deletes tasks and clients directly, and its own
-- update limits deleting projects to the owner or an admin. V3 deletes through the Trash.

-- ── move to Trash / restore ──────────────────────────────────────────────────
create or replace function public.trash_item(p_kind text, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_ws uuid := public.my_workspace_id();
  v projects;
begin
  if v_ws is null then raise exception 'Not signed in'; end if;
  if p_kind = 'project' then
    select * into v from projects where id = p_id and workspace_id = v_ws and deleted_at is null;
    if not found then raise exception 'That project was not found, or is already in the Trash'; end if;
    if v.owner_id is distinct from auth.uid() and not public.is_admin() then
      raise exception 'Only the project owner or an admin can delete this project';
    end if;
    update projects set deleted_at = now(), deleted_by = auth.uid() where id = p_id;
    insert into activity (workspace_id, project_id, actor_id, kind, summary)
    values (v_ws, null, auth.uid(), 'project_trashed', 'moved "' || v.title || '" to the trash');
    return;
  elsif p_kind = 'task' then
    update tasks set deleted_at = now(), deleted_by = auth.uid() where id = p_id and workspace_id = v_ws and deleted_at is null;
  elsif p_kind = 'client' then
    update clients set deleted_at = now(), deleted_by = auth.uid() where id = p_id and workspace_id = v_ws and deleted_at is null;
  else
    raise exception 'Unknown item';
  end if;
  if not found then raise exception 'That item was not found, or is already in the Trash'; end if;
end;
$$;

create or replace function public.restore_trash_item(p_kind text, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_ws uuid := public.my_workspace_id();
  v projects;
  v_project record;
begin
  if v_ws is null then raise exception 'Not signed in'; end if;
  if p_kind = 'project' then
    select * into v from projects where id = p_id and workspace_id = v_ws and deleted_at is not null;
    if not found then raise exception 'That item is no longer in the Trash'; end if;
    if v.owner_id is distinct from auth.uid() and v.deleted_by is distinct from auth.uid() and not public.is_admin() then
      raise exception 'Only the project owner, the person who deleted it or an admin can restore it';
    end if;
    update projects set deleted_at = null, deleted_by = null where id = p_id;
    insert into activity (workspace_id, project_id, actor_id, kind, summary)
    values (v_ws, p_id, auth.uid(), 'project_restored', 'restored "' || v.title || '" from the trash');
    return;
  elsif p_kind = 'task' then
    select p.title, p.deleted_at into v_project from tasks t join projects p on p.id = t.project_id where t.id = p_id and t.workspace_id = v_ws;
    if v_project.deleted_at is not null then
      raise exception 'Its project "%" is in the Trash too. Restore the project first', v_project.title;
    end if;
    update tasks set deleted_at = null, deleted_by = null where id = p_id and workspace_id = v_ws and deleted_at is not null;
  elsif p_kind = 'client' then
    update clients set deleted_at = null, deleted_by = null where id = p_id and workspace_id = v_ws and deleted_at is not null;
  else
    raise exception 'Unknown item';
  end if;
  if not found then raise exception 'That item is no longer in the Trash'; end if;
end;
$$;

-- ── what's in the Trash ──────────────────────────────────────────────────────
-- Tasks inside a trashed project aren't listed separately: they come back with the project.
-- can_purge / can_restore say what the caller may do, so the page only offers those buttons.
create or replace function public.list_trash_items()
returns table (kind text, id uuid, title text, detail text, deleted_at timestamptz, deleted_by uuid,
               deleted_by_name text, item_count int, can_restore boolean, can_purge boolean)
language sql stable security definer set search_path = public as $$
  select 'project', p.id, p.title, c.name, p.deleted_at, p.deleted_by, m.name,
         (select count(*)::int from tasks t where t.project_id = p.id and t.deleted_at is null),
         public.is_admin() or p.owner_id = auth.uid() or p.deleted_by = auth.uid(),
         public.is_admin() or p.owner_id = auth.uid()
  from projects p
  left join clients c on c.id = p.client_id
  left join members m on m.id = p.deleted_by
  where p.workspace_id = public.my_workspace_id() and p.deleted_at is not null
  union all
  select 'task', t.id, t.title, p.title, t.deleted_at, t.deleted_by, m.name, null,
         true, public.is_admin() or t.deleted_by = auth.uid()
  from tasks t
  join projects p on p.id = t.project_id
  left join members m on m.id = t.deleted_by
  where t.workspace_id = public.my_workspace_id() and t.deleted_at is not null and p.deleted_at is null
  union all
  select 'client', c.id, c.name, null, c.deleted_at, c.deleted_by, m.name,
         (select count(*)::int from projects p where p.client_id = c.id and p.deleted_at is null),
         true, public.is_admin() or c.deleted_by = auth.uid()
  from clients c
  left join members m on m.id = c.deleted_by
  where c.workspace_id = public.my_workspace_id() and c.deleted_at is not null
  order by 5 desc
$$;

-- ── delete for good ──────────────────────────────────────────────────────────
-- Projects: owner or admin (as in v2). Tasks and clients: admin or whoever deleted it.
-- Returns the storage paths of comment attachments, so the caller can remove those files too
-- (a project's own files live in its folder, which the caller removes).
create or replace function public.purge_trash_item(p_kind text, p_id uuid)
returns text[] language plpgsql security definer set search_path = public as $$
declare
  v_ws uuid := public.my_workspace_id();
  v_by uuid;
  v_owner uuid;
  v_paths text[];
begin
  if v_ws is null then raise exception 'Not signed in'; end if;
  if p_kind = 'project' then
    select deleted_by, owner_id into v_by, v_owner from projects where id = p_id and workspace_id = v_ws and deleted_at is not null;
    if not found then raise exception 'That item is no longer in the Trash'; end if;
    if not public.is_admin() and v_owner is distinct from auth.uid() then
      raise exception 'Only the project owner or an admin can delete it for good';
    end if;
  elsif p_kind in ('task', 'client') then
    if p_kind = 'task' then
      select deleted_by into v_by from tasks where id = p_id and workspace_id = v_ws and deleted_at is not null;
    else
      select deleted_by into v_by from clients where id = p_id and workspace_id = v_ws and deleted_at is not null;
    end if;
    if not found then raise exception 'That item is no longer in the Trash'; end if;
    if not public.is_admin() and v_by is distinct from auth.uid() then
      raise exception 'Only an admin or the person who deleted it can delete it for good';
    end if;
  else
    raise exception 'Unknown item';
  end if;

  select coalesce(array_agg(a->>'path'), '{}') into v_paths
  from comments c, jsonb_array_elements(coalesce(c.attachments, '[]'::jsonb)) a
  where (p_kind = 'project' and c.project_id = p_id) or (p_kind = 'task' and c.task_id = p_id);

  if p_kind = 'project' then delete from projects where id = p_id;
  elsif p_kind = 'task' then delete from tasks where id = p_id;
  else delete from clients where id = p_id;
  end if;
  return v_paths;
end;
$$;

revoke all on function public.trash_item(text, uuid), public.restore_trash_item(text, uuid),
  public.list_trash_items(), public.purge_trash_item(text, uuid) from public, anon;
grant execute on function public.trash_item(text, uuid), public.restore_trash_item(text, uuid),
  public.list_trash_items(), public.purge_trash_item(text, uuid) to authenticated, service_role;
