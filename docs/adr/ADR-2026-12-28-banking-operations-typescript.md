# ADR-2026-12-28 — TypeScript ownership for banking operations

## Status
Accepted.

## Context
RIM's banking operations domain contains policy calculations for credit
affordability, payment calendars, reserve requirements, collateral-backed
refinancing, treasury cashflows, exchange fees, dividends, interbank netting,
risk metrics, deposit settlement and loan late fees. These calculations are
financially sensitive and already rely on integer minor units and BigInt
rounding.

## Decision
Make `src/domain/banking-operations.ts` the source of truth and generate the
existing JavaScript ESM compatibility entrypoint. Define explicit input and
output contracts for every exported operation, plus closed unions for
loan-policy decisions, calendar statuses and risk warnings. Reuse typed
deposit-product and maturity contracts from the banking domain.

Preserve calculation semantics, including half-even rounding, largest
remainder dividend allocation, zero-sum interbank positions, UTC coupon
scheduling and complete 24-hour deposit accrual. Normalize deposit products
before settlement reads optional early-withdrawal penalty fields; this fixes
an existing case where an allowed early withdrawal with an omitted optional
penalty attempted to convert undefined to BigInt instead of using the
product's zero default. Do not change server-side authorization or settlement
responsibilities.

## Consequences
- Existing JavaScript import paths and named exports remain unchanged.
- Financial values remain BigInt minor units or existing decimal strings.
- Decision reasons, payment states and risk warnings are statically checked.
- No SQL migration, RLS policy, ledger RPC, settlement service or persisted
  schema changes.

## Verification
Run strict TypeScript checks, committed runtime parity, banking operations
tests before and after generation, financial integration, security checks and
the full build/regression suite.
