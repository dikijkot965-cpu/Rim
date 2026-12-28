# ADR-2026-12-28 — TypeScript ownership for banking application and RPC repository

## Status
Accepted.

## Context
The bank application service and Supabase adapter were JavaScript-only while the deposit/loan domain and financial operations already had TypeScript-owned contracts. That left command boundaries, staff roles, status transitions, idempotency keys and minor-unit values outside strict checking.

## Decision
Make `src/application/banking-service.ts` and `src/infrastructure/supabase/banking-repository.ts` authoritative. Preserve the existing `.js` ESM entrypoints as generated compatibility artifacts. Use closed unions for staff roles, bank statuses, product types, product statuses and loan decisions. Keep monetary command values in integer minor units, enforce the existing signed-64-bit ceiling before RPC calls, and keep the repository RPC-only.

## Consequences
- Existing runtime import paths and RPC names/argument mappings remain unchanged.
- Authenticated-user checks remain at the application boundary; PostgreSQL RPCs remain authoritative for privileged actions.
- No direct table writes, schema changes, RLS changes or ledger settlement bypasses are introduced.
- Runtime tests continue to validate command validation and exact integer serialization.
