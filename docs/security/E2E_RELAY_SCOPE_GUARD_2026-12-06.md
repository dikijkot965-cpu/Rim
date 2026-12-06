# E2E relay scope guard — production audit — 2026-12-06

## Confirmed production finding

### RIM-SEC-2026-004 — Relay authorization accepts ordinary non-E2E conversations

- **Severity:** Medium (prekey-consumption / relay-spam / metadata exposure risk)
- **Affected database functions:** `public.rim_e2e_assert_shared_scope_membership()`, `public.rim_e2e_users_share_scope(uuid, uuid)`
- **Affected triggers:** `rim_e2e_prekey_shared_scope_guard` on `rim_e2e_relay_prekey_fetch_limits`; `rim_e2e_envelope_shared_scope_guard` on `rim_e2e_relay_envelopes`
- **Production verification:** Supabase project `xxvcsaomkyknudoaixbs`, PostgreSQL 17.11.

The live trigger function authorizes relay operations when two users share any direct conversation, any private group, or any private channel. It does not check that a direct conversation is marked secret or that the scope's `e2e_mode` is `pending` or `required`.

The live `rim_e2e_users_share_scope` helper uses the same broad membership test. The Edge Function uses this helper for peer identity/device lookups; prekey bundle fetches and envelope inserts are protected by the database triggers.

The latest device-readiness RPC separately rejects ordinary direct conversations unless `is_secret = true`. This means the relay authorization boundary and the readiness boundary currently enforce different scope definitions.

### Impact

An authenticated user who shares an ordinary non-E2E direct conversation, private group, or private channel with another user can attempt relay operations through the authenticated Edge Function even though the scope is not E2E-enabled.

The prekey RPC consumes one-time EC/KEM prekeys after its rate-limit insert. This creates an avoidable prekey-consumption and mailbox-spam surface for non-E2E conversations. Peer identity/device metadata can also be queried through the broad shared-scope helper.

This is not a private-key disclosure or plaintext compromise. The relay payload remains ciphertext, and the Edge Function still validates the caller's JWT and sender identity.

## Prepared remediation

The staged SQL patch in `supabase/archive/unapplied/20261206072500_rim_e2e_relay_enabled_scope_guard.sql` changes both authorization helpers to require:

- Direct conversation: `is_secret = true` and `e2e_mode IN ('pending','required')`.
- Group: `is_private = true` and `e2e_mode IN ('pending','required')`.
- Channel: `is_public = false` and `e2e_mode IN ('pending','required')`.

The trigger function also takes a `FOR SHARE` lock on the parent scope row. Existing activation and member-removal functions lock the same row for update, so relay writes serialize with those transitions instead of relying on a stale membership snapshot.

The migration preserves the existing service-role-only execution grants.

## Regression expectations

1. Normal direct conversation (`is_secret = false`, `e2e_mode = off`) rejects prekey fetch and envelope insertion.
2. Secret direct conversation with E2E required accepts relay operations.
3. Private group in pending or required state accepts relay operations.
4. Private group with E2E off rejects relay operations.
5. Private channel in pending or required state accepts relay operations.
6. Public channel and private channel with E2E off reject relay operations.
7. Membership removal and scope activation serialize against relay inserts.
8. Service-role-only function grants remain unchanged.

## Deployment status

The SQL patch is staged but **not applied to production**. The Supabase CLI is unavailable in this execution environment, and no paid database branch was created. Before deployment, validate the SQL against a disposable PostgreSQL/Supabase database, generate the official migration entry, update the migration ledger, run Supabase advisors, and then apply the migration through the normal release process.
