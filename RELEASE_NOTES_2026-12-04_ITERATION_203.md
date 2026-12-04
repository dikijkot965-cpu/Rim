# RIM 4.1.8 — Iteration 203 (2026-12-04)

## E2E relay wakeup isolation

- Replaced direct client subscriptions to ciphertext mailbox rows with a separate metadata-only wakeup stream.
- Ciphertext is delivered only by the authenticated Edge Function mailbox pull, which verifies the exact device slot is active, registered and enabled.
- A wakeup that arrives during an in-flight pull now forces one follow-up pull, preventing a mailbox snapshot race.
- Added regression tests for wrong-device wakeups, payload isolation, retry, duplicate wakeups and in-flight delivery races.

## Database rollout

- The migration creating the wakeup table and trigger, and revoking authenticated SELECT on ciphertext envelopes, is prepared separately.
- Apply it only after the new client bundle is deployed; do not activate E2E-required scopes as part of this iteration.
- E2E protocol readiness remains false.
