-- Retire direct client writes to the pre-relay E2E device directory.
-- The production runtime uses the authenticated rim-e2e-relay Edge Function
-- and rim_e2e_relay_* tables. The legacy direct repository is not wired into
-- the application; its old prekey-claim RPC is intentionally not executable
-- by API roles. Keep public-key reads available, but make legacy records
-- immutable to clients and preserve the key-change table as append-only.
begin;

revoke insert, update, delete
  on table public.rim_e2e_devices,
            public.rim_e2e_signed_prekeys,
            public.rim_e2e_one_time_prekeys,
            public.rim_e2e_key_change_events
  from public, anon, authenticated;

commit;
