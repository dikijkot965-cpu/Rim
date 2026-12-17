alter table public.rim_rin_chat_audit
  drop constraint if exists rim_rin_chat_audit_event_type_check;

alter table public.rim_rin_chat_audit
  add constraint rim_rin_chat_audit_event_type_check
  check (event_type = any (array[
    'consent_granted'::text,
    'consent_revoked'::text,
    'trigger_ignored'::text,
    'trigger_answered'::text,
    'background_read_enabled'::text,
    'background_read_disabled'::text
  ]));
