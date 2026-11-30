-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

revoke all on function public.rim_group_set_creator() from public,anon,authenticated;
revoke all on function public.rim_group_assign_owner_role() from public,anon,authenticated;
revoke all on function public.rim_group_can_manage(uuid) from public,anon,authenticated;
revoke all on function public.rim_group_update_settings(uuid,text,text,boolean,text) from public,anon;
revoke all on function public.rim_group_add_member(uuid,text) from public,anon;
revoke all on function public.rim_group_remove_member(uuid,uuid) from public,anon;
revoke all on function public.rim_group_set_member_role(uuid,uuid,text) from public,anon;
revoke all on function public.rim_group_leave(uuid) from public,anon;
revoke all on function public.rim_admin_search_users(text,integer) from public,anon;
revoke all on function public.rim_admin_list_sessions(uuid) from public,anon;
revoke all on function public.rim_user_list_sessions() from public,anon;
revoke all on function public.rim_admin_revoke_session(uuid) from public,anon;
revoke all on function public.rim_user_revoke_session(uuid) from public,anon;
revoke all on function public.rim_admin_send_notice(uuid,text,text) from public,anon;
revoke all on function public.rim_admin_dashboard_stats() from public,anon;
grant execute on function public.rim_group_update_settings(uuid,text,text,boolean,text) to authenticated;
grant execute on function public.rim_group_add_member(uuid,text) to authenticated;
grant execute on function public.rim_group_remove_member(uuid,uuid) to authenticated;
grant execute on function public.rim_group_set_member_role(uuid,uuid,text) to authenticated;
grant execute on function public.rim_group_leave(uuid) to authenticated;
grant execute on function public.rim_admin_search_users(text,integer) to authenticated;
grant execute on function public.rim_admin_list_sessions(uuid) to authenticated;
grant execute on function public.rim_user_list_sessions() to authenticated;
grant execute on function public.rim_admin_revoke_session(uuid) to authenticated;
grant execute on function public.rim_user_revoke_session(uuid) to authenticated;
grant execute on function public.rim_admin_send_notice(uuid,text,text) to authenticated;
grant execute on function public.rim_admin_dashboard_stats() to authenticated;
notify pgrst,'reload schema';
