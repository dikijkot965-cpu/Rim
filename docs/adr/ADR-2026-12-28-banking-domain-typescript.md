# ADR-2026-12-28 — TypeScript ownership for deposit and loan rules

## Status
Accepted.

## Context
RIM's deposit and loan product validation, accrual, amortization and repayment
allocation rules were implemented in an untyped domain module. These functions
operate on integer minor units and BigInt ratios, so their contracts should
make the accepted product states, day-count bases, compounding modes and
repayment methods explicit.

Review also found a duplicated identical boolean validation in loan-product
creation. It had no distinct behavior but obscured the actual validation path.

## Decision
Make `src/domain/banking.ts` the source of truth and generate the existing
JavaScript ESM compatibility entrypoint. Add typed input/output contracts for
deposit products, loan products, maturity values, loan schedules, installments
and repayment allocations. Preserve the existing calculations and validation
messages, while removing the duplicate early-repayment boolean check.

Add type-level and runtime tests for product states, exact interest and
amortization, due-date boundaries, and fee/penalty/interest/principal
allocation.

## Consequences
- Existing JavaScript import paths and named exports remain unchanged.
- Money stays in integer minor units; no floating-point arithmetic is added.
- Existing BigInt half-even rounding and UTC month-end schedule behavior remain.
- The duplicate validation branch is removed without changing accepted inputs.
- No bank service, SQL migration, RLS policy, ledger RPC or persisted schema
  changes.

## Verification
Run strict TypeScript checks, committed runtime parity, banking calculator
tests before and after generation, full banking operations tests, financial
integration, security checks and the complete build/regression suite.
