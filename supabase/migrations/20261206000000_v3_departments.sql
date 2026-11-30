-- V3: departments. A workspace can group its people into departments (Creative, Media Planning…), each
-- with a colour, an optional lead and description. Everyone can see them; admins manage them and decide
-- who belongs where (one department per person). Additive and safe to re-run.

create table if not exists public.departments (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null default public.my_workspace_id() references public.workspaces(id) on delete cascade,
  name         text not null check (char_length(trim(name)) between 1 and 60),
  color        text not null default '#6366f1' check (color ~* '^#[0-9a-f]{6}$'),
  description  text,
  lead_id      uuid references public.members(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index if not exists departments_workspace_name_key on public.departments (workspace_id, lower(name));

drop trigger if exists set_updated_at on public.departments;
create trigger set_updated_at before update on public.departments for each row execute function public.set_updated_at();

alter table public.departments enable row level security;
drop policy if exists "workspace read" on public.departments;
drop policy if exists "admin insert" on public.departments;
drop policy if exists "admin update" on public.departments;
drop policy if exists "admin delete" on public.departments;
create policy "workspace read" on public.departments for select using (workspace_id = public.my_workspace_id());
create policy "admin insert" on public.departments for insert with check (workspace_id = public.my_workspace_id() and public.is_admin());
create policy "admin update" on public.departments for update
  using (workspace_id = public.my_workspace_id() and public.is_admin()) with check (workspace_id = public.my_workspace_id());
create policy "admin delete" on public.departments for delete using (workspace_id = public.my_workspace_id() and public.is_admin());

-- Which department a person is in (deleting a department leaves its people unassigned).
alter table public.members add column if not exists department_id uuid references public.departments(id) on delete set null;

-- Members can only update their own row, so admins place people through this function.
create or replace function public.set_member_department(p_member uuid, p_department uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only admins can change departments'; end if;
  if p_department is not null and not exists (
    select 1 from departments where id = p_department and workspace_id = public.my_workspace_id()
  ) then raise exception 'Department not found'; end if;
  update members set department_id = p_department where id = p_member and workspace_id = public.my_workspace_id();
  if not found then raise exception 'Member not found'; end if;
end;
$$;

revoke execute on function public.set_member_department(uuid, uuid) from public, anon;
grant execute on function public.set_member_department(uuid, uuid) to authenticated, service_role;
grant select, insert, update, delete on public.departments to authenticated;
grant all on public.departments to service_role;
