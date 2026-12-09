# RIM 4.1.8 — Iteration 237

Date: 2026-12-10

## Signal peer-verification hardening

- Removed the async Promise executor from the encrypted peer challenge path.
- Centralized completion so ACK, send rejection, timeout and runtime disposal settle only once.
- Guaranteed timer and pending-state cleanup for each terminal path.
- Added privacy-preserving diagnostic dimensions for failure phase and validated error class. Raw error messages and cryptographic data remain excluded.
- Added a regression test for send failure, pending-state cleanup and telemetry field bounds.

## Security and deployment boundaries

- No Signal message/control-frame wire format or cryptographic operation changed.
- No trust decision, membership authorization, plaintext fallback or E2E activation behavior was relaxed.
- No production database migration, user data, key material or Edge Function changed.
- Secondary-device production activation remains disabled pending real browser/Android acceptance.

## Verification

- Iteration 236 baseline: 1,377/1,377 unit/regression tests, 6/6 Signal Relay integration tests and 3/3 Chromium smoke tests passed.
- Iteration 237 CI: pending at source commit creation.
