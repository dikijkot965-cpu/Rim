# ADR-2026-12-28 — Require conversation security scope for offline cache reads

## Status
Accepted.

## Context
The offline message cache is intentionally restricted to ordinary direct and group conversations with `e2e_mode === "off"`. Its previous read API also accepted a bare conversation ID. That overload did not provide the current conversation security metadata, so it could not establish that the cache remained eligible after a conversation's security mode changed.

## Decision
Require a full conversation record that explicitly satisfies the existing ordinary-conversation policy before opening IndexedDB. Reject bare IDs, secret conversations, E2E-required conversations, channels, and missing user identity at the API boundary.

## Consequences
- The cache can no longer be read using an ID-only call.
- Callers must supply the current conversation projection, including its type and security mode.
- The E2E local message store remains authoritative for encrypted conversations.
- No cache encryption, key-storage, schema, or database migration behavior changes.

## Verification
Run `node --test tests/offline-message-cache-security.test.js` and the full `npm test` suite. The regression test asserts that ineligible reads are rejected before IndexedDB is opened.
