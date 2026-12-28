# ADR — Calls placeholder and shell modal TypeScript ownership

- Date: 2026-12-28
- Status: Proposed

## Context

The calls page is intentionally a placeholder until call signaling and media infrastructure exist. The global shell modal controller owns the shared modal root and temporarily installs legacy window functions.

## Decision

Make the calls placeholder and shell modal TypeScript sources authoritative with explicit page, document, DOM event and browser-global contracts. Keep the calls UI explicitly non-functional for media. Make modal global registration safe without a browser window and retain ownership-aware restoration of previous global functions.

## Consequences

- Existing calls page copy, modal root ID, backdrop-close semantics, nested settings return callback and legacy global names are preserved.
- Backdrop listeners are removed on replacement, close and disposal.
- No call signaling, media transport, SQL, RLS or deployed infrastructure is introduced.

## Verification

Run the pinned TypeScript compiler, generated-runtime parity, calls/modal controller tests and full repository verification.
