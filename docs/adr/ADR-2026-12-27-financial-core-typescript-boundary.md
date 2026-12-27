# ADR: TypeScript boundary for FinancialCoreService

- Date: 2026-12-27
- Status: Accepted

## Context

FinancialCoreService is the application boundary for wallet, transfer, holds, currency issuance, cash-request administration, and exchange operations. Its public contract contains several safety-critical invariants: authentication must be present, money must remain integer minor units, amounts must fit PostgreSQL signed bigint, idempotency keys must be bounded, and cash/exchange operations must use closed sets of values.

## Decision

Make the TypeScript sources for both FinancialCoreService and exact money arithmetic authoritative, generating the JavaScript compatibility entrypoints through `scripts/sync-typescript-runtime.mjs`.

The money domain uses BigInt-backed integer arithmetic, bounded fraction precision, same-currency operations, and deterministic half-even ratio rounding. The service public API uses explicit input types, integer-only minor-unit inputs, and closed unions for cash directions, payment methods, request states, review decisions, and order sides. The legacy repository adapter remains an opaque RPC boundary; it does not become an authorization authority.

## Security and consistency

- PostgreSQL remains authoritative for role checks, ownership, idempotency, ledger balance, holds, and settlement.
- Client-side validation rejects malformed inputs early but never grants permissions.
- Both `LUN` (legacy platform ticker) and `LUNA` are reserved from private issuance to avoid creating a user currency that collides with the platform's documented legacy ticker.
- Cash instructions accept only the two supported transfer methods.
- No database schema, RPC name, cryptographic behavior, or real-money rail is changed by this migration.

## Verification

The TypeScript contract test checks valid usage and compile-time rejection of floating-point minor units and unsupported order sides. Existing financial service and PostgreSQL integration tests remain the runtime acceptance gate.
