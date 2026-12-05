-- RIM security hardening — hide group invitation bearer codes from ordinary row reads.
-- Authenticated users retain SELECT on the conversation columns required by the
-- client, but cannot read invite_code. Managers use rim_group_get_invite_code(uuid).
-- service_role and the table owner retain their existing access.

revoke select on table public.conversations from authenticated;

grant select (
  id,
  type,
  title,
  direct_key,
  created_at,
  avatar_path,
  last_message_at,
  created_by,
  description,
  is_private,
  e2e_mode,
  e2e_epoch,
  e2e_protocol,
  is_secret
) on table public.conversations to authenticated;
