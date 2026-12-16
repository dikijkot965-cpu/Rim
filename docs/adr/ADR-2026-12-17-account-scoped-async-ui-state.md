# ADR-2026-12-17: Account-scoped asynchronous UI state

## Status
Accepted.

## Context
RIM can change authenticated accounts while conversation loading, message hydration, read-cursor writes, or Realtime subscription teardown is still in flight. A conversation ID or request completion alone does not prove that the result still belongs to the active account. Stale callbacks can otherwise mutate a newly mounted projection or leave old subscriptions attached.

## Decision
- Capture the initiating user ID for every account-sensitive asynchronous projection.
- Validate both request generation and current user ID immediately before committing UI state.
- Give Realtime startup/stop operations a generation token; stale callbacks must no-op.
- Bind read-receipt subscriptions to both conversation ID and user ID.
- Keep single-peer read cursors limited to direct conversations; do not infer universal group/channel read state.
- Keep the original account and navigation result contract; stale open operations return an explicit cancelled/stale result rather than running post-open effects.

## Consequences
- Account switches cannot accept stale projection completions from an earlier account.
- Realtime subscriptions are deterministically replaced and invalidated.
- More explicit regression tests are required for races and cancellation paths.
- This does not replace server-side RLS; database authorization remains authoritative.

## Verification
See tests/account-switch-stale-projection.test.js, tests/conversation-open-service.test.js, tests/conversation-open-coordinator.test.js, and tests/read-receipt-controller.test.js.
