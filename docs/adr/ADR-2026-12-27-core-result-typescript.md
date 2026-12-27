# ADR: TypeScript ownership of the core Result contract

- Date: 2026-12-27
- Status: Accepted

## Context

The core Result helpers are imported across domain, application and Supabase infrastructure modules. Their JavaScript implementation had no checked discriminated-union contract, so TypeScript consumers could not reliably narrow successful values and errors at module boundaries.

## Decision

- Make `src/core/result.ts` the authoritative source for immutable `Result<T, E>` values.
- Preserve the existing `Ok`, `Err` and `fromSupabase` runtime semantics and public ESM names.
- Generate `src/core/result.js` through the existing pinned esbuild compatibility pipeline.
- Model Supabase response data and errors as nullable values and keep the original error object intact.
- Add compile-time positive/negative API tests and runtime tests for immutability and error identity.

## Consequences

- TypeScript consumers gain discriminated-union narrowing at the shared result boundary.
- No caller-visible runtime shape, error normalization, database schema, RLS policy, E2E protocol or network behavior changes.
- Consumers that relied on untyped result values may surface compile errors; those must be fixed at their boundary rather than weakening the shared type.

## Verification

Run:

- `npx --yes --package typescript@5.9.3 tsc --noEmit --project tsconfig.json`
- `node --test tests/result.test.js`
- `node scripts/sync-typescript-runtime.mjs --check`
- `npm run check:syntax`
