\set ON_ERROR_STOP on

create schema if not exists private;
create table public.conversations (
  id uuid primary key,
  type text not null,
  is_private boolean not null,
  e2e_mode text not null default 'off'
);

\echo 'Apply staged E2E group privacy invariant'
\i supabase/migrations/20261207020000_rim_e2e_group_privacy_invariant.sql

do $privacy_invariant$
declare
  rejected boolean := false;
begin
  begin
    insert into public.conversations(id,type,is_private,e2e_mode)
    values ('a1000000-0000-4000-8000-000000000001','group',false,'pending');
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'public pending E2E group creation was allowed'; end if;

  insert into public.conversations(id,type,is_private,e2e_mode)
  values ('a1000000-0000-4000-8000-000000000002','group',true,'pending');

  rejected := false;
  begin
    update public.conversations set is_private=false
    where id='a1000000-0000-4000-8000-000000000002';
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'pending E2E group could be made public'; end if;

  rejected := false;
  begin
    update public.conversations set type='direct'
    where id='a1000000-0000-4000-8000-000000000002';
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'pending E2E group could change conversation type'; end if;

  rejected := false;
  begin
    update public.conversations set e2e_mode='off',is_private=false
    where id='a1000000-0000-4000-8000-000000000002';
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'same-statement E2E downgrade plus public visibility was allowed'; end if;

  insert into public.conversations(id,type,is_private,e2e_mode)
  values ('a1000000-0000-4000-8000-000000000003','group',true,'required');

  rejected := false;
  begin
    update public.conversations set is_private=false
    where id='a1000000-0000-4000-8000-000000000003';
  exception when check_violation then rejected := true;
  end;
  if not rejected then raise exception 'required E2E group could be made public'; end if;

  -- A deliberate two-step opt-out is allowed: first disable E2E while still
  -- private, then the owner may change visibility in a separate operation.
  update public.conversations set e2e_mode='off'
  where id='a1000000-0000-4000-8000-000000000002';
  update public.conversations set is_private=false
  where id='a1000000-0000-4000-8000-000000000002';
  if not exists (
    select 1 from public.conversations
    where id='a1000000-0000-4000-8000-000000000002'
      and e2e_mode='off' and is_private=false
  ) then
    raise exception 'explicit two-step E2E opt-out did not complete';
  end if;

  insert into public.conversations(id,type,is_private,e2e_mode)
  values ('a1000000-0000-4000-8000-000000000004','group',false,'off');
end
$privacy_invariant$;

\echo 'E2E group privacy invariant integration assertions passed'
