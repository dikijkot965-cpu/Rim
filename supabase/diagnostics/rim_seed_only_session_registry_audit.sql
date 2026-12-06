-- RIM Seed-only session registry consistency audit
-- READ ONLY. Run with a privileged inspection role.
-- This detects stale private registry entries that no longer have a matching
-- Auth session, session/user mismatches, and rows without a Seed-only account.
-- It intentionally returns aggregate counts first to avoid exposing identifiers.

with registry_audit as (
  select
    s.user_id,
    s.session_id,
    a.id as auth_session_id,
    a.user_id as auth_session_user_id,
    account.user_id as seed_account_user_id
  from private.rim_seed_only_sessions s
  left join auth.sessions a on a.id = s.session_id
  left join private.rim_seed_only_accounts account on account.user_id = s.user_id
)
select
  count(*) as registry_rows,
  count(*) filter (where auth_session_id is null) as missing_auth_session_rows,
  count(*) filter (
    where auth_session_id is not null
      and auth_session_user_id is distinct from user_id
  ) as owner_mismatch_rows,
  count(*) filter (where seed_account_user_id is null) as missing_seed_account_rows
from registry_audit;

-- Detailed follow-up. Repeat the CTE because PostgreSQL CTE scope is one statement.
-- Only returns rows requiring investigation; identifiers are included solely for
-- a privileged operator. No credentials, phrase hashes, salts, or token material.
with registry_audit as (
  select
    s.user_id,
    s.session_id,
    a.id as auth_session_id,
    a.user_id as auth_session_user_id,
    account.user_id as seed_account_user_id
  from private.rim_seed_only_sessions s
  left join auth.sessions a on a.id = s.session_id
  left join private.rim_seed_only_accounts account on account.user_id = s.user_id
)
select
  user_id,
  session_id,
  auth_session_user_id,
  (auth_session_id is not null) as auth_session_exists,
  (seed_account_user_id is not null) as seed_account_exists
from registry_audit
where auth_session_id is null
   or auth_session_user_id is distinct from user_id
   or seed_account_user_id is null
order by user_id, session_id;
