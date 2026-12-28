# ADR — TypeScript ownership for the music domain

- **Date:** 2026-12-28
- **Status:** Accepted

## Context

Local and cloud music validation and listening statistics were implemented as JavaScript-only domain modules. Their callers are browser JavaScript modules, so replacing their import paths would create unnecessary runtime churn.

The existing validation accepted a file with an empty MIME type and an unrelated extension because the extension check was skipped whenever MIME metadata was empty. Statistics also allowed a negative daily value to reduce the current-day total, despite excluding negative values from the weekly series. Non-finite values could leak into formatted listening and storage values.

## Decision

Make the two pure domain modules TypeScript-owned, retain their .js ESM compatibility entrypoints through the repository's runtime synchronization manifest, and expose explicit input/result contracts. Keep the existing browser-facing exports and normal successful behavior.

Harden the edge cases: validate the extension when MIME metadata is absent, clamp daily counters to non-negative finite values, and treat non-finite formatting inputs as zero.

## Consequences

- Existing JavaScript callers retain their import paths.
- The TypeScript compiler checks the public domain contracts.
- Existing music statistics tests continue to exercise the generated JavaScript runtime.
- New runtime regressions cover empty MIME metadata, negative daily counters, and non-finite formatting values.
- No IndexedDB schema, Storage behavior, provider API, media playback, or backend contract changes.
