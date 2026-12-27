# ADR-2026-12-28 — TypeScript ownership for financial accounts and holds

## Status
Accepted.

## Context
RIM's financial-account domain computes normal-side balances, spendable
balances after active holds, overdraft eligibility and one-way hold state
transitions. These rules sit next to the double-entry ledger and must retain
exact BigInt minor-unit semantics.

## Decision
Make `src/domain/financial-account.ts` the source of truth and generate the
existing JavaScript ESM compatibility entrypoint. Define explicit owner,
account-type, account-status, hold-status and hold-action unions, plus typed
journal entries, hold records, balance snapshots and spend-check results.

Preserve the distinction between pure preflight checks and authoritative
database posting. This module does not reserve funds, persist holds, authorize
users or replace transactional server-side enforcement.

## Consequences
- Existing JavaScript import paths and named exports remain unchanged.
- Account normal sides and balance signs remain explicit and typed.
- Active, unexpired holds continue to reduce available balance.
- Overdraft limits remain opt-in and are checked against the exact available
  balance.
- No SQL, RLS, ledger RPC, persistence or authorization behavior changes.

## Verification
Run strict TypeScript checks, committed runtime parity, financial-domain and
overdraft tests before and after generation, financial integration, security
checks and full build.
