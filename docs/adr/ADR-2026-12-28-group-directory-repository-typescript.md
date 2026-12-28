# ADR-2026-12-28 — TypeScript ownership for the public group-directory RPC repository

## Status
Accepted.

## Context
The public group catalogue is returned by an authenticated-only SECURITY DEFINER RPC. The JavaScript adapter additionally filters private, secret and E2E-required groups and signs optional avatar URLs, but its projection and storage response contracts were untyped.

## Decision
Move the read-only adapter to TypeScript-owned source. Keep the existing RPC name and payload. Type the RPC and signed-avatar boundaries, validate group IDs, normalize E2E mode case-insensitively, and fail closed for boolean, string or numeric representations of private/secret flags. Avatar signing remains optional and must not make the catalogue unavailable.

## Consequences
- No direct table reads or writes are introduced.
- PostgreSQL authentication and row authorization remain authoritative.
- Existing `.js` imports remain generated compatibility entrypoints.
