-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

alter table public.conversations
  add column if not exists is_secret boolean not null default false;

alter table public.conversations
  drop constraint if exists conversations_secret_chat_guard;
alter table public.conversations
  add constraint conversations_secret_chat_guard
  check (is_secret = false or (type = 'direct' and e2e_mode = 'required'));

create or replace function private.rim_guard_secret_chat_mode()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
begin
  if new.is_secret is true and (new.type <> 'direct' or new.e2e_mode <> 'required') then
    raise exception 'secret_chat_requires_direct_e2e' using errcode='23514';
  end if;
  if new.type <> 'direct' and new.is_secret is true then
    raise exception 'secret_chat_must_be_direct' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function private.rim_guard_secret_chat_mode() from public, anon, authenticated;
drop trigger if exists rim_guard_secret_chat_mode on public.conversations;
create trigger rim_guard_secret_chat_mode
before insert or update of type, is_secret, e2e_mode on public.conversations
for each row execute function private.rim_guard_secret_chat_mode();

create or replace function public.rim_create_secret_direct_chat(p_other_user uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_user uuid := auth.uid();
  v_conversation uuid;
begin
  if v_user is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_other_user is null or p_other_user = v_user then raise exception 'invalid_secret_chat_peer' using errcode='22023'; end if;
  if not exists(select 1 from public.profiles where id=p_other_user) then raise exception 'user_not_found' using errcode='P0002'; end if;
  if exists(
    select 1 from public.user_blocks b
    where (b.blocker_id=v_user and b.blocked_id=p_other_user)
       or (b.blocker_id=p_other_user and b.blocked_id=v_user)
  ) then raise exception 'user_blocked' using errcode='42501'; end if;

  insert into public.conversations(type,created_by,title,is_private,is_secret,e2e_mode,e2e_epoch,e2e_protocol)
  values('direct',v_user,null,true,true,'required',1,'OPEN-E2EE-SP1')
  returning id into v_conversation;

  insert into public.conversation_members(conversation_id,user_id)
  values(v_conversation,v_user),(v_conversation,p_other_user)
  on conflict do nothing;

  return v_conversation;
end;
$$;
revoke all on function public.rim_create_secret_direct_chat(uuid) from public, anon;
grant execute on function public.rim_create_secret_direct_chat(uuid) to authenticated;

create or replace function public.rim_e2e_touch_conversation(p_conversation_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare v_user uuid := auth.uid(); v_count integer;
begin
  if v_user is null then raise exception 'authentication_required' using errcode='28000'; end if;
  update public.conversations c
    set last_message_at=now()
    where c.id=p_conversation_id
      and c.is_secret is true
      and c.e2e_mode='required'
      and exists(select 1 from public.conversation_members m where m.conversation_id=c.id and m.user_id=v_user);
  get diagnostics v_count = row_count;
  if v_count=0 then raise exception 'secret_conversation_access_denied' using errcode='42501'; end if;
  return true;
end;
$$;
revoke all on function public.rim_e2e_touch_conversation(uuid) from public, anon;
grant execute on function public.rim_e2e_touch_conversation(uuid) to authenticated;

create table if not exists public.rim_e2e_diagnostics (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  device_id smallint not null default 1 check(device_id between 1 and 5),
  event text not null check(event in ('runtime_start','runtime_ready','runtime_error','message_send','message_received','message_decrypt_error','device_register','relay_state')),
  status text not null check(status in ('ok','error','warning','connected','disconnected')),
  code text,
  latency_ms integer check(latency_ms is null or latency_ms between 0 and 600000),
  protocol text not null default 'OPEN-E2EE-SP1',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check(code is null or char_length(code)<=80),
  check(pg_column_size(metadata)<=4096)
);
create index if not exists rim_e2e_diagnostics_recent_idx on public.rim_e2e_diagnostics(created_at desc);
create index if not exists rim_e2e_diagnostics_user_recent_idx on public.rim_e2e_diagnostics(user_id,created_at desc);
alter table public.rim_e2e_diagnostics enable row level security;
revoke all on public.rim_e2e_diagnostics from anon, authenticated;
grant select, insert on public.rim_e2e_diagnostics to authenticated;
grant usage, select on sequence public.rim_e2e_diagnostics_id_seq to authenticated;
drop policy if exists rim_e2e_diagnostics_insert_self on public.rim_e2e_diagnostics;
create policy rim_e2e_diagnostics_insert_self on public.rim_e2e_diagnostics
for insert to authenticated with check(user_id=(select auth.uid()));
drop policy if exists rim_e2e_diagnostics_read_self on public.rim_e2e_diagnostics;
create policy rim_e2e_diagnostics_read_self on public.rim_e2e_diagnostics
for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists rim_e2e_diagnostics_read_superadmin on public.rim_e2e_diagnostics;
create policy rim_e2e_diagnostics_read_superadmin on public.rim_e2e_diagnostics
for select to authenticated using(exists(
  select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='superadmin'
));

comment on table public.rim_e2e_diagnostics is 'Temporary E2E health telemetry. No message content, ciphertext, tokens or private keys.';
comment on column public.conversations.is_secret is 'True only for explicitly created secret direct chats; these require E2E.';
