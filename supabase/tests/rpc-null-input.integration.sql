-- Runs after rpc-null-input-fixture.sql and 20270102060000 migration.
INSERT INTO auth.users(id) VALUES
 ('00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000002'),
 ('00000000-0000-4000-8000-000000000003');
INSERT INTO public.app_user_roles(user_id,role) VALUES
 ('00000000-0000-4000-8000-000000000001','superadmin');
INSERT INTO public.friend_requests(id,sender_id,receiver_id,status) VALUES
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','pending');
INSERT INTO public.channels(id,owner_id,e2e_mode) VALUES
 ('20000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','off'),
 ('20000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','pending');
INSERT INTO public.channel_members(channel_id,user_id,role) VALUES
 ('20000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','subscriber'),
 ('20000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','subscriber');
INSERT INTO public.channel_invite_links(id,channel_id,invite_code) VALUES
 ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','ordinary-invite'),
 ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','pending-e2e-invite');
INSERT INTO public.rim_bots(id,owner_id,is_active) VALUES
 ('40000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',true);

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '', false);

DO $anonymous$
BEGIN
  BEGIN
    PERFORM public.app_respond_friend_request(NULL, NULL);
    RAISE EXCEPTION 'expected unauthenticated caller rejection';
  EXCEPTION WHEN SQLSTATE '28000' THEN
    IF SQLERRM <> 'Необходима авторизация' THEN RAISE; END IF;
  END;
END
$anonymous$;

SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);

DO $null_inputs$
DECLARE
  v_rejected boolean;
BEGIN
  v_rejected := false;
  BEGIN
    PERFORM public.app_respond_friend_request(NULL::uuid, 'accept');
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'Не указана заявка' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'friend request RPC accepted a NULL request id'; END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.app_respond_friend_request('10000000-0000-4000-8000-000000000001', NULL);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'Недопустимое действие' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'friend request accepted a NULL action'; END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.rim_channel_moderate_member(NULL::uuid, '00000000-0000-4000-8000-000000000003', 'kick', NULL, NULL);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'Не указан канал' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'channel moderation accepted a NULL channel id'; END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.rim_channel_moderate_member('20000000-0000-4000-8000-000000000001', NULL::uuid, 'kick', NULL, NULL);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'Не указан пользователь' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'channel moderation accepted a NULL user id'; END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.rim_channel_moderate_member('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', NULL, NULL, NULL);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'Неизвестное действие модерации' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'channel moderation accepted a NULL action'; END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.rim_admin_update_user_role(NULL::uuid, 'moderator');
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'Пользователь не указан' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'admin role RPC accepted a NULL user id'; END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.rim_admin_update_user_role('00000000-0000-4000-8000-000000000002', NULL);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'Недопустимая роль' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'admin role RPC accepted a NULL role'; END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.rim_channel_set_member_role(NULL::uuid, '00000000-0000-4000-8000-000000000003', 'moderator');
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'Канал не указан' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'channel role RPC accepted a NULL channel id'; END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.rim_channel_set_member_role('20000000-0000-4000-8000-000000000001', NULL::uuid, 'moderator');
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'Пользователь не указан' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'channel role RPC accepted a NULL user id'; END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.rim_channel_set_member_role('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', NULL);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'Недопустимая роль' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'channel role RPC accepted a NULL role'; END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.rim_bot_request_runtime(NULL::uuid, 'running');
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'bot_id_required' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'bot runtime RPC accepted a NULL bot id'; END IF;

  v_rejected := false;
  BEGIN
    PERFORM public.rim_bot_request_runtime('40000000-0000-4000-8000-000000000001', NULL);
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'invalid_state' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'bot runtime RPC accepted a NULL state'; END IF;
END
$null_inputs$;

DO $valid_paths$
DECLARE
  v_result boolean;
  v_channel uuid;
  v_state jsonb;
BEGIN
  v_result := public.app_respond_friend_request('10000000-0000-4000-8000-000000000001','accept');
  IF v_result IS DISTINCT FROM true THEN RAISE EXCEPTION 'valid friend request response failed'; END IF;
  PERFORM public.rim_admin_update_user_role('00000000-0000-4000-8000-000000000002','moderator');
  v_result := public.rim_channel_set_member_role('20000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','moderator');
  IF NOT v_result THEN RAISE EXCEPTION 'valid channel role update failed'; END IF;

  PERFORM public.rim_channel_moderate_member('20000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','kick',NULL,NULL);

  v_state := public.rim_bot_request_runtime('40000000-0000-4000-8000-000000000001','running');
  IF v_state->>'accepted' <> 'true' OR v_state->>'desired_state' <> 'running' THEN
    RAISE EXCEPTION 'valid bot runtime request failed: %', v_state;
  END IF;

