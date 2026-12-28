# ADR-2026-12-28 — TypeScript ownership for the group directory controller

## Status
Accepted.

## Context
The group directory controller coordinates authenticated catalogue loading, search, pagination, stale-request cancellation, modal lifecycle, joining and conversation navigation. It remained JavaScript-only while the backing repository was migrated to typed RPC contracts.

## Decision
Move the controller and public HTML renderer to TypeScript-owned source. Define narrow repository, command, modal, document and logger ports. Preserve event delegation, request-sequence invalidation, escaping and existing join authorization. Invalid creation timestamps are omitted rather than rendered as an "Invalid Date" label, and logger failures do not interrupt UI actions.

## Consequences
- Existing DOM markup, event attributes, repository RPC and group join service remain compatible.
- No new authorization path is introduced; joining remains in the existing RPC-backed command service.
- Existing `.js` imports remain generated compatibility entrypoints.
