# ADR: TypeScript ownership for community creation composition

- **Date:** 2027-01-02
- **Status:** Accepted

## Context

Community creation spans the DOM modal, legacy browser routes, the group and channel command adapters, optional Zladen profile lookup, and surface lifecycle cleanup. The application-level `CommunityCreationService` already owns input validation and delegates atomic creation to the existing command adapters. The composition layer must not duplicate those rules or broaden client-side database authority.

## Decision

Make `src/composition/community-creation-surface.ts` the authoritative source for the existing JavaScript runtime entrypoint. Define explicit contracts for the browser host, document, lifecycle, logger, profile lookup client, container, and group/channel command ports. Continue delegating domain validation and server mutations to `CommunityCreationService` and the existing command adapters.

The generated `.js` file remains the runtime compatibility entrypoint. No import-path migration or database schema change is required.

## Consequences

- TypeScript checks the composition boundary instead of allowing untyped dependencies to flow through the UI.
- Group/channel command contracts remain owned by the application service.
- The optional Zladen profile lookup remains best-effort; its failure does not invalidate a successfully created community.
- Error diagnostics normalize unknown thrown values without allowing logging or notification failures to interrupt the creation flow.
- The current modal routes and ownership-aware lifecycle cleanup are preserved.

## Validation

Run `npm run typecheck`, `npm run sync:typescript -- --check`, `node --test tests/community-creation-surface.test.js`, and the full project verification workflow.
