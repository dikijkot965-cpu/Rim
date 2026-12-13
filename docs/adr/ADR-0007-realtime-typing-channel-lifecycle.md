# ADR-0007: Fail-safe Realtime typing channel lifecycle

- Status: Accepted
- Date: 2026-12-13
- Scope: Client-side conversation typing/presence controller.

## Context

Typing channels are replaced during conversation switches and can fail while being created or subscribed. A failure after a channel object is allocated must not leave a partially registered channel behind or leave the shared connection indicator in a reconnecting state owned by a failed bind. Broadcast adapters can also throw synchronously in addition to returning rejected promises.

## Decision

- Treat channel creation, handler registration, and subscription as one guarded setup operation.
- If setup fails, attempt to remove the partially created channel.
- Clear the active conversation and reconnecting indicator only if the failed bind still owns the current bind sequence and conversation.
- Keep stale-bind checks before adopting a channel.
- Contain both synchronous send exceptions and asynchronous send rejections; report them through the controller logger rather than allowing them to interrupt composer input.

## Consequences

- Failed setup returns `false` and does not publish a partially configured channel as active.
- A newer conversation bind retains ownership of connection state even if an older setup fails late.
- Broadcast transport failures are observable in diagnostics but do not break message composition.
- Cleanup is best-effort; the controller does not claim that a remote channel was removed if the client removal API itself fails.

## Verification

Regression tests assert partial-channel removal, reconnect-state reset, no active channel after setup failure, and containment of synchronous broadcast exceptions. The full unit/regression and browser build workflows verify integration with the existing application.
