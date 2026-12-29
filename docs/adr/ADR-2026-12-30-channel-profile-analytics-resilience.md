# ADR: Isolate optional channel profile analytics reads

- Date: 2026-12-30
- Status: Proposed

## Context

The channel profile combines daily statistics with several secondary counts. The previous implementation passed already-constructed query builders into a helper that caught promise rejections. If a query builder threw synchronously while being constructed, the exception escaped before the helper was invoked and rejected the entire profile request.

Analytics tables and PostgREST schema-cache availability can vary between deployments. Their absence must not prevent the channel profile from rendering.

## Decision

Move the optional profile read model into `channel-profile-details.ts`, with a narrow structural client contract. Construct every optional query inside a guarded callback and normalize both synchronous construction errors and asynchronous query failures.

Successful empty count responses preserve the existing zero default. Failed count reads return `null`, distinguishing unavailable statistics from a real zero. Failed daily-stat reads return a typed Result failure; the channel UI displays an explicit unavailable state instead of rendering plausible zero metrics. The main channel shell, membership and post timeline remain strict and are not weakened.

View events are constrained to one per authenticated user/channel/day to reduce trivial counter inflation. The generated `.js` ESM module remains the browser runtime compatibility surface and is registered in `scripts/sync-typescript-runtime.mjs`.

## Consequences

- Optional analytics no longer take down the channel profile when a secondary query fails.
- Callers can distinguish failed counts (`null`) from zero counts.
- The TypeScript boundary is testable without importing the full Supabase SDK type graph.
- This change does not add or apply database migrations and does not claim that missing analytics tables are repaired.

## Verification

Run:

- `npm run sync:typescript`
- `npm run typecheck`
- `node --test tests/channel-feed-repository.test.js`
- `npm test`

Regression cases cover a synchronous query-builder exception and a rejected query promise.
