# ADR: TypeScript ownership of runtime configuration

- Date: 2026-12-27
- Status: Accepted

## Context

Runtime configuration is read from the document dataset and window fallbacks. Invalid numeric strings previously propagated NaN into request timeout and page-size configuration.

## Decision

- Make `src/core/config.ts` authoritative and define the immutable configuration snapshot.
- Keep existing credential precedence and defaults.
- Fall back to the documented defaults when numeric configuration is non-finite; reject non-positive request timeouts; keep page-size clamping between 20 and 100.

## Consequences

- Invalid deployment metadata no longer propagates NaN into request scheduling or pagination.
- Existing valid configuration values and public object fields remain unchanged.
