-- Consolidate overlapping SELECT policies without widening write access.
-- The former campaign ALL policy is split into explicit write policies so
-- the active-campaign read predicate cannot authorize UPDATE or DELETE.
DROP POLICY IF EXISTS rim_admin_notification_campaigns_superadmin_all
  ON public.rim_admin_notification_campaigns;
DROP POLICY IF EXISTS rim_admin_notification_campaigns_active_read
  ON public.rim_admin_notification_campaigns;

CREATE POLICY rim_admin_notification_campaigns_authenticated_read
  ON public.rim_admin_notification_campaigns
  FOR SELECT TO authenticated
  USING (
    public.has_app_permission('manage_roles')
    OR (is_active = true AND starts_at <= now())
  );

CREATE POLICY rim_admin_notification_campaigns_superadmin_insert
  ON public.rim_admin_notification_campaigns
  FOR INSERT TO authenticated
  WITH CHECK (public.has_app_permission('manage_roles'));

CREATE POLICY rim_admin_notification_campaigns_superadmin_update
  ON public.rim_admin_notification_campaigns
  FOR UPDATE TO authenticated
  USING (public.has_app_permission('manage_roles'))
  WITH CHECK (public.has_app_permission('manage_roles'));

CREATE POLICY rim_admin_notification_campaigns_superadmin_delete
  ON public.rim_admin_notification_campaigns
  FOR DELETE TO authenticated
  USING (public.has_app_permission('manage_roles'));

DROP POLICY IF EXISTS rim_admin_notification_deliveries_own_read
  ON public.rim_admin_notification_deliveries;
DROP POLICY IF EXISTS rim_admin_notification_deliveries_superadmin_read
  ON public.rim_admin_notification_deliveries;

CREATE POLICY rim_admin_notification_deliveries_authenticated_read
  ON public.rim_admin_notification_deliveries
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR public.has_app_permission('manage_roles')
  );
