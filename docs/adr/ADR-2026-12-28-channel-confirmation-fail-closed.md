# ADR — Fail-closed confirmation for destructive channel actions

- **Date:** 2026-12-28
- **Status:** Accepted

## Context

The ChannelCommandService performs actions that remove a user from a channel, revoke an invitation, or ban/kick a member. Its confirmation adapter defaults to the browser's confirm function. In non-browser contexts, restricted browser environments, or tests where that API is absent, the old fallback returned true, silently treating the missing confirmation UI as user approval.

## Decision

When no confirmation adapter is available, the service must return a negative confirmation. Destructive operations that require confirmation therefore resolve as cancelled and do not call Supabase RPCs. Callers that intentionally run an already-confirmed workflow may continue to use the explicit skipConfirm / skipPrompts options or inject a confirmation adapter.

## Consequences

- Missing browser confirmation support cannot authorize destructive channel mutations.
- Existing browser behavior and explicitly injected confirmation behavior remain unchanged.
- Regression coverage verifies channel leave, invite revocation, and ban do not issue RPCs when confirmation is unavailable.
- This is an application-layer safety guard; server-side authorization and RLS remain authoritative.