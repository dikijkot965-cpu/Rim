# ADR — TypeScript channel directory controller runtime

- Date: 2026-12-29
- Status: Accepted

## Context

The channel directory had typed public controller and repository contracts, but its DOM/event runtime remained JavaScript-only. The runtime owns asynchronous directory reads, category/search/scope filters, action delegation, and request-generation cancellation. Untyped browser events and loosely shaped data could drift from the existing typed repository boundary.

## Decision

Move the complete runtime implementation to strict TypeScript-owned source. Import the shared directory contracts directly, narrow unknown repository results and event targets at the boundary, and keep the JavaScript ESM file as a generated compatibility artifact. Preserve the existing request-sequence fence, DOM selectors, CSS classes, user-facing copy, and action names.

## Consequences

The controller's public methods and rendering helpers become type-checked end-to-end from the composition wrapper through the repository contract. No SQL, RLS, membership mutation, channel publishing, or E2E behavior changes.

## Verification

Run the pinned TypeScript compiler, generated-runtime parity check, channel directory controller and hardening tests, browser smoke tests, and full regression suite.
