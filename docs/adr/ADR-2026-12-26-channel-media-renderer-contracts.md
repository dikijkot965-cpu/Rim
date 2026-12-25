# ADR-2026-12-26: Type and validate channel media rendering inputs

## Status

Accepted

## Context

Channel publication rendering receives attachment metadata from persisted data and external media sources. The previous renderer used optional property access, but malformed primitive/null rows were not covered by an explicit contract and could cause inconsistent rendering behavior.

## Decision

Move the pure media renderer to strict TypeScript. Narrow post and attachment records at runtime before reading their fields. Preserve the existing URL allowlist, HTML escaping, media-kind detection, native controls, file-size presentation and legacy single-image fallback.

Malformed attachment rows produce the existing unavailable placeholder rather than throwing or creating markup from untrusted values.

## Consequences

The renderer is covered by compile-time input contracts and malformed-row regressions. No SQL, RLS, Storage policy, Signal protocol or message payload changes are required.
