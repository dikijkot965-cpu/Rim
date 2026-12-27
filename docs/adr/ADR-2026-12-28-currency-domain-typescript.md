# ADR-2026-12-28 — TypeScript ownership for currency and exchange rules

## Status
Accepted.

## Context
RIM's currency definition, issuer authorization, transfer/trading gates and
fixed FX quote calculations were implemented in an untyped domain module.
The neighboring money module already uses BigInt minor units and deterministic
half-even rational arithmetic. Currency contracts are security- and
financially-sensitive because their outputs feed server-authorized financial
operations.

## Decision
Make `src/domain/currency.ts` the source of truth and generate the existing
JavaScript ESM compatibility entrypoint. Define explicit issuer/status
unions, immutable currency and quote shapes, BigInt-compatible amount inputs,
timestamp inputs and exchange result contracts. Keep validation and rounding
behavior unchanged. Add runtime tests for issuer ownership, supply caps,
transfer/trading gates, quote lifetimes, exact large integer calculations,
fees and invalid inputs.

## Consequences
- Existing JavaScript import paths and named exports remain unchanged.
- TypeScript callers receive strict contracts for issuer type, status and
  exchange quote structure.
- Monetary calculations remain in integer minor units with no floating-point
  conversion.
- No SQL migration, RLS policy, ledger RPC, issuance endpoint or persisted
  schema is modified by this source migration.

## Verification
Run strict TypeScript checks, committed runtime parity, focused currency
tests before and after generation, financial migration contracts, full
regression/security checks and Cloudflare build.
