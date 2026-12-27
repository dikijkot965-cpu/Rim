# ADR-2026-12-28 — TypeScript ownership for exchange order matching

## Status
Accepted.

## Context
RIM's deterministic limit-order matching engine was implemented in an untyped
domain module. The algorithm enforces price-time priority, execution at the
older resting order's price, expiry filtering, batch consistency and
self-trade prevention. Its outputs are later consumed by separate ledger and
transaction responsibilities.

## Decision
Make `src/domain/exchange-order-book.ts` the source of truth and generate the
existing JavaScript ESM compatibility entrypoint. Define explicit order-side,
input, normalized order, fill, self-trade-prevention and result contracts.
Preserve existing matching behavior and add tests for deterministic
same-timestamp ID tie-breaking and non-mutation of caller-owned orders.

The module remains a matching calculation only. It must not reserve balances,
transfer securities, settle trades, charge fees or persist order state.

## Consequences
- Existing JavaScript import paths and named exports remain unchanged.
- Order inputs and outputs have explicit BigInt minor-unit and timestamp types.
- The matching engine remains isolated from ledger and settlement side effects.
- Deterministic tie-breaking and immutable output behavior receive direct
  regression coverage.

## Verification
Run strict TypeScript checks, committed runtime parity, order-book tests
before and after generation, financial integration, security checks and the
full build/regression suite.
