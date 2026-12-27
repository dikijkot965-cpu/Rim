# ADR-2026-12-27: TypeScript tabbar controller

## Status

Implemented on `migration/typescript-tabbar-controller-20261227`.

## Context

The product tabbar repair controller was an untyped JavaScript lifecycle owner. It observes document mutations, schedules repair passes, and subscribes to the window load event. Repeated starts could schedule duplicate timers even though the observer itself was guarded.

## Decision

Move the controller to strict TypeScript with explicit browser ports and preserve the existing JavaScript ESM runtime entrypoint through `scripts/sync-typescript-runtime.mjs`. Make start idempotent, avoid timer duplication, and ensure dispose releases timers, observer and load listener. Mutation-observer setup failures leave the controller usable through its initial install and scheduled repairs.

## Compatibility

- Existing tab IDs, labels, visual order, CSS, and fallback window entrypoints remain unchanged.
- No backend, database, authentication, or message protocol changes.
- The controller remains a browser-only composition component.

## Verification

Run `npm run typecheck`, `npm run sync:typescript`, and `node --test tests/tabbar-controller-runtime.test.js tests/tabbar-controller.test.js`.

## Limitations

This controller repairs tabbar structure and lifecycle only; it does not own navigation destinations or product authorization.
