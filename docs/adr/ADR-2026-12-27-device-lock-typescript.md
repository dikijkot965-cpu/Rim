# ADR: TypeScript device lock and serialized verification

- Date: 2026-12-27
- Status: Accepted

## Context

The local device lock derives a salted PBKDF2 verifier and persists failed-attempt backoff. Concurrent calls to `verifyCurrent` could all pass the rate-limit check before any failed attempt was persisted, causing multiple failures to collapse into one counter increment and weakening the progressive retry delay. Malformed persisted salt/verifier strings could also cause an uncontrolled exception during byte parsing.

## Decision

1. Move the DeviceLockService implementation into `device-lock-service-runtime.ts` and keep `device-lock-service.js` as a generated compatibility re-export.
2. Serialize verifier checks through a promise queue so each failed attempt observes the prior attempt's updated counter and block deadline.
3. Validate persisted salt and verifier encoding before PBKDF2 derivation. A malformed verifier fails closed with a controlled error; it does not silently disable the configured lock.
4. Keep PBKDF2-SHA256 at the existing iteration count and preserve the persisted v1 record format, including legacy eight-digit PIN compatibility.
5. Keep the local lock explicitly separate from Supabase authentication and server-side authorization.

## Consequences

- Existing callers retain the same import and class API.
- Concurrent incorrect attempts are counted independently and cannot bypass the local retry delay.
- Corrupt lock records remain locked rather than being silently interpreted as an absent lock.
- No database, RLS, authentication, message-delivery, or E2E cryptographic behavior changes.

## Verification

Run `npm run typecheck`, `node --test tests/device-lock-service.test.js`,
`npm run check:syntax`, and the repository verification workflow.
