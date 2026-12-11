\set ON_ERROR_STOP on
\i supabase/staged/financial-holds-v1.sql

set role authenticated;
do $hold_history$
declare
  hold_id uuid;
  borrower constant uuid:='00000000-0000-4000-8000-000000000002';
  other_user constant uuid:='00000000-0000-4000-8000-000000000003';
begin
  perform set_config('request.jwt.claim.sub',borrower::text,false);
  hold_id:=public.rim_finance_create_hold('QTE',100,'hold-history-test-01',now()+interval '1 day');
  if (select count(*) from public.rim_finance_my_holds() where public.rim_finance_my_holds.hold_id=hold_id and hold_status='active')<>1 then
    raise exception 'owner cannot read newly created hold';
  end if;
  if public.rim_finance_release_my_hold(hold_id) is distinct from true then
    raise exception 'owner could not release active hold';
  end if;
  if (select count(*) from public.rim_finance_my_holds() where public.rim_finance_my_holds.hold_id=hold_id and hold_status='released')<>1 then
    raise exception 'released hold state is not visible';
  end if;
  perform set_config('request.jwt.claim.sub',other_user::text,false);
  if public.rim_finance_release_my_hold(hold_id) is distinct from false then
    raise exception 'non-owner released another user hold';
  end if;
  if exists(select 1 from public.rim_finance_my_holds() where public.rim_finance_my_holds.hold_id=hold_id) then
    raise exception 'non-owner can read another user hold';
  end if;
end
$hold_history$;
reset role;

do $hold_history_acl$
begin
  if has_function_privilege('anon','public.rim_finance_my_holds()','execute') then
    raise exception 'anonymous hold history RPC execution is allowed';
  end if;
  if not has_function_privilege('authenticated','public.rim_finance_my_holds()','execute') then
    raise exception 'authenticated hold history RPC grant is missing';
  end if;
end
$hold_history_acl$;

select 'RIM owner-scoped hold history integration passed' as result;
