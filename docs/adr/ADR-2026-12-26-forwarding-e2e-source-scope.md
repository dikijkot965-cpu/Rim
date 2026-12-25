# ADR-2026-12-26: Verify both ends of a server-side message forward

## Status

Accepted

## Context

The legacy forwarding service checked the destination E2E scope before inserting a plaintext copy, but its source guard relied mainly on message-local flags. A row without those flags could still be associated with an E2E-required source conversation. The service must not convert ciphertext or protected conversation content into a server-side plaintext forward.

The picker also attached delegated click/input listeners every time it opened, without removing handlers from a previous open.

## Decision

Before forwarding, the service validates the active source conversation and verifies that the message belongs to it when the row carries a conversation ID. It rejects local-only/encrypted message markers and explicit encrypted payload metadata. For direct and group sources, it queries the E2E scope repository and fails closed if the result is unavailable, malformed, enabled or pending. It then performs the existing destination membership and E2E-scope checks before inserting anything.

The modal picker removes any previous delegated listeners before binding the current root and provides a dispose() lifecycle method.

## Consequences

- Neither source nor destination E2E-required content is copied through the plaintext forwarding path.
- Ordinary verified non-E2E forwarding remains supported.
- Cross-scope E2E forwarding remains explicitly unsupported until the application can decrypt locally and re-encrypt for the destination scope.
- No schema, RLS or Signal protocol changes are made.
- Regression tests cover source E2E rejection, encrypted-row rejection and repeated picker open/disposal.
