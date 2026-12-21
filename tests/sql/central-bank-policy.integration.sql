\set ON_ERROR_STOP on
-- Disposable PostgreSQL 17 only. This test must never be run against production.
\i supabase/archive/unapplied/20261222150000_rim_rcb_policy_v1.sql

insert into public.app_user_roles(user_id,role)
values('00000000-0000-4000-8000-000000000001','superadmin')
on conflict(user_id,role) do nothing;

do $rcb_currency_seed$
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
  if not exists(select 1 from rim_private.financial_currencies where currency_code='LUNA') then
    perform public.rim_finance_create_currency('LUNA','Римская Луна','L',2::smallint,1000000000::bigint);
  end if;
end
$rcb_currency_seed$;

set role authenticated;
do $rcb_setup$
declare
  chair constant uuid := '00000000-0000-4000-8000-000000000002';
  admin constant uuid := '00000000-0000-4000-8000-000000000001';
  viewer constant uuid := '00000000-0000-4000-8000-000000000003';
  appointment_id uuid;
  replayed_appointment_id uuid;
  first_decision jsonb;
  replayed_decision jsonb;
  second_decision jsonb;
  first_effective timestamptz := clock_timestamp()+interval '1 day';
  second_effective timestamptz;
  audit_count bigint;
  history_count bigint;
begin
  perform set_config('request.jwt.claim.sub',admin::text,false);
  if public.rim_rcb_can_manage_officials() is distinct from true then raise exception 'superadmin role check returned false'; end if;
  if public.rim_rcb_can_record_policy() is distinct from false then raise exception 'non-chair platform owner unexpectedly has policy authority'; end if;
  perform set_config('request.jwt.claim.sub',viewer::text,false);
  if public.rim_rcb_can_manage_officials() is distinct from false then raise exception 'non-superadmin passed RCB authority check'; end if;
  if public.rim_rcb_can_record_policy() is distinct from false then raise exception 'non-chair passed RCB policy authority check'; end if;
  perform set_config('request.jwt.claim.sub',admin::text,false);
  appointment_id:=public.rim_rcb_set_official(chair,'chair',true,'Appoint disposable test chair');
  replayed_appointment_id:=public.rim_rcb_set_official(chair,'chair',true,'Appoint disposable test chair');
  if appointment_id is distinct from replayed_appointment_id then
    raise exception 'RCB official appointment retry did not return the existing appointment';
  end if;

  perform set_config('request.jwt.claim.sub',chair::text,false);
  if public.rim_rcb_can_record_policy() is distinct from true then raise exception 'appointed chair lacks policy authority'; end if;
  perform set_config('request.jwt.claim.sub',viewer::text,false);
  begin
    perform public.rim_rcb_set_official(viewer,'chair',true,'Unauthorized appointment');
    raise exception 'non-superadmin appointed an RCB official';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub',chair::text,false);
  first_decision:=public.rim_rcb_record_policy_decision(
    'LUNA',900,500,800,1100,first_effective,'First disposable RCB policy decision','rcb-policy-test-0001'
  );
  if (first_decision->>'version')::bigint<>1 or (first_decision->>'replayed')::boolean then
    raise exception 'First RCB policy decision version is invalid: %',first_decision;
  end if;
  replayed_decision:=public.rim_rcb_record_policy_decision(
    'LUNA',900,500,800,1100,first_effective,'First disposable RCB policy decision','rcb-policy-test-0001'
  );
  if (replayed_decision->>'replayed')::boolean is distinct from true
     or replayed_decision->>'decision_id'<>first_decision->>'decision_id' then
    raise exception 'RCB policy decision idempotent replay failed';
  end if;
  begin
    perform public.rim_rcb_record_policy_decision(
      'LUNA',901,500,800,1100,first_effective,'Changed payload','rcb-policy-test-0001'
    );
    raise exception 'RCB idempotency key accepted a changed payload';
  exception when invalid_parameter_value then null; end;

  second_effective:=first_effective+interval '1 day';
  second_decision:=public.rim_rcb_record_policy_decision(
    'LUNA',1000,600,900,1200,second_effective,'Second disposable RCB policy decision','rcb-policy-test-0002'
  );
  if (second_decision->>'version')::bigint<>2 then
    raise exception 'RCB policy version did not advance: %',second_decision;
  end if;
  begin
    perform public.rim_rcb_record_policy_decision(
      'LUNA',950,550,850,1150,first_effective+interval '12 hours',
      'Out of order effective date','rcb-policy-test-0003'
    );
    raise exception 'RCB accepted non-monotonic effective time';
  exception when invalid_parameter_value then null; end;

  select count(*) into history_count from public.rim_rcb_policy_history('LUNA',10);
  if history_count<>2 then raise exception 'RCB policy history expected 2 records, got %',history_count; end if;
  perform set_config('request.jwt.claim.sub',admin::text,false);
  perform public.rim_rcb_set_official(chair,'chair',false,'Revoke disposable test chair');
  perform set_config('request.jwt.claim.sub',chair::text,false);
  begin
    perform public.rim_rcb_record_policy_decision(
      'LUNA',1100,600,1000,1300,second_effective+interval '1 day',
      'Revoked chair must be rejected','rcb-policy-test-0004'
    );
    raise exception 'Revoked RCB chair recorded a policy decision';
  exception when insufficient_privilege then null; end;
