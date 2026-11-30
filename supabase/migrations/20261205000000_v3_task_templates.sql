-- V3: task templates. A template is a named, reusable list of tasks that can be added to any project
-- in one go. items is an array of { title, priority, offset_days, description }: offset_days sets the
-- due date that many days after the start date chosen when the template is used (null = no due date).
-- Additive and safe to re-run.

create table if not exists public.task_templates (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null default public.my_workspace_id() references public.workspaces(id) on delete cascade,
  name         text not null check (char_length(trim(name)) between 1 and 80),
  description  text,
  items        jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  created_by   uuid default auth.uid() references public.members(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists task_templates_workspace_idx on public.task_templates (workspace_id, name);

drop trigger if exists set_updated_at on public.task_templates;
create trigger set_updated_at before update on public.task_templates for each row execute function public.set_updated_at();

alter table public.task_templates enable row level security;
-- Everyone in the workspace can see and use templates and make new ones;
-- the person who made a template, or an admin, can change or delete it.
drop policy if exists "workspace read" on public.task_templates;
drop policy if exists "workspace insert" on public.task_templates;
drop policy if exists "creator or admin update" on public.task_templates;
drop policy if exists "creator or admin delete" on public.task_templates;
create policy "workspace read" on public.task_templates for select using (workspace_id = public.my_workspace_id());
create policy "workspace insert" on public.task_templates for insert with check (workspace_id = public.my_workspace_id());
create policy "creator or admin update" on public.task_templates for update
  using (workspace_id = public.my_workspace_id() and (created_by = auth.uid() or public.is_admin()))
  with check (workspace_id = public.my_workspace_id());
create policy "creator or admin delete" on public.task_templates for delete
  using (workspace_id = public.my_workspace_id() and (created_by = auth.uid() or public.is_admin()));

grant select, insert, update, delete on public.task_templates to authenticated;
grant all on public.task_templates to service_role;
