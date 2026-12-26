# ADR-2026-12-26: TypeScript migration of typing and presence controller

## Status
Proposed in `migration/typescript-typing-presence-20261226`.

## Context
Typing/presence owns timers, Realtime channel lifecycle, DOM input listeners, and peer-profile reads. These cross asynchronous boundaries and must reject stale handlers after navigation or account changes.

## Decision
Add strict TypeScript contracts for the Supabase query adapter, Realtime channel, user/conversation inputs, connection status, logger, and DOM dependencies. Keep the existing JavaScript ESM path generated from the TypeScript source.

## Safety and compatibility
The broadcast remains conversation-scoped and carries only user ID plus typing boolean. It does not carry message contents. Presence visibility continues to honor `show_online`. Existing throttling and stale-sequence guards remain. No schema, RLS, E2E, or message-wire changes.

## Verification
Run `npm run typecheck`, `npm run sync:typescript`, and `node --test tests/typing-presence-controller.test.js`, including generated-runtime parity.

## Limitations
The legacy browser bootstrap still constructs this controller through JavaScript. Runtime adapter validation remains defensive; the TypeScript contracts protect future callers at compile time.
