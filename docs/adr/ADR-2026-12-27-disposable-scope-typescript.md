# ADR: TypeScript ownership of DisposableScope

- Date: 2026-12-27
- Status: Accepted

## Context

DisposableScope owns listeners, observers, timeouts and asynchronous cleanup callbacks across UI/application lifecycles. Its JavaScript API did not expose typed contracts for disposers or observer targets.

The previous observer cleanup always called `disconnect()`. For observers supporting `unobserve(target)`, releasing one registration could unintentionally stop observation of every other target managed by the same observer.

## Decision

- Make `src/core/disposable-scope.ts` authoritative and generate the existing JavaScript ESM runtime entrypoint.
- Define explicit disposer, observer and options interfaces.
- When the observer supports `unobserve`, release only the target registered by that scope entry. Retain `disconnect` as the fallback for observer APIs without per-target release.
- Preserve reverse-order disposal, idempotency, async error reporting and existing public fields.

## Consequences

- ResizeObserver-like multi-target usage no longer loses unrelated observations when one target is released.
- MutationObserver-style implementations continue to use disconnect semantics.
- Existing runtime API remains source-compatible.

## Verification

Run the disposable-scope runtime tests, TypeScript typecheck and generated-runtime parity check.
