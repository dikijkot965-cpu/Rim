# Supabase read-only audit — 2026-12-05

## Scope and safety boundary

- Project reference: `xxvcsaomkyknudoaixbs`, matching `project_ref` in `supabase/PRODUCTION_MIGRATION_LEDGER_2026-11-30.json`.
- Audit used read-only project metadata, migration listing, SQL SELECT queries, and Supabase issue checks.
- No DDL, data writes, migration application, Auth-setting changes, or production configuration changes were performed.

## Production migration and presence state

- Supabase reports 127 applied migrations; latest applied version is Iteration 195 (`20261130053932`).
- `public.rim_touch_own_presence()` does not exist in production.
- `authenticated` currently has column-level UPDATE privilege on `public.profiles.last_seen_at`; it does not have table-wide UPDATE privilege on `public.profiles`.
- A presence-related trigger exists on `public.profiles`.
- Iteration 207's presence SQL remains staged in `supabase/archive/unapplied/`; it is not part of the applied migration ledger.
- Application compatibility: use the server RPC when present; use the previous heartbeat only for explicit missing-function errors (PGRST202/42883). Do not fall back on permission, network, or other RPC errors. Remove this fallback after the migration is safely applied.

## Security findings

Supabase security checks report:

- Leaked Password Protection is disabled (one Auth warning). Enable it in the Supabase Auth configuration after reviewing the impact on the current signup flow.
- 67 public `SECURITY DEFINER` functions are executable by `authenticated`; Supabase flags them for manual review.
- Read-only catalog inspection found 124 public `SECURITY DEFINER` functions total:
  - 67 executable by `authenticated`;
  - 0 executable by `anon`;
  - 0 authenticated-executable functions lacking a textual `auth.uid()` reference;
  - 0 functions lacking a pinned `search_path`;
  - 57 not executable by either `anon` or `authenticated` (internal/service/trigger use).
- The textual `auth.uid()` check is a triage signal, not proof of correct authorization. Review function bodies and callers individually before changing grants or security mode.
- The RLS linter reports 53 public tables with RLS enabled and no policies in its issue set. A separate catalog query found 78 such tables across all RLS-enabled schemas. Two public tables with authenticated SELECT grants but no policies are `rim_feed_moderation_queue` and `rim_feed_ranking_config`; RLS therefore denies row access. Storage schema entries are managed separately by Supabase.

## Performance findings

Supabase performance checks report:

- 38 cases of multiple permissive policies for the same table/role/action.
- 97 foreign keys without a covering index.
- 143 indexes with no recorded use.

These are optimization candidates, not automatic deletion instructions. Check query plans, production workload, and retention windows before changing policies or indexes.

## Health

- Supabase health check returned no current issues.
- No conclusion about 10,000-user capacity can be drawn from these linter checks; a controlled load test is still required.

## Recommended next steps

1. Review and enable leaked-password protection in Auth settings.
2. Manually review all 67 authenticated-executable `SECURITY DEFINER` functions, prioritizing admin, recovery, identity, bot, and E2E relay RPCs.
3. Review duplicate permissive policies by table and operation; preserve intended access semantics while consolidating.
4. Prioritize missing FK indexes using actual query plans and write volume.
5. Treat unused-index findings conservatively; gather a representative workload window before removal.
6. Validate the staged presence migration on a disposable Supabase branch, run advisors, compare schema/grants/RLS, then request explicit authorization before production application.


## Iteration 209 — additional read-only privilege inspection

Captured directly from the production PostgreSQL 17.11 catalog on 2026-12-05; no writes or DDL were executed.

