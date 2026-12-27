# ADR: TypeScript ownership of core error contracts

- Date: 2026-12-27
- Status: Accepted

## Context

Core errors cross domain and application boundaries. Their JavaScript constructors and normalization helpers did not expose a checked error-options contract.

## Decision

- Make `src/core/errors.ts` authoritative.
- Type the retryability and correlation metadata, preserve unknown error codes without unsafe casts, and accept unknown values at the normalization boundary.
- Preserve native Error causes and existing RimError identity behavior.

## Consequences

- TypeScript consumers can distinguish retryable failures and retain correlation metadata.
- Runtime error names, causes, default code and Russian fallback message remain compatible.
