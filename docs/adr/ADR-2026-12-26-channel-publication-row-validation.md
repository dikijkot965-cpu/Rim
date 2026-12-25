# ADR-2026-12-26: Isolate malformed channel publication rows

## Status

Accepted

## Context

The channel publication renderer receives database-derived post and reaction collections. The previous implementation assumed every item was a valid object and that collection values were iterable arrays. A null/primitive row or malformed date could throw while rendering the feed.

## Decision

Move the pure renderer to strict TypeScript. Validate collection shapes, narrow post/reaction/profile/channel records at runtime, ignore malformed collection rows, and safely parse dates. Keep E2E UI suppression, manager action visibility, escaping, date grouping and media rendering behavior.

## Consequences

The publication list is resilient to malformed persisted data and receives compile-time option contracts plus runtime regression coverage. No schema or authorization semantics change.
