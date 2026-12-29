# ADR — TypeScript chat audience composition boundary

- Date: 2026-12-29
- Status: Accepted

## Context

The chat audience composition root wires the typed ChatInfoController and PinnedMessagesController into legacy browser entrypoints, application state storage and lifecycle disposal. The boundary previously used implicit JavaScript dependency shapes and untyped global window assignments, including the direct message-pin upsert.

## Decision

Move the composition root to strict TypeScript-owned source. Define a shared Supabase query port that satisfies both controller contracts, type the container/lifecycle adapters and browser globals, and normalize numeric user IDs only at the ChatInfoController boundary where its contract requires strings. Preserve existing global names, modal/controller ownership, query table, conflict target and notification copy.

## Consequences

The application composition root is now checked against both controller APIs and the shared database client. No RLS, SQL, E2E, message delivery or pinned-message semantics are changed.

## Verification

Run the pinned TypeScript compiler, generated-runtime parity, chat-audience integration tests, direct chat and pinned-message tests, and the full unit suite.
