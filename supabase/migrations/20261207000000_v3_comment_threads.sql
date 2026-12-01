-- V3: richer comments. @mentions, one level of replies, emoji reactions and file attachments.
-- Mentioned people, the author of the comment being replied to and the task's assignee hear about it in
-- the bell (from activity) and by email (sent by /api/alerts). Additive and safe to re-run.

-- ── comments: replies, mentions, attachments ────────────────────────────────
alter table public.comments add column if not exists parent_id uuid references public.comments(id) on delete cascade;
alter table public.comments add column if not exists mentions uuid[] not null default '{}';
-- [{ path, name, size, type }] in the project-files bucket, under <workspace>/<project>/comments/
alter table public.comments add column if not exists attachments jsonb not null default '[]'::jsonb;
alter table public.comments add column if not exists edited_at timestamptz;
create index if not exists comments_parent_idx on public.comments (parent_id);

-- A reply must belong to the same project, and replies don't nest (a reply's parent is a top-level comment).
create or replace function public.check_comment_parent()
returns trigger language plpgsql security definer set search_path = public as $$
declare p record;
begin
  if new.parent_id is null then return new; end if;
  select project_id, task_id, parent_id into p from comments where id = new.parent_id;
  if not found or p.project_id <> new.project_id or p.task_id is distinct from new.task_id then
    raise exception 'Reply must be on the same task or project as its comment';
  end if;
  if p.parent_id is not null then raise exception 'Replies cannot be nested'; end if;
  return new;
end;
$$;
drop trigger if exists check_comment_parent on public.comments;
create trigger check_comment_parent before insert or update of parent_id on public.comments
  for each row execute function public.check_comment_parent();

-- Mentions only name people in the same workspace (silently drops anything else).
create or replace function public.clean_comment_mentions()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.mentions := coalesce((
    select array_agg(distinct m.id) from members m
    where m.id = any(new.mentions) and m.workspace_id = new.workspace_id and m.id is distinct from new.author_id
  ), '{}');
  if tg_op = 'UPDATE' and (new.body is distinct from old.body) then new.edited_at := now(); end if;
  return new;
end;
$$;
drop trigger if exists clean_comment_mentions on public.comments;
create trigger clean_comment_mentions before insert or update on public.comments
  for each row execute function public.clean_comment_mentions();

-- Activity for the bell: the comment row now says who was mentioned and whose comment it replies to.
create or replace function public.log_comment_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_reply_to uuid;
begin
  if new.parent_id is not null then select author_id into v_reply_to from comments where id = new.parent_id; end if;
  insert into activity (workspace_id, project_id, task_id, actor_id, kind, summary, meta)
  values (new.workspace_id, new.project_id, new.task_id, new.author_id, 'comment', 'commented',
          jsonb_build_object('comment_id', new.id, 'mentions', to_jsonb(new.mentions), 'reply_to', v_reply_to,
                             'snippet', left(new.body, 140)));
  return new;
end;
$$;

-- People added to a comment's mentions by an edit get their own bell entry.
create or replace function public.log_comment_mention_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_new uuid[];
begin
  select coalesce(array_agg(x), '{}') into v_new from unnest(new.mentions) x where not (x = any(old.mentions));
  if cardinality(v_new) > 0 then
    insert into activity (workspace_id, project_id, task_id, actor_id, kind, summary, meta)
    values (new.workspace_id, new.project_id, new.task_id, new.author_id, 'comment_mention', 'mentioned someone',
            jsonb_build_object('comment_id', new.id, 'mentions', to_jsonb(v_new), 'snippet', left(new.body, 140)));
  end if;
  return new;
end;
$$;
drop trigger if exists log_comment_mention_activity on public.comments;
create trigger log_comment_mention_activity after update of mentions on public.comments
  for each row execute function public.log_comment_mention_activity();

create or replace function public.remove_comment_activity()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from activity where kind in ('comment', 'comment_mention') and meta->>'comment_id' = old.id::text;
  return old;
end;
$$;

-- ── reactions ────────────────────────────────────────────────────────────────
create table if not exists public.comment_reactions (
  comment_id   uuid not null references public.comments(id) on delete cascade,
  member_id    uuid not null references public.members(id) on delete cascade,
  emoji        text not null check (char_length(emoji) between 1 and 16),
  workspace_id uuid not null default public.my_workspace_id() references public.workspaces(id) on delete cascade,
  project_id   uuid not null references public.projects(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (comment_id, member_id, emoji)
);
create index if not exists comment_reactions_project_idx on public.comment_reactions (project_id);

alter table public.comment_reactions enable row level security;
drop policy if exists "workspace read" on public.comment_reactions;
drop policy if exists "react as self" on public.comment_reactions;
drop policy if exists "remove own" on public.comment_reactions;
create policy "workspace read" on public.comment_reactions for select using (workspace_id = public.my_workspace_id());
create policy "react as self" on public.comment_reactions for insert with check (
  workspace_id = public.my_workspace_id() and member_id = auth.uid()
  and exists (select 1 from public.comments c where c.id = comment_id and c.workspace_id = public.my_workspace_id() and c.project_id = comment_reactions.project_id)
);
create policy "remove own" on public.comment_reactions for delete using (member_id = auth.uid());
grant select, insert, delete on public.comment_reactions to authenticated;
grant all on public.comment_reactions to service_role;

-- ── held alerts: comment emails wait for a focus session to end, like task alerts ──
alter table public.held_alerts drop constraint if exists held_alerts_type_check;
alter table public.held_alerts add constraint held_alerts_type_check
  check (type in ('assigned', 'blocked', 'meeting_invited', 'meeting_updated', 'meeting_cancelled', 'comment'));
alter table public.held_alerts drop constraint if exists held_alerts_target_check;
alter table public.held_alerts add constraint held_alerts_target_check
  check ((type like 'meeting_%' and event_id is not null) or (type = 'comment' and payload ? 'comment_id')
         or (type not like 'meeting_%' and type <> 'comment' and task_id is not null));
