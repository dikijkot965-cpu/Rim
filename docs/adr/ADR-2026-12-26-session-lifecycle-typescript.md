# ADR-2026-12-26 — TypeScript session lifecycle service

## Status
Accepted — implementation submitted in the TypeScript migration branch.

## Context
The sign-out boundary coordinates Supabase Auth, Realtime channel teardown, browser-global legacy state, optional DOM rendering, and application lifecycle hooks. These are high-impact adapter boundaries: a mistaken global revocation scope can terminate other devices, and a malformed session read must not be interpreted as proof that local logout completed.

## Decision
- Make `session-lifecycle-service.ts` the authoritative strict TypeScript implementation while preserving the existing JavaScript ESM import path.
- Define explicit contracts for Supabase auth/session responses, Realtime channel removal, browser state, DOM elements, hooks and diagnostics.
- Keep sign-out explicitly scoped to `local`; never widen it to global revocation.
- Preserve independent bounded channel cleanup and continue auth revocation even when channel cleanup fails or times out.
- Treat only an error-free, explicit `data.session === null` response as evidence that local session storage is cleared.
- Preserve the existing fail-closed UI behavior when local session state cannot be verified.
- Keep generated JavaScript synchronized through `scripts/sync-typescript-runtime.mjs`.

## Consequences
- The compiler checks the adapter contract and the existing runtime regression suite remains the behavioral contract.
- Legacy browser state and DOM access are represented as narrow injected ports.
- No SQL migration, RLS policy, Signal cryptography or message wire-format change is introduced.

## Verification
- `npm run typecheck`
- `node --test tests/session-lifecycle-service.test.js`
- `npm run sync:typescript -- --check`
- TypeScript contract CI and full repository verification.

## Scope
No production deployment, database mutation or global sign-out behavior is included.
