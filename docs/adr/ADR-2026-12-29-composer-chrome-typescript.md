# ADR — TypeScript composer chrome boundary

- Date: 2026-12-29
- Status: Accepted

## Context

The composer chrome controller was a JavaScript-only boundary between the classic bootstrap and the modular messaging UI. It interacts with browser globals, DOM controls, asynchronous send behavior, and mobile focus/resize behavior. Calls may occur in tests or bootstrap sequences where browser globals are not yet available.

## Decision

Make the controller TypeScript-owned with explicit structural ports for the document, window, controls, events and logger. Keep the existing JavaScript ESM file as a generated compatibility artifact. Treat hook installation as retryable: each DOM control receives its own binding marker so a later call can attach controls that were not mounted during the first call without duplicating listeners on already-bound controls.

## Consequences

The global bridge names and DOM selectors remain unchanged. The controller remains limited to input chrome; message mutation, upload, voice capture and persistence remain in their existing owners. No database, RLS, Signal Protocol or message format changes are introduced.

## Verification

Run the pinned TypeScript compiler, generated-runtime parity check, composer unit tests, voice-message integration tests, channel legacy integration tests and the complete unit regression suite.
