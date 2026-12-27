# ADR: TypeScript ownership of EventBus

- Date: 2026-12-27
- Status: Accepted

## Context

The shared synchronous event bus exposed untyped event names and payloads, allowing publishers and subscribers to drift without compiler feedback.

## Decision

- Make `src/core/event-bus.ts` authoritative and generate the existing JavaScript ESM runtime entrypoint.
- Use a generic event map to bind each event key to its payload type.
- Preserve synchronous dispatch, once-before-invocation reentrancy safety, AbortSignal cleanup, async rejection observation and failure isolation.
- Keep the default generic open to string-keyed events for legacy callers.

## Consequences

- Typed consumers receive compile-time checking of event names and payload shapes.
- Existing untyped consumers retain the same runtime API and behavior.

## Verification

Run the event-bus runtime tests, TypeScript typecheck and generated-runtime parity check.
