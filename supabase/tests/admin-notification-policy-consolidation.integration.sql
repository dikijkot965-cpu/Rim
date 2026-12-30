-- Non-admin users see only active campaigns and their own deliveries.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.rim_admin_notification_campaigns;
  IF n <> 1 THEN RAISE EXCEPTION 'ordinary user must see exactly one active campaign; got %', n; END IF;
  SELECT count(*) INTO n FROM public.rim_admin_notification_deliveries;
  IF n <> 1 THEN RAISE EXCEPTION 'ordinary user must see only own delivery; got %', n; END IF;

  INSERT INTO public.rim_admin_notification_deliveries(id,campaign_id,user_id)
    VALUES (3,'10000000-0000-0000-0000-000000000001', auth.uid());

  BEGIN
    INSERT INTO public.rim_admin_notification_deliveries(campaign_id,user_id)
      VALUES ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002');
    RAISE EXCEPTION 'cross-user delivery insert unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Campaign insertion is denied to ordinary members.
  BEGIN
    INSERT INTO public.rim_admin_notification_campaigns(title,body)
      VALUES ('unauthorized','must fail');
    RAISE EXCEPTION 'ordinary user campaign insert unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

DO $$
DECLARE n integer;
BEGIN
  UPDATE public.rim_admin_notification_campaigns SET title='tampered'
    WHERE id='10000000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'ordinary user unexpectedly updated campaign'; END IF;
END $$;

-- A superadmin retains full campaign visibility and management, plus global delivery read.
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.rim_admin_notification_campaigns;
  IF n <> 3 THEN RAISE EXCEPTION 'superadmin must see all campaigns; got %', n; END IF;
  SELECT count(*) INTO n FROM public.rim_admin_notification_deliveries;
  IF n <> 3 THEN RAISE EXCEPTION 'superadmin must see all deliveries; got %', n; END IF;
  INSERT INTO public.rim_admin_notification_campaigns(title,body)
    VALUES ('admin-created','allowed');
  UPDATE public.rim_admin_notification_campaigns SET title='admin-updated'
    WHERE id='10000000-0000-0000-0000-000000000001';
END $$;

-- Each table has exactly one permissive SELECT policy for authenticated.
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM pg_policies
  WHERE schemaname='public' AND tablename='rim_admin_notification_campaigns'
    AND roles @> ARRAY['authenticated']::name[] AND cmd='SELECT' AND permissive='PERMISSIVE';
  IF n <> 1 THEN RAISE EXCEPTION 'campaign SELECT policy overlap remains: %', n; END IF;
  SELECT count(*) INTO n FROM pg_policies
  WHERE schemaname='public' AND tablename='rim_admin_notification_deliveries'
    AND roles @> ARRAY['authenticated']::name[] AND cmd='SELECT' AND permissive='PERMISSIVE';
  IF n <> 1 THEN RAISE EXCEPTION 'delivery SELECT policy overlap remains: %', n; END IF;
END $$;
RESET ROLE;
