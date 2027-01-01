# ADR — TypeScript ownership for the feature composition boundary

- Date: 2026-12-30
- Status: Accepted
- Scope: Lite Writer, Favorites and local music composition only

## Context

The feature workspaces already had isolated owners, but their composition boundary remained JavaScript. That boundary installs browser-global routes, moves the music root into the active section, and connects message actions to Favorites. Untyped inputs at this layer made the browser compatibility surface difficult to review and allowed arbitrary message and route shapes to cross into feature modules.

## Decision

Make `src/composition/features-surface.ts` the authoritative source and generate the existing `.js` ESM entrypoint through `scripts/sync-typescript-runtime.mjs`.

The boundary declares authenticated user and message identity contracts, optional conversation-list activity hooks, logger and lifecycle ports, and the browser-global routes installed by the composition root. Existing feature modules remain the owners of their behavior; the composition boundary does not duplicate persistence or UI logic.

The composition boundary records the previous owner of each installed browser-global route. On disposal it restores a previous value only when the route still points to this instance's handler, avoiding stale callbacks and avoiding overwriting a later owner. The feature ownership marker follows the same prior-state restoration rule.

## Compatibility

- Existing import path `src/composition/features-surface.js` remains unchanged.
- Existing browser-global route names and DOM IDs/classes remain unchanged.
- Existing Supabase tables, queries, storage, message payloads and E2E behavior are unchanged.
- No SQL migration or production configuration change is required.

## Verification

- `tsconfig.json` includes the public API contract test at `tests/types/features-surface.typecheck.ts`.
- `tests/features-surface.test.js` checks prior-route restoration and protects routes installed later by another owner.
- The TypeScript migration workflow checks strict compilation, focused runtime regressions and generated JavaScript parity.
- `tests/regression-bootstrap-music-102.test.js` now checks route registration rather than requiring direct assignment syntax, preserving the behavioral contract across composition refactors.
- No new browser E2E test is claimed.

## Limitations

The imported Favorites, Lite Writer and local music implementations remain JavaScript modules. This migration types only their composition boundary; it does not claim those feature implementations are fully migrated.
