# ADR-2026-12-28 — TypeScript ownership for double-entry journal invariants

## Status
Accepted.

## Context
RIM's pure journal builder validates debit/credit entries per currency and
constructs internal transfer journals with optional fee-revenue postings.
These are financial invariants that should have explicit types while
remaining separate from persistence, authorization and locking.

The module also serializes BigInt minor units as decimal strings for
transport-safe payloads.

## Decision
Make `src/domain/ledger.ts` the source of truth and generate the existing
JavaScript ESM compatibility entrypoint. Define explicit debit/credit unions,
journal entry and journal types, transfer inputs and serialized journal
contracts. Add tests for multi-currency balance, one-sided/unbalanced
currencies, positive amounts, transfer fee postings and serialization
round-trips.

No persistence, authorization, locking, RPC or SQL behavior is moved into
this domain module.

## Consequences
- Existing JavaScript import paths and named exports remain unchanged.
- Currency totals are independently balanced using BigInt minor units.
- Transfer fees remain separately credited to a fee-revenue account.
- Serialized amounts remain canonical decimal strings.
- Server-side transaction and idempotency enforcement remain authoritative.

## Verification
Run strict TypeScript checks, committed runtime parity, journal tests before
and after generation, financial integration, security checks and full build.
