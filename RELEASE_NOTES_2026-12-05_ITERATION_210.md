# RIM 4.1.8 — Iteration 210

Date: 2026-12-05

## Production rollout — database Iterations 211–216

- Applied `20261205062828_rim_iteration_216_group_role_mutation_serialization`: group role changes now share the parent-row lock with ownership transfer/removal operations, lock the target member row, and reject null or unsupported roles.


- Applied `20261205062548_rim_iteration_215_group_membership_serialization`: owner transfer, member removal and self-leave now lock the parent group before authorization and target-role checks, preventing stale-role races between concurrent group mutations.


- Applied `20261205062300_rim_iteration_213_e2e_group_membership_removal_guard` and `20261205062405_rim_iteration_214_e2e_private_channel_removal_guard`: database-level `BEFORE DELETE` triggers prevent removing members from E2E-required groups and private channels until atomic device-aware key-rotation workflows exist. This is intentionally fail-closed; ordinary non-E2E membership changes are unaffected.


- Applied `20261205055458_rim_iteration_211_production_rpc_hardening`: six RPCs updated for serialized/idempotent channel joins, E2E membership guards, bounded spam-event writes, and single-pass admin analytics aggregation.
- Applied `20261205055739_rim_iteration_212_anon_grant_revoke`: revoked existing `anon` table and sequence privileges in `public`. Catalog verification reports 0 remaining anon table-grant rows and 0 anon sequence grants (previously 532 and 23).
- Six owner-managed default-ACL records remain across tables, sequences and function EXECUTE defaults because Supabase denied changing defaults without owner privileges (`42501`). The failed attempt rolled back; the narrower current-object revocation then applied successfully. Authenticated and service-role grants were not changed.
- Production migration ledger is reconciled: 129 applied versions / 129 local migration files.
- GitHub Actions passed: 968/968 unit/regression tests, 2/2 Signal relay tests, architecture/syntax checks, Cloudflare build, browser smoke, source packaging and release publication.

## Channel invite redemption

Production-read-only review found that the existing `rim_channel_join_invite()` increments invite usage before checking whether the caller is already a channel member. The database trigger already blocks active channel bans; the staged RPC repeats that guard for defense-in-depth.

- Promoted the replacement into production migration Iteration 211; the original staged file remains as a historical proposal snapshot. It locks the invite row before evaluating the usage limit.
- Added a transaction advisory lock keyed by channel and actor to serialize redemptions across multiple invite codes for the same channel.
- Active channel bans are explicitly checked in the RPC as defense-in-depth; the existing database trigger already enforces this invariant.
- Existing members can retry idempotently without consuming an additional use.
- New membership consumes one use only after invite validity and moderation checks; the counter and membership insert remain in the same transaction.
- Added five regression tests for the SQL contract and operation ordering.

## Additional RPC hardening

Read-only review also found that `rim_group_join_invite()` and `rim_group_add_member()` did not enforce the E2E membership-readiness rule used by `rim_group_join_public()`. Existing database trigger `rim_zladen_block_banned_member` already rejects banned group-member inserts, so no ban bypass was demonstrated. The production migration duplicates that ban check for defense-in-depth, locks the group row, and blocks new members while E2E is pending or required until a device-aware join/rekey flow exists.

The authenticated `app_record_spam_event()` RPC accepted unbounded JSONB and had no per-user quota. The production migration caps metadata at 4 KiB, validates event-type length, and serializes a 60-events-per-minute per-user quota using the existing `(user_id, created_at DESC)` index.

## Admin analytics performance

The existing `rim_admin_analytics_timeseries()` ran multiple correlated aggregate subqueries for each day in the requested window. The production replacement performs one grouped scan per source table, uses half-open timestamp ranges and joins the daily aggregates. The response schema, superadmin authorization and 1–90 day limit are preserved. This is a query-shape optimization; production query-plan benchmarking remains required.

## Safety

- Original Iteration 210 SQL proposal files remain under `supabase/archive/unapplied/` as historical snapshots; the RPC logic was promoted to production migration Iteration 211. The separate broad default-privilege change remains unapplied.
- Production catalog checks after Iteration 212 confirmed 0 current anon table grants and 0 anon sequence grants; six owner-managed default-ACL records remain across tables, sequences and function EXECUTE defaults unresolved.
- GitHub Actions verification passed: 968/968 unit/regression tests and 2/2 Signal relay tests; build/package and release publication succeeded.
