# RIM 4.1.8 — Iteration 210

Date: 2026-12-05

## Channel invite redemption

Production-read-only review found that the existing `rim_channel_join_invite()` increments invite usage before checking whether the caller is already a channel member and does not enforce the active channel-ban guard used by `rim_channel_join()`.

- Added a staged replacement that locks the invite row before evaluating the usage limit.
- Added a transaction advisory lock keyed by channel and actor to serialize redemptions across multiple invite codes for the same channel.
- Active channel bans now block invite redemption.
- Existing members can retry idempotently without consuming an additional use.
- New membership consumes one use only after invite validity and moderation checks; the counter and membership insert remain in the same transaction.
- Added five regression tests for the SQL contract and operation ordering.

## Safety

- SQL is under `supabase/archive/unapplied/`; it has NOT been applied to production.
- GitHub Actions verification is pending.
