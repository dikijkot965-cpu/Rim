# ADR: Type channel post search and pagination reads

- Date: 2026-12-30
- Status: Proposed

## Context

Channel post search and older-post pagination performed Supabase queries and then hydrated media URLs. Query-builder failures could escape the repository Result contract, and cursor validation was embedded in the repository.

## Decision

Extract search and older-post reads into `channel-posts-search-read-model.ts`. Preserve escaped ILIKE patterns, 2–80 character search validation, UUID/timestamp cursor validation, stable timestamp/ID ordering, existing result limits and signed-media hydration through an injected callback.

## Consequences

- Search and pagination query failures return Result errors.
- Existing cursor and search semantics remain unchanged.
- Media hydration remains owned by the repository's existing signing function and is passed as a dependency.
- The module has an independently typechecked generated ESM runtime.

## Verification

Run:

- `npm run sync:typescript`
- `npm run typecheck`
- `node --test tests/channel-feed-repository.test.js`
- `npm test`