- 188/188 public tables have RLS enabled.
- 76 public tables currently grant one or more table privileges to `anon`; no `anon` or `PUBLIC` policies were found on public tables in the inspected catalog. The grants are therefore redundant under current RLS policy state, but should still be removed as least-privilege hardening.
- All 23 public sequences grant USAGE, SELECT and UPDATE to `anon`.
- Default privileges for both `postgres` and `supabase_admin` grant `anon` ALL on new tables and sequences, and EXECUTE on new functions. The same defaults grant EXECUTE on new functions to `authenticated` and `service_role`, making accidental RPC exposure easy.
- Three existing anon-executable public functions are trigger-only invoker functions (`app_touch_updated_at`, `validate_chat_message_topic`, `validate_message_reply`); they were not changed in the staged migration.
- No anon-executable SECURITY DEFINER function was found. All 67 authenticated-executable SECURITY DEFINER functions have a pinned search_path and a textual auth.uid() reference, but this is not proof of correct authorization. Individual body/caller review remains required.
- The three anonymous-executable trigger functions and existing table grants are not evidence of a confirmed data disclosure: RLS was enabled and no anon/public policies were found. This is a least-privilege/default-configuration finding, not a claim of demonstrated exploitation.

A staged SQL proposal is stored at `supabase/archive/unapplied/20261205093000_rim_iteration_209_anon_default_privilege_hardening.sql`. It is intentionally not in `supabase/migrations/` and has not been applied to production. It revokes current anon table/sequence grants and removes unsafe future default grants for anon; it also requires explicit EXECUTE grants for future RPC functions. Validate on an isolated database before production rollout.


## Iteration 210 — channel invite RPC review

Read-only inspection of the production definition of `public.rim_channel_join_invite(text)` found two behavioral defects:
- It incremented `channel_invite_links.uses_count` before checking whether the actor was already a member, so repeat requests from an existing member could exhaust a limited invite.
- The RPC body did not repeat the active-ban predicate, but the production `rim_channel_member_ban_guard` trigger rejects banned inserts and rolls back the transaction. No channel-ban bypass was demonstrated. The staged RPC repeats the check for defense-in-depth.

The staged replacement serializes the invite row with `FOR UPDATE`, additionally serializes same-actor/channel redemptions across different invite codes with a transaction advisory lock, repeats the active-ban check for defense-in-depth, returns idempotently for existing members, and only then increments the counter and inserts membership. The update rechecks revoked/expiry/max-use predicates. The migration is under `supabase/archive/unapplied/` and has not been applied to production.


## Iteration 210 — group membership guard parity

Further read-only review found that two additional privileged membership paths did not match the checks already present in `rim_group_join_public()`:

- `rim_group_join_invite()` did not check the group's E2E state. Its ban check was also absent from the function body, but the production `rim_zladen_block_banned_member` trigger blocks banned inserts; no group-ban bypass was demonstrated.
- `rim_group_add_member()` checked management rights but did not enforce the E2E membership-readiness invariant. The same database trigger already blocks banned group-member inserts.

The Iteration 210 staged migration now replaces both functions. They lock the group row to serialize membership additions, reject banned targets, preserve idempotent success for existing members, and block new members in E2E pending/required groups until a device-aware rekey/join workflow exists. This is intentionally fail-closed; it does not claim to implement E2E group rekeying.


## Iteration 210 — spam-event RPC resource bounds

Read-only review of `public.app_record_spam_event(text, jsonb)` found that the authenticated SECURITY DEFINER RPC accepted arbitrary-size JSONB and had no per-user rate limit. The `spam_events` table was empty at inspection time and already had an index on `(user_id, created_at DESC)`.

A staged replacement caps metadata at 4 KiB, requires a non-empty event type of at most 80 characters, serializes per-user quota checks with a transaction advisory lock, and limits each account to 60 events per minute. The function derives identity exclusively from `auth.uid()`. The migration remains unapplied and preserves existing rows.


## Iteration 210 — admin analytics query plan

Read-only review of `rim_admin_analytics_timeseries(integer)` found seven correlated per-day aggregate subqueries. At the maximum 90-day window, this structure can repeatedly scan source relations for each day. Several source tables have only composite indexes whose leading columns are unrelated to the date predicate.

A staged replacement preserves the return columns, 1–90 day clamp and superadmin guard, but aggregates each source table once over a half-open timestamp range and joins the daily aggregates. It does not create indexes or mutate data. Validate plans with representative production-sized data before rollout.
