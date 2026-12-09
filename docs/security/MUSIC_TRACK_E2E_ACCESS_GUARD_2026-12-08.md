# Music-track access boundary for secret and E2E conversations — 2026-12-08

## Finding

The production `public.can_access_music_track(uuid)` helper is `SECURITY DEFINER` with `row_security=off` and is executable by `authenticated`. Its live predicate granted a private track to any member of a conversation referenced by `music_track_access`, without checking `conversations.is_secret` or `conversations.e2e_mode`.

The live `music_access_owner_add` INSERT policy also checked track ownership and `granted_by=auth.uid()`, but did not reject a secret or E2E conversation. The `music_access_read` policy exposed the access row to conversation members without the same scope check. A private music asset could therefore be exposed outside the E2E message-encryption boundary if an owner created a conversation-scoped music share to a secret/E2E conversation.

## Production impact check

Read-only production checks found:
- 0 conversation-scoped rows in `public.music_track_access`.
- 0 existing music shares linked to secret or E2E conversations.
- No current track exposure through this path was found during the audit.

The policies are permissive for authenticated users, with a restrictive seed-only session gate. That restrictive gate checks session authorization; it does not enforce the E2E/secret conversation boundary.

## Timestamped migration and restrictive RLS remediation

`supabase/archive/unapplied/20261208191600_rim_music_track_e2e_share_guard.sql`:
- updates `can_access_music_track` so legacy conversation grants are honored only when the target conversation is non-secret and `e2e_mode='off'`;
- blocks new conversation-scoped music grants into secret or E2E conversations with restrictive INSERT/SELECT policies;
- hides legacy secret/E2E conversation grant rows from ordinary conversation members;
- preserves existing permissive owner-add/read policies and the restrictive seed-only session gate instead of replacing them;
- preserves direct user shares and normal group shares;
- preserves the function's authenticated RLS-helper role and revokes execution from `PUBLIC` and `anon`;
- runs a schema/policy preflight and aborts if the reviewed production contract has drifted.

The isolated PostgreSQL 17 fixture `tests/sql/security-music-track-e2e-share-guard.integration.sql` applies this exact timestamped migration and exercises both read and write paths, including legacy rows, secret conversations, E2E-required conversations, normal groups and direct user shares. It also asserts that the new policies are restrictive and the existing permissive policies remain present. The workflow is wired into `.github/workflows/security-sql-integration.yml`. The exact candidate migration passed PostgreSQL 17 integration on [run 48227924434](https://github.com/dikijkot965-cpu/Rim/actions/runs/48227924434), including restrictive-policy and preserved-policy assertions, secret/E2E denial, normal group/direct-user access, and the authenticated runtime-readiness gate.

## Client runtime and signed-URL boundary

The modular player previously generated one-hour signed URLs for every remote track. A signed URL is a bearer capability: Storage authorizes URL creation under the caller's current RLS context, but subsequent downloads using that URL do not re-evaluate conversation membership. A URL already issued can therefore remain usable until expiry after a share is revoked.

The client runtime is being changed to:
- request shared-track discovery only when the migration's authenticated `rim_music_shared_tracks_ready()` compatibility gate exists and returns true; until then it queries only the current user's own tracks, avoiding the still-unsafe legacy helper;
- select rows through RLS without a client-side owner filter after the gate opens, so direct/group shares can enter the recipient's library;
- download a single audio object with the recipient's current JWT immediately before playback instead of creating signed URLs;
- skip cloud-stat updates for tracks owned by another user.

This re-checks Storage RLS when each playback download starts and avoids minting a long-lived URL. It cannot revoke bytes already downloaded into the recipient's browser memory or stop a file that is already playing; access revocation is not retroactive for data already delivered to a client. The player releases the prior remote object URL when switching tracks and releases all object URLs on disposal.

The migration readiness RPC is intentionally a fail-closed rollout gate. If the migration is absent, errors, or returns anything other than `true`, shared discovery stays disabled and the owner-only library remains usable.

## Deployment status

The timestamped candidate remains under `supabase/archive/unapplied/` because the repository enforces exact parity between `supabase/migrations/` and the production migration ledger. The candidate has a PostgreSQL 17 replay fixture but has **not** been applied to production. The executable migration set is now 159/159 after the separate financial-core production migration; the music candidate remains outside the executable migration set. Before promotion, review the candidate against the live catalog, confirm the preflight contract, and apply it through the approved Supabase migration workflow. Until then, do not add conversation-scoped music-track shares to secret or E2E conversations.
