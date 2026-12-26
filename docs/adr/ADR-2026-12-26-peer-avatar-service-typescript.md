# ADR-2026-12-26: TypeScript peer-avatar service and disposal semantics

## Status

Proposed in `migration/typescript-connection-status-20261226`.

## Context

The peer-avatar service batches signed Storage URL requests and exposes promises to multiple UI consumers. Its prior `dispose()` implementation settled only requests still waiting in the pre-flush map. Once a batch had started, its resolvers were held only in a local array; disposal could not settle those promises, and a late response could repopulate the cache after teardown.

## Decision

Migrate the service to strict TypeScript with explicit peer, Storage, logger and DOM contracts. Track resolvers for both queued and in-flight work. Disposal becomes terminal, increments a generation, settles every outstanding resolver with `null`, clears cache state and prevents late batch completion from writing into the cache.

DOM image commits also check the disposed flag in addition to the existing sequence, connectivity, request ID and signature guards.

## Compatibility and safety

- Signed URL requests remain deduplicated and batched at no more than 100 paths. Both Supabase-style `{ data }` results and raw-array structural adapter results remain supported.
- The existing JavaScript ESM import path remains available through generated runtime synchronization.
- HTTPS avatar URLs and same-origin URLs retain their existing acceptance behavior.
- No Supabase schema, RLS, Storage bucket policy or authorization semantics change.

## Verification

Run `npm run typecheck`, `npm run sync:typescript`, and `node --test tests/peer-avatar-service.test.js`. The TypeScript migration workflow runs the compatibility suite before and after generation.

## Limitations

This change controls client-side request settlement and DOM lifecycle only. Signed URL authorization and object access remain governed by the existing Supabase Storage policies.
