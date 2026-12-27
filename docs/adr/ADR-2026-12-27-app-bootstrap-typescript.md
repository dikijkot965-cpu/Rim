# ADR: TypeScript app bootstrap and non-blocking secondary hydration

- Date: 2026-12-27
- Status: Accepted

## Context

The post-auth bootstrap correctly bounded the critical profile/conversation first paint, but then awaited settings and channel hydration before releasing its initialization promise. A slow or permanently pending secondary request could keep the previous account's initialization promise alive and serialize a later account's bootstrap behind it. Late failures could also be logged or mirrored after the authenticated user had changed.

## Decision

1. Move the bootstrap implementation into `app-bootstrap-controller-runtime.ts` and generate JavaScript compatibility output through the pinned runtime sync.
2. Keep the existing `app-bootstrap-controller.js` import path as a thin re-export facade.
3. Preserve the bounded first-paint barrier for profile and conversations.
4. Start settings and channel hydration after first paint but do not await them in the initialization promise.
5. Apply secondary hydration failures only while the same authenticated user remains active.
6. Re-check the active user before legacy-state mirroring and before revealing the application.
7. Make `bindGlobals` safe when no window is available.

## Consequences

- Existing composition imports remain unchanged.
- Account switches are no longer blocked by slow secondary settings/channel requests.
- Background hydration continues after first paint; failures are logged only for the active account.
- This change does not alter authentication, Supabase RLS, message delivery, or E2E cryptography.

## Verification

Run `npm run typecheck`, `node --test tests/app-bootstrap-controller-hydration.test.js`,
`npm run check:syntax`, and the repository verification workflow.
