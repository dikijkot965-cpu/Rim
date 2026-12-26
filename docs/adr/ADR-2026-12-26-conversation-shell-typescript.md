# ADR-2026-12-26: TypeScript migration of ConversationShellController

## Status
Proposed in `migration/typescript-conversation-shell-controller-20261226`.

## Context
The conversation shell owns mobile layout classes, provisional headers, group settings, profile-click behavior, long-press search and group avatar hydration. These operations are tightly coupled to the active conversation and can race with navigation.

## Decision
Add strict TypeScript contracts for conversation records, the Supabase Storage signing adapter, DOM and Window surfaces, logging and shell lifecycle. Preserve the JavaScript ESM entrypoint through the repository's pinned TypeScript-to-runtime generator.

## Correctness and security
- A pending header long-press is cancelled on conversation changes and checks its captured conversation ID before firing.
- Signed avatar URLs are validated before use; image nodes are created through DOM APIs rather than interpolating a URL into `innerHTML`.
- Closing the shell cancels pending long-press work and releases the active conversation; pointer cancellation preserves an already-triggered long-press suppression.
- Disposal is idempotent, invalidates pending avatar work, and releases header listeners.
- Async compatibility list rendering is observed for rejection.
- No SQL, RLS, authentication, E2E cryptography, or message wire-format changes.

## Verification
Run `npm run typecheck`, `npm run sync:typescript`, and `node --test tests/conversation-shell-controller.test.js`.

## Limitations
The shell still uses browser DOM adapters supplied by the existing JavaScript composition layer. The TypeScript migration does not replace that composition root.
