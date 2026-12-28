# ADR-2026-12-28 — TypeScript ownership for the financial Ledger RPC repository

## Status
Accepted.

## Context
The financial application service already exposes a narrow typed `FinancialRepository` port, but its Supabase adapter remained JavaScript-only. This left the adapter's RPC surface, payload fields, Result handling and currency/marketplace operations outside compile-time checking.

## Decision
Move `FinancialLedgerRepository` to TypeScript-owned source and implement the existing `FinancialRepository` interface directly. Preserve the JavaScript ESM entrypoint, RPC identifiers, payload field names, and the `Ok`/`Err` result behavior. Normalize BigInt amounts to decimal strings at the RPC boundary so JSON transport never receives a BigInt value.

## Consequences
- Existing financial service composition and RPC names remain compatible.
- Client-side direct table writes remain prohibited; PostgreSQL remains authoritative for authorization, double-entry balance, idempotency and settlement.
- No SQL, RLS, ledger state or production financial behavior is changed.
