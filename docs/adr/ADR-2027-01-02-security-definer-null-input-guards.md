# ADR: Fail-closed SECURITY DEFINER RPC inputs

- Date: 2027-01-02
- Status: Applied to the active Supabase project on 2027-01-02 (migration 20270102062304)

## Context

A read-only catalog review of the active Supabase project found 217 SECURITY DEFINER functions in public. Of these, 126 were executable by authenticated, zero by anon, and zero through the PUBLIC ACL. All 217 had an explicit function-level search_path.

The count of authenticated-callable functions is not itself proof of a vulnerability. A lexical triage found three additional callable functions without caller-identity checks; each was inspected and is a STABLE read-only catalog query over active bank, exchange-market, or age-unrestricted marketplace catalogue data. Their access is intentional and they do not mutate private account state. A lexical scan is not a substitute for complete per-function adversarial review.

The targeted source review did confirm NULL-sensitive validation defects. In PL/pgSQL, a condition such as p_action NOT IN (...) evaluates to NULL when the parameter is NULL, so an IF does not enter the rejection branch. In the friend-request RPC, the later CASE treated any non-accept value as rejection. Other RPCs could silently no-op or reach a later constraint error.

The channel invite RPC also lacked an explicit E2E-mode boundary and could attempt to add a user through a bearer invite while a channel was in a pending/required E2E transition.

## Decision

Promote the previously archived input-validation proposal into a versioned migration, but preserve the exact live function contracts rather than copying stale archived definitions:

- Reject missing caller identity, IDs, action and role/state parameters before row lookup or mutation.
- Preserve the live channel role values admin, moderator, and subscriber; do not adopt the stale archived editor value.
- Lock the channel row during moderation and role changes to serialize authorization against concurrent owner/membership changes.
- Reject channel invite redemption for pending or required E2E channels, while retaining the existing ban, expiry, usage-limit and idempotent-member behavior.
- Use CREATE OR REPLACE with each function's existing signature and search_path. Do not issue GRANT/REVOKE statements; PostgreSQL preserves the existing owner and ACLs for a replacement function.

## Dependency security

The repository previously locked @supabase/supabase-js 2.49.8, which resolved @supabase/auth-js 2.69.1. The Auth SDK advisory CVE-2025-48370 affects auth-js versions through 2.69.1; the patch is 2.70.0. The dependency was moved to the exact @supabase/supabase-js 2.50.0 release, which resolves auth-js 2.70.0 and realtime-js 2.11.10. A CI-run npm audit of the full locked dependency graph reported zero vulnerabilities. The project checker now enforces the minimum patched versions.

## Verification

A dedicated PostgreSQL 17 fixture seeds the original function signatures and grants, applies the migration, and verifies:

- NULL action/role/state/identifier rejection.
- Explicit unauthenticated caller rejection.
- Valid friend acceptance, channel role update, moderation kick, bot runtime request, and ordinary invite redemption.
- E2E pending invite rejection without consuming the invite.
- Preservation of SECURITY DEFINER and authenticated-only EXECUTE grants.

The PostgreSQL 17 integration job passed. The migration was then applied to the active Supabase project as version 20270102062304. Post-apply verification confirmed that all six functions remain SECURITY DEFINER, retain their postgres owner, preserve authenticated/service_role EXECUTE grants, and retain their original function-level search_path.
