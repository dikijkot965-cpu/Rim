# ADR-2026-12-28 — TypeScript ownership for the Zladen bot lifecycle service

## Status
Accepted.

## Context
The first-party Zladen system bot uses an Edge Function for lifecycle/profile operations and a private avatar bucket for profile images. Its service was JavaScript-only, including response-envelope validation, upload cleanup and in-flight installation coalescing.

## Decision
Move the service to TypeScript-owned source while preserving the `rim-zladen` Edge Function action names and payload shape. Type the function/storage/logger boundaries, keep avatar upload size and MIME restrictions, scope concurrent installation coalescing by authenticated user ID, and make telemetry failures non-fatal.

## Consequences
- Server-side SQL triggers and Edge Function authorization remain authoritative.
- Existing `.js` imports remain generated compatibility entrypoints.
- No Edge Function, SQL, RLS or storage policy is changed.
