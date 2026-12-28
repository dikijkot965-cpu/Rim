# ADR-2026-12-28 — Require conversation security scope for offline cache reads

## Status
Accepted.

## Context
The offline message cache is intentionally restricted to ordinary direct and group conversations with `e2e_mode === "off"`. Its previous read API also accepted a bare conversation ID. That overload did not provide the current conversation security metadata, so it could not establish that the cache remained eligible after a conversation's security mode changed.

## Decision
Require a full conversation record that explicitly satisfies the existing ordinary-conversation policy before opening IndexedDB. Reject bare IDs, secret conversations, E2E-required conversations, channels, and missing user identity at the API boundary. Bind AES-GCM ciphertext to the account and conversation identifiers with authenticated additional data, and version that AAD contract. Close an IndexedDB connection if an open request succeeds after the request was already rejected as blocked.

## Consequences
- The cache can no longer be read using an ID-only call.
- Callers must supply the current conversation projection, including its type and security mode.
- The E2E local message store remains authoritative for encrypted conversations.
- The AES-GCM AAD contract is versioned in each message record. Legacy records without the AAD version are treated as cache misses and can be repopulated from the authoritative message source.
- No object-store schema migration is required because the record format is extended with an ordinary structured-clone field.
- A late IndexedDB success after an `onblocked` rejection is explicitly closed.

## Verification
Run `node --test tests/offline-message-cache-security.test.js`, `npm run typecheck`, and the full `npm test` suite. Regression coverage verifies pre-storage authorization rejection, late connection cleanup, and AES-GCM authentication failure when ciphertext is copied to another conversation key.
