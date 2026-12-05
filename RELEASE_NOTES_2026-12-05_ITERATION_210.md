# RIM 4.1.8 — Iteration 210

Date: 2026-12-05

## Channel invite redemption

Production-read-only review found that the existing `rim_channel_join_invite()` increments invite usage before checking whether the caller is already a channel member. The database trigger already blocks active channel bans; the staged RPC repeats that guard for defense-in-depth.

- Added a staged replacement that locks the invite row before evaluating the usage limit.
- Added a transaction advisory lock keyed by channel and actor to serialize redemptions across multiple invite codes for the same channel.
- Active channel bans are explicitly checked in the RPC as defense-in-depth; the existing database trigger already enforces this invariant.
- Existing members can retry idempotently without consuming an additional use.
- New membership consumes one use only after invite validity and moderation checks; the counter and membership insert remain in the same transaction.
- Added five regression tests for the SQL contract and operation ordering.

## Additional RPC hardening

Read-only review also found that `rim_group_join_invite()` and `rim_group_add_member()` did not enforce the E2E membership-readiness rule used by `rim_group_join_public()`. Existing database trigger `rim_zladen_block_banned_member` already rejects banned group-member inserts, so no ban bypass was demonstrated. The staged migration now duplicates that ban check for defense-in-depth, locks the group row, and blocks new members while E2E is pending or required until a device-aware join/rekey flow exists.

The authenticated `app_record_spam_event()` RPC accepted unbounded JSONB and had no per-user quota. A separate staged migration caps metadata at 4 KiB, validates event-type length, and serializes a 60-events-per-minute per-user quota using the existing `(user_id, created_at DESC)` index.

## Admin analytics performance

The existing `rim_admin_analytics_timeseries()` ran multiple correlated aggregate subqueries for each day in the requested window. A staged replacement performs one grouped scan per source table, uses half-open timestamp ranges and joins the daily aggregates. The response schema, superadmin authorization and 1–90 day limit are preserved. This is a query-shape optimization; production query-plan benchmarking remains required.

## Safety

- SQL is under `supabase/archive/unapplied/`; it has NOT been applied to production.
- GitHub Actions verification is pending.
