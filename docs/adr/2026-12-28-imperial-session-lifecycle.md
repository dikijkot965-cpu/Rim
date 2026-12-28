# ADR — Imperial session lifecycle and authorization projection

- Date: 2026-12-28
- Status: Proposed in PR #211

## Context

The imperial session controller publishes role and notification projections into a browser global. The previous implementation dereferenced `window` in the fallback initializer even when the browser global was absent. Its asynchronous reads could also complete after an account switch or controller disposal and overwrite the active account's authorization projection.

## Decision

Move the authoritative implementation to strict TypeScript, preserve the public API and Supabase table/query contracts, make browser-global synchronization a no-op when no window adapter exists, and guard asynchronous role/badge responses with independent request generations plus a current-user check. Disposal invalidates both request generations. Logger failures are isolated from authorization state.

## Consequences

- Server-side and test execution no longer fail when no browser window is available.
- Stale role responses cannot grant or revoke the currently active user's admin projection.
- Stale notification responses cannot overwrite a newer account's badge count.
- Account switches clear the prior account's member-number projection from the browser global, preventing cross-account carry-over.
- Existing browser globals and role semantics remain compatible.
- No database, RLS, or authorization policy is changed; Supabase remains authoritative.

## Verification

Run `npm run typecheck`, `npm run sync:typescript -- --check`, and `node --test tests/imperial-session-controller.test.js tests/admin-command-service.test.js`.
