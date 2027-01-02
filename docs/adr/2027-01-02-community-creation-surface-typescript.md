# ADR: TypeScript ownership of community creation composition

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

The shared group/channel creation modal is an active composition boundary. It coordinates browser globals, persistent modal-root events, DOM form state, optional Zladen profile lookup, lifecycle cleanup, notifications and existing group/channel command adapters. Leaving this boundary JavaScript-only weakens the typed contract between application services and the browser runtime.

## Decision

Make `src/composition/community-creation-surface.ts` the authoritative source and generate `src/composition/community-creation-surface.js` through the existing TypeScript runtime synchronization script. Keep the existing `.js` import path used by the app composition root. Add explicit interfaces for browser, DOM-backed Supabase profile lookup, container, lifecycle, logger and command results. Keep command services responsible for server mutations and modal closure.

## Consequences

- The composition boundary is checked under the repository's strict TypeScript configuration.
- Generated JavaScript remains the browser/Node ESM compatibility entrypoint.
- Static source-contract tests target the `.ts` source; runtime tests continue to import the generated `.js` module.
- No database, RLS, Storage, E2E protocol or production deployment behavior changes.

## Verification

Run `npm run typecheck`, `npm run sync:typescript`, `npm run check`, and `npm test`. GitHub Actions additionally checks generated-runtime parity, browser smoke, build/package and PostgreSQL migration contracts.
