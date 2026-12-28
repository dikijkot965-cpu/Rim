# ADR-2026-12-28 — TypeScript ownership for marketplace service and RPC adapter

## Status
Accepted.

## Context
Marketplace commands span seller registration, product publication, order placement, shipment, escrow completion/cancellation, disputes, moderation, reviews and seller inventory. These flows are sensitive because the application layer must not bypass server-authoritative RPC controls. The JavaScript service also used BigInt's permissive parser for prices and copied arbitrary attribute keys into a normal object.

## Decision
Move the marketplace application service and RPC adapter to TypeScript-owned source files. Preserve every RPC name and payload mapping, define closed unions for categories, moderation decisions and dispute states, and retain authentication checks. Parse prices only as canonical positive decimal integer minor units within signed 64-bit bounds. Reject prototype-sensitive attribute keys before constructing the RPC payload.

## Consequences
- Existing `.js` imports and server-side escrow, stock and dispute authority remain unchanged.
- No direct table writes, client-side ledger mutations or SQL/RLS changes are introduced.
- Runtime tests cover the existing order/dispute/moderation behavior plus the stricter price and attribute validation.
