# ADR — TypeScript report service runtime

- Date: 2026-12-29
- Status: Accepted

## Context

The public report service API and its contracts were already TypeScript-owned, but the actual runtime implementation remained JavaScript with a hand-maintained declaration file. This split allowed the implementation to drift from the declared result, database, DOM and lifecycle contracts.

## Decision

Move the report service implementation into strict TypeScript-owned source, make the existing public wrapper import that typed runtime, and generate the established JavaScript ESM compatibility file from the central sync manifest. Remove the now-redundant handwritten runtime declaration file. Keep report reason/type allowlists, self-report prevention, details limits, username normalization, report table payloads, modal delegation and listener disposal behavior unchanged.

## Consequences

The implementation and public API now share the same report contracts. The runtime validates untrusted DOM values and database records at boundaries. No SQL, RLS, moderation policy or forwarding behavior changes.

## Verification

Run the pinned TypeScript compiler, generated-runtime parity, report service unit/hardening/lifecycle tests, report-forward integration tests, security regression and full build suite.
