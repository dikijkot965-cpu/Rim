# ADR: Type channel comment read model

- Date: 2026-12-30
- Status: Proposed

## Context

The channel feed repository loaded post comments and then fetched author profiles in a second query. Both query-builder construction and profile lookup could throw outside the Result contract.

## Decision

Extract comment and author-profile reads into `channel-comments-read-model.ts` with a narrow Supabase query contract. Guard both query construction and thenable execution, preserve ascending comment ordering and the configured limit, deduplicate author IDs, and skip profile lookup when no comments are returned.

The generated `.js` runtime is registered in the TypeScript synchronization script.

## Consequences

- Comment loading errors become explicit Result failures rather than escaping as rejected operations.
- Empty comment lists issue only the primary query.
- Existing RLS and database access rules remain unchanged.

## Verification

Run:

- `npm run sync:typescript`
- `npm run typecheck`
- `node --test tests/channel-feed-repository.test.js`
- `npm test`
