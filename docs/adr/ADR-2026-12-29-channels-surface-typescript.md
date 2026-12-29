# ADR-2026-12-29 — TypeScript ownership of the channels composition surface

- **Status:** Proposed in PR #244; not merged.
- **Date:** 2026-12-29
- **Decision owners:** RIM engineering

## Context

The channels surface was composed in a JavaScript module that constructed the directory, feed, settings and command controllers, installed legacy browser command routes, and owned lifecycle cleanup. This boundary was responsible for preserving controller initialization order and the fail-closed plaintext gate, but it had no compile-time contract for the dependency container or returned controller graph.

The channel feed controller remains JavaScript-only. Migrating the composition boundary must not imply that the feed controller itself has been migrated or that its behavior is now statically checked.

## Decision

Make `src/composition/channels-surface.ts` the source of truth for the channels composition root. Keep `src/composition/channels-surface.js` as the generated ESM compatibility artifact consumed by the existing browser runtime.

The TypeScript boundary describes:
- The composition dependencies and lifecycle/logger ports.
- The channel feed controller methods consumed by the composition root.
- The returned directory, feed, settings, command and create controller graph.
- Moderation, unrestrict and member-role values derived from the command service contracts rather than duplicated string unions.

Preserve the existing order of controller construction and legacy browser route names. Keep plaintext channel operations behind the shared fail-closed policy gate. Do not change database schema, RLS, RPC contracts or E2E cryptography as part of this migration.

## Lifecycle ownership

The create-channel flow wraps the directory's `loadChannels` route so it can mount its controller after directory hydration. The wrapper must be removed when this composition instance is disposed.

Cleanup is conditional on function identity: restore the previously installed route only if the global still points to this instance's wrapper. This prevents a disposed composition from remaining reachable and avoids overwriting a route installed later by another owner. The create-channel open route follows the same ownership rule.

## Compatibility and generated output

The pinned `esbuild` transform in `scripts/sync-typescript-runtime.mjs` generates the JavaScript compatibility artifact. The generated file is committed and must pass the repository's byte-for-byte `--check` gate. Type-only annotations are not a substitute for the runtime artifact.

The legacy channel feed controller is represented by a narrow `ChannelFeedControllerPort`; its implementation remains JavaScript until a separate migration can preserve its DOM, media, publication, reaction and E2E behavior with dedicated regression coverage.

## Consequences

- The composition boundary gains strict TypeScript checking without requiring an immediate rewrite of the feed controller.
- Legacy browser command names and server-side contracts remain unchanged.
- Runtime parity depends on committing generated JavaScript whenever the TypeScript source changes.
- The migration does not claim that all channel controllers are TypeScript-owned.

## Validation

Required checks:
1. `npm run typecheck`
2. `node scripts/sync-typescript-runtime.mjs --check`
3. `node --test tests/channels-surface.test.js`
4. The channel directory/settings/feed regression suites and the repository's full verification workflow.

No production deployment or database migration is part of this decision.
