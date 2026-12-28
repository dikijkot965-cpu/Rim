# ADR — Imperial features controller TypeScript ownership

- Date: 2026-12-28
- Status: Proposed

## Context

The imperial cabinet secondary-feature controller renders bulletin posts, notifications, achievements and member cards. Its JavaScript implementation relied on untyped Supabase response objects and assumed a browser global existed when binding legacy window callbacks.

## Decision

Make `src/application/imperial-features-controller.ts` authoritative and generate the existing JavaScript ESM entrypoint. Define explicit query-builder, authenticated-user, browser-window, modal and notification ports. Narrow Supabase result arrays and nested records before rendering. Keep browser-global registration safe when no window adapter exists and restrict bulletin moderation transitions to approved/rejected.

## Consequences

- Existing database tables, ordering, row limits, DOM selectors, delegated close behavior and legacy window callback names remain unchanged.
- Malformed rows are ignored rather than dereferenced, invalid dates display a neutral placeholder, and unsupported moderation states do not reach the database.
- No SQL, RLS, or deployed infrastructure changes.

## Verification

Run the pinned TypeScript compiler, generated-runtime parity, imperial features regression tests and full repository verification.
