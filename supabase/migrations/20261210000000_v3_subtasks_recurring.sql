-- V3: subtasks and recurring tasks.
--
-- Subtasks use tasks.checklist ([{ id, text, done }]), the column v2's "Now" update added, so both
-- versions share the same steps. Added here too in case this database never had it.
--
-- Recurring: tasks.recurrence is how often a task repeats. When a repeating task is marked Done, the
-- database creates the next one (same project, assignee, priority, notes and steps, steps unticked)
-- with the next due date, and links it from next_task_id so it only happens once. This runs in the
-- database, so it works the same whichever app (v2 or V3) completes the task. If the task was done
-- late, the next due date skips ahead to today or later rather than landing in the past.

alter table public.tasks add column if not exists checklist jsonb not null default '[]'::jsonb;
alter table public.tasks add column if not exists recurrence text
  check (recurrence in ('daily', 'weekdays', 'weekly', 'biweekly', 'monthly', 'quarterly'));
alter table public.tasks add column if not exists next_task_id uuid references public.tasks(id) on delete set null;

-- The next date after d for a rule (month ends clamp: 31 Jan + 1 month = 28/29 Feb).
create or replace function public.next_due_date(d date, rule text)
returns date language plpgsql immutable as $$
declare n date;
begin
  case rule
    when 'daily'     then n := d + 1;
    when 'weekdays'  then
      n := d + 1;
      while extract(isodow from n) > 5 loop n := n + 1; end loop;
    when 'weekly'    then n := d + 7;
    when 'biweekly'  then n := d + 14;
    when 'monthly'   then n := (d + interval '1 month')::date;
    when 'quarterly' then n := (d + interval '3 months')::date;
    else n := null;
  end case;
  return n;
end;
$$;

create or replace function public.spawn_next_recurring_task()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_due date;
  v_id uuid;
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_guard int := 0;
begin
  if new.recurrence is null or new.next_task_id is not null or new.deleted_at is not null then return null; end if;
  if not (new.status = 'done' and old.status is distinct from 'done') then return null; end if;

  v_due := public.next_due_date(coalesce(new.due_date, v_today), new.recurrence);
  while v_due < v_today and v_guard < 1000 loop
    v_due := public.next_due_date(v_due, new.recurrence);
    v_guard := v_guard + 1;
  end loop;

  insert into tasks (workspace_id, project_id, assignee_id, title, description, status, priority, due_date,
                     position, created_by, recurrence, checklist)
  values (new.workspace_id, new.project_id, new.assignee_id, new.title, new.description, 'todo', new.priority, v_due,
          (select coalesce(max(position), 0) + 1 from tasks where project_id = new.project_id),
          coalesce(auth.uid(), new.created_by), new.recurrence,
          coalesce((select jsonb_agg(item || '{"done": false}'::jsonb) from jsonb_array_elements(new.checklist) item), '[]'::jsonb))
  returning id into v_id;

  update tasks set next_task_id = v_id where id = new.id;
  return null;
end;
$$;

drop trigger if exists spawn_next_recurring_task on public.tasks;
create trigger spawn_next_recurring_task after update of status on public.tasks
  for each row execute function public.spawn_next_recurring_task();

revoke all on function public.spawn_next_recurring_task() from public, anon, authenticated;
