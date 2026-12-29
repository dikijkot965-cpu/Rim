# ADR — TypeScript recovery codes runtime

- Date: 2026-12-29
- Status: Accepted

## Context

The recovery-code API and service contracts were TypeScript-owned, but the security-sensitive runtime implementation remained JavaScript with a handwritten declaration file. The runtime manages session binding, one-time recovery codes, recovery phrases, seed-only mode and Supabase Auth session exchange.

## Decision

Move the implementation into strict TypeScript-owned source, connect the public wrapper directly to it, generate the existing JavaScript ESM compatibility file from the central manifest, and remove the redundant runtime declaration. Keep the cryptographic phrase implementation, server-side HMAC boundary, token/session handling, account-switch fence, code format checks and endpoint payloads unchanged.

## Consequences

The service's client, session, response and user contracts are checked end-to-end. Untrusted Edge Function responses are narrowed before use. No SQL, Edge Function, hashing, key derivation or recovery-policy changes are included.

## Verification

Run the pinned TypeScript compiler, generated-runtime parity, recovery service tests, recovery security regression tests, full build and security/platform checks.
