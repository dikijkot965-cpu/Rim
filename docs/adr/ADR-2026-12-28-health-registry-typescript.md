# ADR-2026-12-28 — TypeScript ownership for health checks

## Status
Accepted.

## Context
The core health registry remained JavaScript-only while neighboring core
contracts were being migrated. Its registration API permits replacing a
check by name, but the original disposer deleted by name alone. As a result,
disposing an older registration could silently delete a newer replacement.

## Decision
Make `src/core/health.ts` the source of truth and retain the generated
JavaScript ESM entrypoint. Add explicit health-check, result and report
contracts. A disposer removes a registration only while the registry still
contains the exact entry it created. Normalize timeout values to finite,
positive values with the existing minimum floor and fallback behavior. Normalize
thrown values into safe string messages.

## Consequences
- Existing import paths and report fields remain compatible.
- Re-registering a name still replaces its previous check.
- Stale disposer calls now return false and cannot remove a newer check.
- Timeout races remain non-cancelling: a timed-out check may continue running
  because the existing callback contract does not accept an AbortSignal.
- No database, auth, E2E or network payload changes.

## Verification
Run strict TypeScript checks, generated-runtime parity, focused health tests,
the full regression suite, browser/security checks and Cloudflare build.
