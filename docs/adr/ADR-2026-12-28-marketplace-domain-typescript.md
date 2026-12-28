# ADR — TypeScript ownership for marketplace domain rules

- **Date:** 2026-12-28
- **Status:** Accepted

## Context

Marketplace product validation and username-handle listing rules were JavaScript-only domain modules despite depending on TypeScript-owned money and username primitives. The product validator converted values directly with BigInt(), which accepts booleans and non-canonical integer strings even though the rest of the financial domain requires canonical integer minor units.

## Decision

Move both modules to TypeScript-owned sources and keep the existing JavaScript ESM import paths through the runtime synchronization manifest. Use the shared exact-integer parser for product prices. Keep seller-ownership checks, buyer-only review checks, moderation state checks, RIN age eligibility, and explicit checkout restrictions intact.

## Consequences

- Existing application imports remain unchanged.
- Public input/result contracts are checked by the pinned TypeScript compiler.
- Product prices reject booleans, floating-point values, unsafe numbers, and non-canonical integer strings.
- RIN remains unable to submit orders or access age-restricted items as a minor; server-side authorization remains authoritative.
- No SQL schema, escrow workflow, payment execution, or deployment behavior changes.
