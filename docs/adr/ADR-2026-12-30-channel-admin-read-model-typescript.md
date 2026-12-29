# ADR: Type channel admin read models

- Date: 2026-12-30
- Status: Proposed

## Context

Channel join requests, administrator roster and administrator audit-log reads each performed similar multi-query profile enrichment in the Supabase repository. The methods repeated query construction and profile indexing, and synchronous builder failures could escape the repository Result contract.

## Decision

Extract the three read models into `channel-admin-read-model.ts`. A narrow structural query interface describes the required Supabase operations. Shared helpers normalize limits, deduplicate profile IDs, validate row arrays and safely await query builders. Each read model retains its original ordering, selected columns and Result semantics.

The generated `.js` module is registered in the TypeScript runtime synchronization script and remains the browser runtime compatibility surface.

## Consequences

- Three related read models share one typed boundary and one profile-indexing implementation.
- Synchronous construction failures and asynchronous query failures return Result errors.
- Empty result sets avoid unnecessary profile queries.
- Existing RLS and database authorization remain authoritative; this refactor does not widen access.

## Verification

Run:

- `npm run sync:typescript`
- `npm run typecheck`
- `node --test tests/channel-feed-repository.test.js`
- `npm test`