end
$rcb_setup$;
reset role;

do $rcb_acl$
declare
  audit_count bigint;
begin
  select count(*) into audit_count from rim_private.rcb_audit_events where event_action='official_appointed';
  if audit_count<>1 then raise exception 'RCB appointment audit should contain one event, got %',audit_count; end if;
  select count(*) into audit_count from rim_private.rcb_audit_events where event_action='policy_decision_recorded';
  if audit_count<>2 then raise exception 'RCB decision audit expected 2 records, got %',audit_count; end if;
  begin
    update rim_private.rcb_policy_decisions set policy_rate_basis_points=1
    where version=1 and currency_code='LUNA';
    raise exception 'RCB policy decision was mutable';
  exception when object_not_in_prerequisite_state then null; end;
  begin
    delete from rim_private.rcb_audit_events where event_action='policy_decision_recorded';
    raise exception 'RCB audit event was deletable';
  exception when object_not_in_prerequisite_state then null; end;
  if has_schema_privilege('anon','rim_private','usage')
     or has_schema_privilege('authenticated','rim_private','usage') then
    raise exception 'RCB private schema is exposed to API roles';
  end if;
  if has_table_privilege('anon','rim_private.rcb_policy_decisions','select')
     or has_table_privilege('authenticated','rim_private.rcb_policy_decisions','select')
     or has_table_privilege('authenticated','rim_private.rcb_audit_events','update') then
    raise exception 'RCB private table privileges are exposed';
  end if;
  if not has_function_privilege('authenticated','public.rim_rcb_record_policy_decision(text,integer,integer,integer,integer,timestamp with time zone,text,text)','execute')
     or has_function_privilege('anon','public.rim_rcb_record_policy_decision(text,integer,integer,integer,integer,timestamp with time zone,text,text)','execute') then
    raise exception 'RCB policy RPC grants are incorrect';
  end if;
  if not has_function_privilege('authenticated','public.rim_rcb_can_manage_officials()','execute')
     or has_function_privilege('anon','public.rim_rcb_can_manage_officials()','execute') then
    raise exception 'RCB superadmin capability RPC grants are incorrect';
  end if;
  if not has_function_privilege('authenticated','public.rim_rcb_can_record_policy()','execute')
     or has_function_privilege('anon','public.rim_rcb_can_record_policy()','execute') then
    raise exception 'RCB active-chair capability RPC grants are incorrect';
  end if;
  if not has_function_privilege('authenticated','public.rim_rcb_policy_history(text,integer)','execute')
     or has_function_privilege('anon','public.rim_rcb_policy_history(text,integer)','execute') then
    raise exception 'RCB history RPC grants are incorrect';
  end if;
end
$rcb_acl$;
