# ADR-2026-12-28 — TypeScript ownership for auth-state subscriptions

## Status
Accepted.

## Context
RIM's core auth-state subscription helper was still JavaScript-only while the
surrounding auth entrypoint, form controller, session lifecycle and core
contracts had moved to TypeScript. The helper is shared by browser composition
surfaces and must tolerate Supabase's nested subscription result as well as
small test/runtime adapters.

## Decision
Make `src/core/auth-state-subscription.ts` the source of truth and retain
`src/core/auth-state-subscription.js` as the generated ESM compatibility
entrypoint. Model the Supabase callback, subscription result and logger ports
explicitly without importing Supabase implementation types into the core
layer.

Normalize asynchronous unsubscribe results through `Promise.resolve` so
thenables without a non-standard `catch` member are handled. Make diagnostic
logging best-effort: a broken logger must not interrupt authentication startup
or disposal. Keep disposal idempotent.

## Consequences
- The browser-facing JavaScript import path remains unchanged.
- No Supabase schema, RLS, auth payload, token, or E2E protocol changes.
- Runtime tests cover Supabase and adapter shapes, malformed registrations,
  synchronous and asynchronous cleanup failures, and logger failures.
- Type-level tests verify the public contracts under strict TypeScript.

## Verification
Run `npm run typecheck`, `npm run sync:typescript -- --check`,
`node --test tests/auth-state-subscription.test.js`, `npm test`,
`npm run check`, and the required CI browser/security workflows.
