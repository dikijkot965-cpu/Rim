# ADR — TypeScript report-service boundary and submission integrity

- Status: accepted
- Date: 2026-12-27
- Scope: user reports application service

## Context

The report modal attached a delegated click listener every time it opened and never detached it. Reopening the modal could therefore submit multiple reports for one click. Structured report submission also accepted unknown reason/type values and could insert a report without identifying the object being reported. The direct-account form relied on RLS to reject self-target reports instead of returning an immediate user-facing validation result.

## Decision

- Move the implementation into a dedicated runtime module and expose it through a TypeScript-owned public boundary.
- Attach at most one delegated modal listener and detach it on close, modal replacement and service disposal.
- Validate report reason/type against closed unions and require the target identifier corresponding to the selected report type.
- Reject self-target account reports before insertion.
- Bound details to 2,000 characters and normalize database/network exceptions into Result failures.
- Treat notification, logging and modal-close failures as UI side effects; they must not turn a successfully persisted report into a failed result.

## Consequences

The database schema and RLS remain authoritative. Existing report payload fields and public browser entrypoints remain unchanged. The service now provides deterministic validation and listener lifecycle behavior.
