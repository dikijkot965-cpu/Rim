# ADR-2026-12-26: Validate channel-feed rendering helper inputs

## Status

Accepted

## Context

The channel feed calls reaction categorization and aggregation helpers with values originating in persisted and runtime data. The previous reaction helper invoked `codePointAt` without checking the value's type, so a malformed/null value could throw during rendering.

## Decision

Move the helpers to strict TypeScript and validate at runtime:

- Non-string or empty reaction values map to the neutral `symbols` category.
- Aggregation accepts arrays only and ignores null/primitive rows.
- Numeric strings and null values preserve the existing aggregation semantics.
- HTML escaping remains a pure string conversion helper.

## Consequences

The feed rendering path is resilient to malformed helper inputs, with runtime regression and compile-time contract coverage. No schema, RLS or E2E changes are required.