END
$valid_paths$;

DO $pending_invite$
DECLARE
  v_channel uuid;
  v_rejected boolean := false;
BEGIN
  BEGIN
    v_channel := public.rim_channel_join_invite('pending-e2e-invite');
    RAISE EXCEPTION 'pending E2E invite unexpectedly joined channel %', v_channel;
  EXCEPTION WHEN SQLSTATE '42501' THEN
    IF SQLERRM <> 'Для вступления в E2E-канал требуется отдельная процедура проверки устройств' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'pending E2E invite was not rejected'; END IF;
END
$pending_invite$;

DO $ordinary_invite$
DECLARE v_channel uuid;
BEGIN
  v_channel := public.rim_channel_join_invite('ordinary-invite');
  IF v_channel <> '20000000-0000-4000-8000-000000000001' THEN
    RAISE EXCEPTION 'ordinary invite returned wrong channel';
  END IF;
END
$ordinary_invite$;

RESET ROLE;

DO $postconditions$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.friend_requests WHERE id='10000000-0000-4000-8000-000000000001' AND status='accepted') THEN
    RAISE EXCEPTION 'friend request state was not updated';
  END IF;
  IF (SELECT count(*) FROM public.user_friends WHERE user_id='00000000-0000-4000-8000-000000000001') <> 1 THEN
    RAISE EXCEPTION 'friend links were not created';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.app_user_roles WHERE user_id='00000000-0000-4000-8000-000000000002' AND role='moderator') THEN
    RAISE EXCEPTION 'valid admin role update failed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.channel_members WHERE channel_id='20000000-0000-4000-8000-000000000001' AND user_id='00000000-0000-4000-8000-000000000003' AND role='moderator') THEN
    RAISE EXCEPTION 'valid channel role update failed';
  END IF;
  IF EXISTS (SELECT 1 FROM public.channel_members WHERE channel_id='20000000-0000-4000-8000-000000000001' AND user_id='00000000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'valid moderation kick failed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.rim_bot_runtime_state WHERE bot_id='40000000-0000-4000-8000-000000000001' AND desired_state='running' AND actual_state='queued') THEN
    RAISE EXCEPTION 'valid bot runtime state was not persisted';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.channel_members WHERE channel_id='20000000-0000-4000-8000-000000000001' AND user_id='00000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'ordinary invite did not add membership';
  END IF;
  IF (SELECT uses_count FROM public.channel_invite_links WHERE invite_code='ordinary-invite') <> 1 THEN
    RAISE EXCEPTION 'ordinary invite usage was not consumed exactly once';
  END IF;
  IF (SELECT uses_count FROM public.channel_invite_links WHERE invite_code='pending-e2e-invite') <> 0
     OR EXISTS (SELECT 1 FROM public.channel_members WHERE channel_id='20000000-0000-4000-8000-000000000002' AND user_id='00000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'pending E2E invite changed usage or membership';
  END IF;
END
$postconditions$;

DO $acl$
DECLARE
  v_signature regprocedure;
BEGIN
  FOREACH v_signature IN ARRAY ARRAY[
    'public.app_respond_friend_request(uuid,text)'::regprocedure,
    'public.rim_channel_moderate_member(uuid,uuid,text,text,integer)'::regprocedure,
    'public.rim_admin_update_user_role(uuid,text)'::regprocedure,
    'public.rim_channel_set_member_role(uuid,uuid,text)'::regprocedure,
    'public.rim_bot_request_runtime(uuid,text)'::regprocedure,
    'public.rim_channel_join_invite(text)'::regprocedure
  ] LOOP
    IF NOT has_function_privilege('authenticated',v_signature,'EXECUTE') THEN
      RAISE EXCEPTION 'authenticated execute grant was not preserved for %',v_signature;
    END IF;
    IF NOT has_function_privilege('service_role',v_signature,'EXECUTE') THEN
      RAISE EXCEPTION 'service_role execute grant was not preserved for %',v_signature;
    END IF;
    IF has_function_privilege('anon',v_signature,'EXECUTE') OR has_function_privilege('public',v_signature,'EXECUTE') THEN
      RAISE EXCEPTION 'anonymous/public execute grant was unexpectedly added for %',v_signature;
    END IF;
    IF NOT (SELECT prosecdef FROM pg_proc WHERE oid=v_signature) THEN
      RAISE EXCEPTION 'SECURITY DEFINER property was lost for %',v_signature;
    END IF;
  END LOOP;
END
$acl$;
