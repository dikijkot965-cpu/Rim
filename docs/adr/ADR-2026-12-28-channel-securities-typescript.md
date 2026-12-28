# ADR-2026-12-28 — TypeScript ownership for channel securities

## Status
Accepted.

## Context
Channel securities span equity/bond definitions, exact coupon and ownership arithmetic, authenticated issuance/trading commands, order expiry, and Supabase Realtime quote subscriptions. The service and RPC adapter were JavaScript-only, leaving order sides, instrument types, coupon terms, and callback lifecycles untyped. JavaScript date parsing also normalizes impossible calendar dates such as February 31 into March rather than rejecting them.

## Decision
Move the channel securities domain, application service and RPC-only repository to TypeScript-owned modules. Preserve existing JavaScript ESM entrypoints and every RPC name/payload. Define closed unions for instrument types, order sides and security statuses; type the Realtime subscription/disposal contract. Validate ISO calendar components before accepting bond maturity or order-expiry dates.

## Consequences
- Cash and securities settlement remain server-authoritative in PostgreSQL.
- No staged SQL is promoted and no production securities or bond obligation is activated.
- Realtime remains read-only and exposes only quote ticks.
- Runtime regressions cover impossible date rejection and existing exact-money/order behavior.
