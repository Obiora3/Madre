-- Step 3: activity for files, and tidy activity when a comment is deleted.

-- Files live in Storage, which has no database trigger we can hook, and members
-- cannot insert into activity directly, so the app calls this after each change.

create or replace function public.log_file_activity(p_project uuid, p_kind text, p_name text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_workspace uuid;
begin
  if p_kind not in ('file_uploaded', 'file_deleted') then raise exception 'Invalid kind'; end if;

  select workspace_id into v_workspace
  from projects where id = p_project and workspace_id = public.my_workspace_id();
  if v_workspace is null then raise exception 'Project not found'; end if;

  insert into activity (workspace_id, project_id, actor_id, kind, summary, meta)
  values (
    v_workspace, p_project, auth.uid(), p_kind,
    case p_kind when 'file_uploaded' then 'uploaded "' else 'deleted the file "' end || p_name || '"',
    jsonb_build_object('name', p_name)
  );
end;
$$;

revoke execute on function public.log_file_activity(uuid, text, text) from public, anon;
grant execute on function public.log_file_activity(uuid, text, text) to authenticated, service_role;

-- Comment activity now records which comment it was, so deleting a comment
-- also removes its "commented" entry from the feed and from reports.
create or replace function public.log_comment_activity()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into activity (workspace_id, project_id, task_id, actor_id, kind, summary, meta)
  values (new.workspace_id, new.project_id, new.task_id, new.author_id, 'comment', 'commented',
          jsonb_build_object('comment_id', new.id));
  return new;
end;
$$;

create or replace function public.remove_comment_activity()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from activity where kind = 'comment' and meta->>'comment_id' = old.id::text;
  return old;
end;
$$;

drop trigger if exists remove_comment_activity on public.comments;
create trigger remove_comment_activity after delete on public.comments
  for each row execute function public.remove_comment_activity();
