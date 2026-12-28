# ADR — Admin command service TypeScript ownership

- Date: 2026-12-28
- Status: Proposed in PR #211

## Context

The admin application service coordinates privileged platform settings, role changes, user discovery, advertising campaigns, notification campaigns, analytics, notices and session revocation. Its JavaScript boundary had no explicit contracts for authenticated identity, command options or Result-returning operations.

## Decision

Make `src/application/admin-command-service.ts` the authoritative source and generate the existing JavaScript ESM entrypoint through the runtime synchronization manifest. Preserve existing Supabase table names, RPC names and argument keys, storage bucket/path conventions, result shapes, confirmation behavior and public method names. Keep the existing fail-closed confirmation fallback for session revocation.

## Consequences

- Command inputs and adapter options have explicit TypeScript contracts.
- Existing JavaScript imports remain compatible through generated output.
- Supabase remains responsible for authorization and RLS; the client adapter is not treated as an authorization boundary.
- No database schema, financial ledger, campaign RPC, storage policy or deployed resource is changed.

## Verification

Run the pinned TypeScript compiler, generated-runtime parity check, admin command service tests, admin integration tests and the complete repository verification workflow.
