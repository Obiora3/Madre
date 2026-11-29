-- Madre v2, "Now" improvements from the product analysis. Additive; safe to run once.
--  1. Safe deletes: only admins and the project owner can delete; deleting moves a project to a
--     30-day trash (restorable). Trashed projects and their tasks, comments and activity are hidden.
--  2. Checklists inside tasks.            3. @mentions on comments.
--  5. Blocked as a flag: a blocked task remembers its stage and why.
--  6. Archive finished projects.

-- ── columns ──────────────────────────────────────────────────────────────────
alter table public.projects
  add column if not exists deleted_at  timestamptz,
  add column if not exists deleted_by  uuid references public.members(id) on delete set null,
  add column if not exists archived_at timestamptz;

alter table public.tasks
  add column if not exists checklist      jsonb not null default '[]'::jsonb,
  add column if not exists blocked_from   text check (blocked_from in ('todo', 'in_progress', 'review')),
  add column if not exists blocked_reason text;

alter table public.comments
  add column if not exists mentions uuid[] not null default '{}';

create index if not exists projects_live_idx on public.projects (workspace_id) where deleted_at is null;

-- ── trashed projects disappear from every read ───────────────────────────────
-- Runs as its owner so it can see trashed rows (which the select policy below hides).
create or replace function public.is_project_live(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select deleted_at is null from projects where id = p), true);
$$;

drop policy if exists "workspace read" on public.projects;
create policy "workspace read" on public.projects
  for select using (workspace_id = public.my_workspace_id() and deleted_at is null);

drop policy if exists "workspace read" on public.tasks;
create policy "workspace read" on public.tasks
  for select using (workspace_id = public.my_workspace_id() and public.is_project_live(project_id));

drop policy if exists "workspace read" on public.comments;
create policy "workspace read" on public.comments
  for select using (workspace_id = public.my_workspace_id() and public.is_project_live(project_id));

drop policy if exists "workspace read" on public.activity;
create policy "workspace read" on public.activity
  for select using (workspace_id = public.my_workspace_id() and (project_id is null or public.is_project_live(project_id)));

-- Permanent deletion: admins and the project owner only (members use the trash).
drop policy if exists "workspace delete" on public.projects;
create policy "owner or admin delete" on public.projects
  for delete using (workspace_id = public.my_workspace_id() and (owner_id = auth.uid() or public.is_admin()));

-- ── trash ────────────────────────────────────────────────────────────────────
create or replace function public.trash_project(p uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v projects;
begin
  select * into v from projects where id = p and workspace_id = public.my_workspace_id() and deleted_at is null;
  if not found then raise exception 'Project not found'; end if;
  if v.owner_id is distinct from auth.uid() and not public.is_admin() then
    raise exception 'Only the project owner or an admin can delete this project';
  end if;
  update projects set deleted_at = now(), deleted_by = auth.uid() where id = p;
  insert into activity (workspace_id, project_id, actor_id, kind, summary)
  values (v.workspace_id, null, auth.uid(), 'project_trashed', 'moved "' || v.title || '" to the trash');
end;
$$;

create or replace function public.restore_project(p uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v projects;
begin
  select * into v from projects where id = p and workspace_id = public.my_workspace_id() and deleted_at is not null;
  if not found then raise exception 'Not in the trash'; end if;
  if v.owner_id is distinct from auth.uid() and v.deleted_by is distinct from auth.uid() and not public.is_admin() then
    raise exception 'Only the project owner, the person who deleted it or an admin can restore it';
  end if;
  update projects set deleted_at = null, deleted_by = null where id = p;
  insert into activity (workspace_id, project_id, actor_id, kind, summary)
  values (v.workspace_id, p, auth.uid(), 'project_restored', 'restored "' || v.title || '" from the trash');
end;
$$;

-- Deletes for good: one project now (owner/admin), or everything trashed over 30 days ago.
create or replace function public.purge_project(p uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v projects;
begin
  select * into v from projects where id = p and workspace_id = public.my_workspace_id() and deleted_at is not null;
  if not found then raise exception 'Not in the trash'; end if;
  if v.owner_id is distinct from auth.uid() and not public.is_admin() then
    raise exception 'Only the project owner or an admin can delete it for good';
  end if;
  delete from projects where id = p;
end;
$$;

create or replace function public.list_trash()
returns table (id uuid, title text, client_id uuid, owner_id uuid, deleted_at timestamptz, deleted_by uuid, task_count bigint)
language plpgsql security definer set search_path = public as $$
begin
  delete from projects old
  where old.workspace_id = public.my_workspace_id() and old.deleted_at < now() - interval '30 days';
  return query
    select pr.id, pr.title, pr.client_id, pr.owner_id, pr.deleted_at, pr.deleted_by,
           (select count(*) from tasks t where t.project_id = pr.id)
    from projects pr
    where pr.workspace_id = public.my_workspace_id() and pr.deleted_at is not null
    order by pr.deleted_at desc;
end;
$$;

revoke execute on function public.is_project_live(uuid), public.trash_project(uuid), public.restore_project(uuid),
  public.purge_project(uuid), public.list_trash() from public, anon;
grant execute on function public.is_project_live(uuid), public.trash_project(uuid), public.restore_project(uuid),
  public.purge_project(uuid), public.list_trash() to authenticated, service_role;
