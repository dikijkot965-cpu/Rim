# ADR: Type channel scheduled-post reads

- Date: 2026-12-30
- Status: Proposed

## Context

The channel feed repository queried scheduled posts directly. Query-builder construction could throw synchronously, bypassing the repository Result contract.

## Decision

Extract scheduled-post reads into `channel-scheduled-posts.ts` with a narrow structural Supabase query contract. Preserve the scheduled-only filter, ascending `scheduled_at` order, selected columns and existing limit clamp. Normalize synchronous builder exceptions and PostgREST errors.

The generated `.js` runtime is registered in the TypeScript synchronization script.

## Consequences

- Scheduled-post read errors return Result failures.
- Existing query semantics and RLS remain unchanged.
- The module is independently typechecked and regression-tested.

## Verification

Run:

- `npm run sync:typescript`
- `npm run typecheck`
- `node --test tests/channel-feed-repository.test.js`
- `npm test`
