-- Retire the superseded peer-acceptance workflow for secret direct chats.
-- Secret direct chats now create both memberships atomically at initiation.
-- The old table was verified empty; dependent objects are dropped by RESTRICT semantics.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

drop function if exists public.rim_e2e_accept_direct_invitation(uuid);
drop function if exists public.rim_e2e_get_direct_invitation_status(uuid);
drop table if exists public.rim_e2e_direct_invitation_acceptances;

commit;
