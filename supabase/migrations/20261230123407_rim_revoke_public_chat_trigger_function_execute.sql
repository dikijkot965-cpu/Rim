-- Trigger functions are invoked by PostgreSQL triggers, not by PostgREST RPC callers.
-- Remove the default PUBLIC EXECUTE surface from the two SECURITY DEFINER trigger functions.
REVOKE ALL ON FUNCTION public.rim_guard_chat_message_insert() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rim_cleanup_deleted_chat_message_attachments() FROM PUBLIC, anon, authenticated;
