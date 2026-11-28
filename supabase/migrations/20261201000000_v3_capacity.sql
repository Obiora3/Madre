-- Madre V3, phase 3: weekly capacity per member for the Team page and Insights workload
-- (the Pane sample shows open task hours against 32h). Additive only.
alter table public.members
  add column if not exists capacity_hours integer not null default 32
  check (capacity_hours between 0 and 80);

-- Members can already update their own row; admins also set capacity for teammates.
create or replace function public.set_member_capacity(p_member uuid, p_hours integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only admins can set capacity'; end if;
  if p_hours < 0 or p_hours > 80 then raise exception 'Capacity must be between 0 and 80 hours'; end if;
  update members set capacity_hours = p_hours
  where id = p_member and workspace_id = public.my_workspace_id();
  if not found then raise exception 'Member not found'; end if;
end;
$$;

revoke execute on function public.set_member_capacity(uuid, integer) from public, anon;
grant execute on function public.set_member_capacity(uuid, integer) to authenticated, service_role;
