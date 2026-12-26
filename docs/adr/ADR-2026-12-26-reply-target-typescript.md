# ADR-2026-12-26: TypeScript reply-target controller

## Status

Proposed in `migration/typescript-connection-status-20261226`.

## Context

The reply-target controller locates a message by converting both the requested identifier and each row identifier to strings. Without a guard, a missing input and a malformed row with no ID both stringify to `"undefined"`, potentially selecting an invalid reply target.

## Decision

Migrate the controller to strict TypeScript with explicit message, callback and DOM contracts. Reject null and blank identifiers before searching, and only compare rows whose IDs are present. Preserve the existing composer reply-bar and focus behavior.

## Compatibility

- Existing string and numeric message IDs remain supported.
- The JavaScript ESM import path remains available through generated runtime synchronization.
- The existing no-op callback fallback remains for legacy composition compatibility.
- No database, message wire-format or send semantics change.

## Verification

Run `npm run typecheck`, `npm run sync:typescript`, and `node --test tests/reply-target-controller.test.js`.
