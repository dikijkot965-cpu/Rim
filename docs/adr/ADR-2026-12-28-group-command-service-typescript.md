# ADR — Group command service TypeScript ownership

- Date: 2026-12-28
- Status: Proposed in PR #211

## Context

Group creation and membership mutations are already exposed through stable Supabase RPC contracts and existing UI entrypoints. The JavaScript service lacked explicit contracts for its database client, storage operations, callbacks, and response payloads, making malformed adapter data and composition drift harder to detect.

## Decision

Make `src/application/group-command-service.ts` the authoritative implementation and generate the existing `.js` ESM runtime through the repository TypeScript sync manifest. Preserve current RPC names and argument shapes, storage bucket/path conventions, and delegated UI callback behavior. Model external response data as unknown and narrow records before reading fields. Keep per-operation in-flight serialization and isolate post-commit UI effects from the result of a successful server mutation.

## Consequences

- TypeScript checks service inputs, result unions, storage contracts and Supabase adapter capabilities.
- Existing JavaScript imports remain compatible through generated runtime output.
- Malformed response payloads cannot be treated as valid user/group records or forwarded as navigation identifiers.
- This decision does not change authorization policy: Supabase RPC authorization and RLS remain the security boundary.
- No database migrations or cryptographic protocol changes are required.

## Verification

Run `npm run typecheck`, `npm run sync:typescript -- --check`, `node --test tests/group-command-service.test.js`, and the repository verification workflow.
