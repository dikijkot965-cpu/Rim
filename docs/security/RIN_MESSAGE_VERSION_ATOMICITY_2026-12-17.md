# RIN message revision atomicity — 2026-12-17

## Problem

The original `edit_message` and `restore_message_version` Edge Function paths performed revision snapshot inserts and current-message updates as separate PostgREST requests. A failure between those requests could leave a partially applied revision. Concurrent edits could also calculate the same next revision number.

## Implemented source path

- `supabase/functions/rim-rin/index.ts` now calls `rim_rin_mutate_message_version` for edit and restore operations.
- The RPC locks the owner-scoped message row with `SELECT ... FOR UPDATE`, computes the next revision while holding that lock, inserts immutable snapshots, and updates the current message in one PostgreSQL transaction.
- The RPC returns only `id`, `role`, `content`, and `created_at`.
- Execution is revoked from `PUBLIC`, `anon`, and `authenticated`; only `service_role` receives EXECUTE.
- The Edge Function retains its existing PostgREST implementation only as a compatibility fallback when the RPC is not installed (PostgREST missing-function response). Other RPC errors are surfaced and do not silently fall back.

## Deployment boundary

The SQL candidate is intentionally stored at:

`supabase/archive/unapplied/20261217090000_rim_rin_message_versions_atomic_rpc.sql`

It is **not applied to production** and is not part of the production migration ledger. Until it is promoted through the normal migration review/deployment process, the Edge Function uses the compatibility path. Once the RPC is installed, the same Edge Function source automatically takes the transactional path.

No production database migration or Edge Function deployment was performed as part of this source change.

## Verification

- Node contract test verifies RPC wiring, staged SQL presence, owner-scoped legacy fallback, and privilege boundaries.
- PostgreSQL 17 integration fixture verifies edit/restore history behavior, privilege boundaries, and rollback of a snapshot when the current-message update fails.
- Full repository CI must pass before this change is treated as verified.
