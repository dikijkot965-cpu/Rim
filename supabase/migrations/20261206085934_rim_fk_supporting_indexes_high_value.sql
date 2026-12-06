-- Add full (non-partial) child-side indexes for composite foreign keys.
-- Existing relay indexes are partial and cannot support every ON DELETE CASCADE lookup.
create index if not exists rim_e2e_relay_envelopes_sender_device_fk_idx
  on public.rim_e2e_relay_envelopes (sender_user_id, sender_device_id);

create index if not exists rim_e2e_relay_envelopes_target_device_fk_idx
  on public.rim_e2e_relay_envelopes (target_user_id, target_device_id);

create index if not exists rim_feed_poll_votes_option_poll_fk_idx
  on public.rim_feed_poll_votes (option_id, poll_id);
