# ADR — TypeScript ownership for central-bank policy application and persistence boundaries

- **Date:** 2026-12-28
- **Status:** Accepted

## Context

The central-bank policy domain already has pure calculations and an application service/repository boundary. Keeping only the calculation module typed leaves the authorization boundary and RPC payload contract unchecked.

## Decision

Move the application service and Supabase RPC adapter to TypeScript-owned source files. Model the service's authenticated-user dependency, closed appointment-role union, basis-point inputs, repository port and operation result explicitly. Model the repository as a minimal RPC-only structural client; do not expose table CRUD or client-side access to private RCB tables.

The existing JavaScript ESM files remain generated compatibility entrypoints. PostgreSQL RPC functions remain authoritative for RCB appointment and policy permissions.

## Consequences

- Runtime imports remain compatible with existing `.js` specifiers.
- Service validation and repository RPC names/argument contracts are compile-time checked.
- The service continues to fail closed without an authenticated user.
- No RCB SQL migration is promoted, no production policy is activated, and no ledger or customer contract is mutated.
