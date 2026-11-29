-- Fix: list_trash() failed with 'column reference "deleted_at" is ambiguous', because its
-- output columns (id, deleted_at, ...) share names with the projects table. Qualify every
-- column with a table alias. Safe to run more than once.
create or replace function public.list_trash()
returns table (id uuid, title text, client_id uuid, owner_id uuid, deleted_at timestamptz, deleted_by uuid, task_count bigint)
language plpgsql security definer set search_path = public as $$
begin
  -- Anything in the trash for more than 30 days is removed for good.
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

revoke execute on function public.list_trash() from public, anon;
grant execute on function public.list_trash() to authenticated, service_role;
