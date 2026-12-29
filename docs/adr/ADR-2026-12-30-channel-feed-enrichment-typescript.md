# ADR: Type the channel feed enrichment read boundary

- Date: 2026-12-30
- Status: Proposed

## Context

Channel feed enrichment fetched reactions, poll votes and author profiles in one repository method. The method constructed Supabase query builders before any guarded promise boundary, so a synchronous adapter/schema failure could escape instead of being normalized to the repository's Result contract.

## Decision

Extract the read model into `channel-feed-enrichment.ts` with a narrow structural query contract. Each optional query is built inside a guarded callback. Synchronous construction failures, resolved PostgREST errors and rejected thenables are normalized consistently. Empty identifier lists do not issue queries, and duplicate identifiers are removed before requests.

The generated `.js` ESM module is registered in the TypeScript runtime synchronization script and remains the browser compatibility surface.

## Consequences

- Enrichment query failures return an explicit Result error rather than an unhandled rejection.
- Empty lookups avoid unnecessary requests.
- The repository delegates to a small, independently testable TypeScript boundary.
- The underlying Supabase tables, policies and API contracts are unchanged.

## Verification

Run:

- `npm run sync:typescript`
- `npm run typecheck`
- `node --test tests/channel-feed-repository.test.js`
- `npm test`
