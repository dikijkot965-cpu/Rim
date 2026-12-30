# ADR: TypeScript ownership for the local E2E timeline adapter

- **Date:** 2026-12-30
- **Status:** Accepted
- **Context:** The E2E timeline adapter converts decrypted device-local records into the existing RIM timeline shape. It must preserve explicit local-only/encrypted markers so these records cannot be confused with server-backed plaintext messages.
- **Decision:** Make `src/security/e2e/e2e-timeline-adapter.ts` the source of truth and register the existing JavaScript path as generated runtime output. Export explicit input/output contracts for local records and timeline rows.
- **Safety:** Preserve the local-only, encrypted, direction, outbox-pending and outbox-failed markers; preserve local-record precedence over same-ID server placeholders; do not add server writes, receipts or mutation paths.
- **Correctness:** Treat epoch timestamp zero as valid. Replace invalid or out-of-range dates with the current time instead of allowing `toISOString()` to throw.
- **Validation:** Run pinned TypeScript compilation, generated runtime parity, E2E timeline adapter tests, full unit/regression suite and browser/build checks.
- **Limitations:** No cryptographic primitive, key store, Signal session, database schema or network protocol is changed.
