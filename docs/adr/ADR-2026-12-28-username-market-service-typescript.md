# ADR-2026-12-28 — TypeScript ownership for username marketplace service

## Status
Accepted.

## Context
The username-handle marketplace domain already validates listing ownership and transfer preconditions in TypeScript, but its authenticated application service and RPC adapter remained JavaScript-only. The service also relied on BigInt's permissive string parser, which accepts hexadecimal, signed and whitespace-padded representations that are not canonical decimal minor-unit strings.

## Decision
Move the application service and RPC-only repository to TypeScript-owned source files. Keep the existing JavaScript ESM compatibility paths. Add closed command and repository contracts, preserve server-side authorization and ownership checks, and validate string prices as canonical positive decimal integer minor units bounded by signed 64-bit storage.

## Consequences
- Existing RPC names, payload fields and JavaScript import specifiers remain stable.
- Listing ownership, purchase eligibility, settlement and privileged issuance remain server-authoritative.
- No database schema, ledger or escrow behavior is changed.
- Runtime regressions cover canonical price parsing, authentication, idempotency and RPC mapping.
