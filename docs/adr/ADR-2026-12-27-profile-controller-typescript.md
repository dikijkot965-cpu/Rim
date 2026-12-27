# ADR: TypeScript boundary and session-safe profile controller

- Date: 2026-12-27
- Status: Accepted

## Context

The profile controller is a browser-facing application boundary with Supabase,
DOM, storage, and session state dependencies. Its asynchronous reads and writes
could finish after the authenticated user changed. A response for the previous
account could then update shared profile state or allow a stale save to continue
into the private-details write.

## Decision

1. Introduce a typed TypeScript application facade at
   `src/application/profile-controller.ts`, preserving the existing import path
   and exported class.
2. Move the browser implementation into `profile-controller-runtime.ts` and
   generate its `.js` runtime artifact through the repository's pinned esbuild sync.
3. Guard profile reads with a monotonically increasing request sequence and the
   authenticated user ID. Newer reads supersede older reads.
4. Re-check the account and disposal state after each awaited profile/private
   details/avatar operation and before publishing state. Serialize public-profile
   view ownership so a slower earlier lookup cannot replace a newer selection.
5. Coalesce concurrent profile creation attempts for the same account to avoid
   duplicate inserts under rapid or repeated initialization.
6. Re-check the account before each stage of profile save so a session switch
   cannot continue into a private-details write or publish stale UI state.
7. Reject a profile row whose returned ID does not match the requested user.

## Consequences

- Existing JavaScript callers keep importing `profile-controller.js`.
- TypeScript callers receive explicit option and result contracts.
- The runtime implementation is now TypeScript-owned. The generated JavaScript
  remains checked in for direct browser/Node ESM compatibility.
- Supabase RLS remains the authoritative access control. Client-side checks
  prevent stale UI/state transitions but do not replace database authorization.

## Verification

Run `npm run typecheck`, `node --test tests/profile-controller.test.js`,
`npm run check:syntax`, and the repository verification workflow.
