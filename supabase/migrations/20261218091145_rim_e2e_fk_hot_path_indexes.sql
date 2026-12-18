-- Cover the E2E foreign keys that lack a left-prefix index.
-- These support lookups and ON DELETE CASCADE/SET NULL maintenance on
-- diagnostics, key-change events, prekey rate limits and scope key packages.
CREATE INDEX IF NOT EXISTS rim_e2e_diagnostics_conversation_idx
  ON public.rim_e2e_diagnostics (conversation_id);

CREATE INDEX IF NOT EXISTS rim_e2e_key_change_events_device_idx
  ON public.rim_e2e_key_change_events (device_id);

CREATE INDEX IF NOT EXISTS rim_e2e_key_change_events_user_idx
  ON public.rim_e2e_key_change_events (user_id);

CREATE INDEX IF NOT EXISTS rim_e2e_relay_prekey_fetch_limits_target_user_idx
  ON public.rim_e2e_relay_prekey_fetch_limits (target_user_id);

CREATE INDEX IF NOT EXISTS rim_e2e_scope_packages_sender_idx
  ON public.rim_e2e_scope_key_packages (sender_device_id);
