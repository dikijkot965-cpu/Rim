# ADR-2026-12-26 — TypeScript profile realtime and avatar image processing

## Status
Accepted — implementation submitted in the TypeScript migration branch.

## Context
Profile Realtime updates and avatar preprocessing were JavaScript-only application boundaries. They interact with Supabase Realtime, user/profile projections, browser events, DOM rendering, and image decoding. These boundaries benefit from explicit adapter contracts and strict compiler checking.

The avatar processor also trusted decoded image dimensions after accepting a small compressed file. A compact image can decode into a very large bitmap, creating avoidable canvas/memory pressure.

## Decision
- Make `profile-realtime-controller.ts` the authoritative typed source while preserving the existing JavaScript ESM import path.
- Model Realtime channel, client, profile, conversation, browser-event, renderer and logger boundaries explicitly.
- Keep the existing profile-field allowlist and profile-visibility/RLS responsibilities unchanged.
- Make `avatar-image-processor.ts` the authoritative typed source.
- Validate output dimensions and decoded pixel count before allocating the output canvas; default decoded-pixel ceiling is 40 million and output dimensions are capped at 1024px.
- Preserve graceful fallback to the original validated Blob when browser image APIs are unavailable.
- Keep generated JavaScript synchronized through `scripts/sync-typescript-runtime.mjs`.

## Consequences
- The compiler checks the two modules and their type-contract fixtures.
- Existing runtime imports and consumers do not need to change.
- Avatar decoding failures still surface as user-readable errors, and ImageBitmap resources are closed in `finally`.
- This does not replace server-side upload validation, storage authorization, or RLS.

## Verification
- `npm run typecheck`
- `node --test tests/avatar-image-processor.test.js tests/profile-realtime-controller.test.js`
- `npm run sync:typescript -- --check`
- Full repository CI and browser smoke tests.

## Scope
No SQL migration, Supabase policy, profile visibility semantics, message payload, or E2E cryptographic behavior is changed.
