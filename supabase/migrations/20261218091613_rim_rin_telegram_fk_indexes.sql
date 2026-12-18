-- Cover RIN and Telegram foreign keys that currently lack a left-prefix index.
-- These indexes support lookups and ON DELETE CASCADE/SET NULL maintenance.
CREATE INDEX IF NOT EXISTS rim_rin_bot_registry_owner_idx
  ON public.rim_rin_bot_registry (owner_id);

CREATE INDEX IF NOT EXISTS rim_rin_chat_audit_actor_idx
  ON public.rim_rin_chat_audit (actor_user_id);

CREATE INDEX IF NOT EXISTS rim_rin_installs_conversation_idx
  ON public.rim_rin_installs (conversation_id);

CREATE INDEX IF NOT EXISTS rim_rin_messages_user_idx
  ON public.rim_rin_messages (user_id);

CREATE INDEX IF NOT EXISTS rim_rin_policy_updated_by_idx
  ON public.rim_rin_policy (updated_by);

CREATE INDEX IF NOT EXISTS rim_rin_shared_context_conversation_idx
  ON public.rim_rin_shared_context (conversation_id);

CREATE INDEX IF NOT EXISTS rim_rin_shared_context_message_idx
  ON public.rim_rin_shared_context (message_id);

CREATE INDEX IF NOT EXISTS rim_rin_trigger_jobs_actor_idx
  ON public.rim_rin_trigger_jobs (actor_user_id);

CREATE INDEX IF NOT EXISTS rim_rin_trigger_jobs_conversation_idx
  ON public.rim_rin_trigger_jobs (conversation_id);

CREATE INDEX IF NOT EXISTS rim_rin_worker_tokens_user_idx
  ON public.rim_rin_worker_tokens (user_id);

CREATE INDEX IF NOT EXISTS rim_telegram_channel_bridges_channel_idx
  ON public.rim_telegram_channel_bridges (rim_channel_id);

CREATE INDEX IF NOT EXISTS rim_telegram_notification_outbox_user_idx
  ON public.rim_telegram_notification_outbox (user_id);

CREATE INDEX IF NOT EXISTS rim_telegram_user_links_selected_conversation_idx
  ON public.rim_telegram_user_links (selected_conversation_id);
