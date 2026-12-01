-- V3: email invites and a resettable join code.
--
-- An admin invites people by email. Each invite has a secret link token; opening the link and
-- signing in (or signing up) with the invited email adds the person to the workspace with the
-- role the admin chose. The token proves the person can read that inbox, so the email must match.
-- Admins can also reset the workspace join code if it gets shared too widely.

create table if not exists public.invites (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email        text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role         text not null default 'member' check (role in ('admin', 'member')),
  token        uuid not null unique default gen_random_uuid(),
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  invited_by   uuid references public.members(id) on delete set null,
  accepted_by  uuid references public.members(id) on delete set null,
  send_count   int not null default 0,
  last_sent_at timestamptz,
  expires_at   timestamptz not null default now() + interval '14 days',
  accepted_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists invites_workspace_idx on public.invites (workspace_id);
-- One open invite per email per workspace.
create unique index if not exists invites_one_pending on public.invites (workspace_id, lower(email)) where status = 'pending';

alter table public.invites enable row level security;
drop policy if exists "admins read invites" on public.invites;
drop policy if exists "admins revoke invites" on public.invites;
create policy "admins read invites" on public.invites for select
  using (workspace_id = public.my_workspace_id() and public.is_admin());
-- Admins may only revoke from the app; invites are created and sent by the server (/api/invites).
create policy "admins revoke invites" on public.invites for update
  using (workspace_id = public.my_workspace_id() and public.is_admin())
  with check (workspace_id = public.my_workspace_id() and status = 'revoked');
grant select, update on public.invites to authenticated;
grant all on public.invites to service_role;

-- What an invite link shows before anyone signs in (only to someone holding the token).
create or replace function public.invite_preview(p_token uuid)
returns table (workspace_name text, inviter_name text, email text, role text, status text)
language sql stable security definer set search_path = public as $$
  select w.name, m.name, i.email, i.role,
         case when i.status = 'pending' and i.expires_at < now() then 'expired' else i.status end
  from invites i
  join workspaces w on w.id = i.workspace_id
  left join members m on m.id = i.invited_by
  where i.token = p_token
$$;
revoke all on function public.invite_preview(uuid) from public;
grant execute on function public.invite_preview(uuid) to anon, authenticated;

-- Joins the signed-in user to the invite's workspace. Returns the workspace id.
create or replace function public.accept_invite(p_token uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_inv   invites%rowtype;
  v_email text;
  v_mine  uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into v_inv from invites where token = p_token for update;
  if not found then raise exception 'This invite link is not valid'; end if;

  select email into v_email from auth.users where id = auth.uid();
  v_mine := public.my_workspace_id();

  -- Already in: opening the link again is harmless.
  if v_mine = v_inv.workspace_id then
    if v_inv.status = 'pending' and lower(v_email) = lower(v_inv.email) then
      update invites set status = 'accepted', accepted_by = auth.uid(), accepted_at = now() where id = v_inv.id;
    end if;
    return v_mine;
  end if;

  if v_inv.status = 'revoked' then raise exception 'This invite was cancelled. Ask your admin for a new one'; end if;
  if v_inv.status = 'accepted' then raise exception 'This invite has already been used'; end if;
  if v_inv.expires_at < now() then raise exception 'This invite has expired. Ask your admin to send it again'; end if;
  if lower(v_email) <> lower(v_inv.email) then
    raise exception 'This invite is for %. Sign in with that email to accept it', v_inv.email;
  end if;
  if v_mine is not null then raise exception 'You already belong to another workspace'; end if;

  perform public.ensure_member();
  update members set workspace_id = v_inv.workspace_id, role = v_inv.role where id = auth.uid();
  update invites set status = 'accepted', accepted_by = auth.uid(), accepted_at = now() where id = v_inv.id;
  return v_inv.workspace_id;
end;
$$;
revoke all on function public.accept_invite(uuid) from public;
grant execute on function public.accept_invite(uuid) to authenticated;

-- Gives the workspace a new join code; the old one stops working at once.
create or replace function public.reset_join_code()
returns text language plpgsql security definer set search_path = public as $$
declare
  v_code text;
begin
  if not public.is_admin() then raise exception 'Only admins can reset the join code'; end if;
  loop
    v_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
    exit when not exists (select 1 from workspaces where join_code = v_code);
  end loop;
  update workspaces set join_code = v_code where id = public.my_workspace_id();
  return v_code;
end;
$$;
revoke all on function public.reset_join_code() from public;
grant execute on function public.reset_join_code() to authenticated;
