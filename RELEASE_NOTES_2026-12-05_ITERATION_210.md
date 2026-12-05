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

## Additional RPC hardening

Read-only review also found that `rim_group_join_invite()` and `rim_group_add_member()` did not enforce the same group-ban and E2E membership-readiness rules as `rim_group_join_public()`. The staged migration now locks the group row, rejects Zladen-banned targets, and blocks new members while E2E is pending or required until a device-aware join/rekey flow exists.

The authenticated `app_record_spam_event()` RPC accepted unbounded JSONB and had no per-user quota. A separate staged migration caps metadata at 4 KiB, validates event-type length, and serializes a 60-events-per-minute per-user quota using the existing `(user_id, created_at DESC)` index.

## Safety

- SQL is under `supabase/archive/unapplied/`; it has NOT been applied to production.
- GitHub Actions verification is pending.
