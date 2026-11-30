-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

alter table public.rim_e2e_diagnostics drop constraint if exists rim_e2e_diagnostics_event_check;
alter table public.rim_e2e_diagnostics add constraint rim_e2e_diagnostics_event_check
check(event in ('runtime_start','runtime_ready','runtime_error','message_send','message_received','message_decrypt_error','device_register','relay_state','device_link','device_sync'));
