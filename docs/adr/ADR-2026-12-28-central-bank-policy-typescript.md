# ADR — TypeScript ownership for central-bank policy calculations

- **Date:** 2026-12-28
- **Status:** Accepted

## Context

Central-bank policy calculations were implemented in a JavaScript-only domain module while depending on TypeScript-owned money and banking-operations primitives. The functions are pure calculations, but their public contracts carry materially different units and domains: basis points, integer minor units, calendar timestamps, and ledger-derived reserve positions.

## Decision

Move the policy module to a TypeScript-owned source with explicit input and result contracts. Keep the existing JavaScript ESM path as a generated compatibility entrypoint. Continue using BigInt arithmetic and the shared exact minor-unit parser. Reserve assessments must continue to consume posted-ledger-derived balances supplied by the caller; this module does not write a ledger, mutate bank contracts, or activate staged SQL.

## Consequences

- Existing service imports remain unchanged.
- The compiler checks rate, currency, reserve, and minor-unit contracts.
- Existing runtime tests continue to validate policy corridors, pass-through rounding, liquidity direction, facility quotes, and reserve compliance.
- No SQL migration is promoted, no production policy is activated, and no customer contract or ledger state is changed.
