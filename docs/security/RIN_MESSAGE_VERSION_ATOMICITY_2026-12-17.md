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

The SQL migration is now tracked at:

`supabase/migrations/20261217040059_rim_rin_message_versions_atomic_rpc.sql`

The production migration inventory includes version `20261217040059`. Live catalog verification confirmed the function is installed as `SECURITY DEFINER`, uses pinned `search_path = pg_catalog, public`, denies EXECUTE to `anon` and `authenticated`, and grants EXECUTE only to `service_role`. The repository Edge Function source calls the RPC and retains a missing-function compatibility fallback. The `rim-rin` Edge Function was deployed as ACTIVE version 12; its live `index.ts` was verified byte-for-byte against the current `main` source, including both transactional RPC call sites and the 1 MiB request-body guard.

## Verification

- Node contract test verifies RPC wiring, staged SQL presence, owner-scoped legacy fallback, and privilege boundaries.
- PostgreSQL 17 integration fixture verifies edit/restore history behavior, privilege boundaries, and rollback of a snapshot when the current-message update fails.
- Full repository CI must pass before this change is treated as verified.
