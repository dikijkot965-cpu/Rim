# ADR-2026-12-26: TypeScript connection-status controller

## Status

Proposed in `migration/typescript-connection-status-20261226`.

## Context

The connection indicator combines browser connectivity hints with the active Realtime transport state. Its online/offline listeners are lifecycle resources. A partial registration or cleanup exception must not leave the controller falsely marked as bound or prevent attempts to release the other listener.

## Decision

Move the controller to strict TypeScript with explicit document, window and logger ports. Preserve the existing JavaScript ESM import path by generating it from the TypeScript source through the runtime synchronization manifest.

Listener registration is treated as one transaction: attach `online`, then `offline`; if either attachment fails, roll back any successful earlier attachment. Set `bound` only after both registrations succeed. Disposal marks the controller unbound first and attempts both removals independently. Per-listener attachment flags retain failed cleanup state; a later bind retries cleanup before registering again, preventing duplicate subscriptions after a failed rollback.

## Compatibility and safety

- The status precedence remains offline, reconnecting, online, unknown.
- The browser `online` event does not clear the reconnecting state; only the existing Realtime lifecycle may confirm recovery.
- Missing event APIs leave the controller unbound.
- Logger failures are contained and cannot break listener cleanup.
- No database schema, RLS, Realtime payload, or message wire-format changes.

## Verification

Run `npm run typecheck`, `npm run sync:typescript`, and `node --test tests/connection-status-controller.test.js`. The TypeScript migration workflow also executes the existing compatibility entrypoint before and after generation.

## Limitations

This change hardens browser event listener lifecycle only. It does not certify the underlying Supabase Realtime connection or replace the transport's subscription-status callback.
