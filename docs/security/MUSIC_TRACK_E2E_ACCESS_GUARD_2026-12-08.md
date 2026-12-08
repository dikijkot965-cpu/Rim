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

## Staged remediation

`supabase/staged/music-track-e2e-share-guard.sql`:
- updates `can_access_music_track` so legacy conversation grants are honored only when the target conversation is non-secret and `e2e_mode='off'`;
- blocks new conversation-scoped music grants into secret or E2E conversations;
- hides those conversation grant rows from ordinary group members;
- preserves direct user shares and normal group shares;
- preserves the function's authenticated RLS-helper role and revokes execution from `PUBLIC` and `anon`.

The isolated PostgreSQL 17 fixture `tests/sql/security-music-track-e2e-share-guard.integration.sql` exercises both read and write paths, including legacy rows, secret conversations, E2E-required conversations, normal groups and direct user shares. It is wired into `.github/workflows/security-sql-integration.yml`; the full workflow passed in run `48134821668`.

## Deployment status

This is deliberately a **staged SQL patch**, not a timestamped Supabase migration. It has not been applied to production. Before deployment, generate the migration using the Supabase CLI, replay it against PostgreSQL 17, compare the exact live schema, verify policy dependencies and run the complete security SQL suite. Until that is done, do not add conversation-scoped music-track shares to secret or E2E conversations.
