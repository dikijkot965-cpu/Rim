# ADR-2026-12-26: TypeScript migration of ConversationOpenService

## Status
Proposed in `migration/typescript-typing-presence-20261226-v2`.

## Context
Conversation opening crosses account identity, navigation tokens, repository resolution, visible shell setup, history loading, Realtime subscription, read-cursor updates and analytics. A navigation/account change can occur while any asynchronous operation is pending.

## Decision
Define strict contracts for the user, conversation record, navigation token callbacks, shell adapters, message loader, Realtime subscription, read operation, analytics and logger. Keep the existing JavaScript ESM entrypoint generated from the TypeScript source.

## Correctness
- A resolver result must identify the exact requested conversation.
- A navigation token must be committed through the selection adapter before side effects continue.
- The history loader is required; opening must not report success when the message module is absent.
- Recheck account/navigation ownership after history loading, Realtime subscription, read-cursor update and analytics.
- Async shell/list decoration failures are logged and contained; they do not become unhandled promise rejections.
- No database schema, RLS, E2E cryptography, or message wire-format changes.

## Verification
Run `npm run typecheck`, `npm run sync:typescript`, and `node --test tests/conversation-open-service.test.js`.

## Limitations
The browser bootstrap still constructs this service through JavaScript adapters. Runtime validation remains defensive; TypeScript contracts protect future callers at compile time.
