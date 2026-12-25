# ADR-2026-12-26: Guard pinned-message reads against account and conversation changes

## Status

Accepted

## Context

Pinned-message modal and compact-banner reads are asynchronous. The active account or conversation can change while a Supabase query is in flight. A response from the previous context must not be rendered in the new context.

The modal also bound a delegated click listener every time it opened, without removing the previous handler.

## Decision

Capture the active user ID and conversation ID before each query. After the query resolves, compare both captured values with the current context before changing the DOM or opening the modal. Return a stale result without committing when either identity differs.

Before binding the modal click handler, remove the previous handler from the current root. Track the bound root, detach it when the root changes, and expose dispose() for composition lifecycle cleanup.

## Consequences

- Old pin reads cannot update the compact banner or modal after an account/chat switch.
- Repeated modal opens do not accumulate delegated handlers.
- Module teardown removes the listener deterministically.
- No SQL, RLS or storage migration is required.
