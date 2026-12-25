# ADR-2026-12-26: Stable parallel conversation-list first paint

## Status

Accepted

## Context

The conversation sidebar needs both peer identity and message activity before it can present a stable first row. Serial hydration adds unnecessary latency. Publishing or rendering partial hydration results causes temporary generic names/previews and can let profile/Realtime callbacks race with the initial projection. Channel previews were also fetched after metadata and truncated to the first 200 channel IDs.

## Decision

- Publish the membership snapshot once, then hydrate peer identity and activity concurrently.
- Hold DOM paint and background refresh while a first-paint token is active.
- Suppress rendering during activity and device-local E2E preview hydration; paint once after both complete.
- Clear only the owning token on success, failure, stale completion, explicit invalidation or account change.
- Fetch latest channel posts concurrently with metadata in bounded batches of at most 200 channel IDs.

## Consequences

The sidebar avoids an avoidable sequential startup wait and intermediate paint races. Users with more than 200 channels receive latest-post previews across all channel batches. RLS and E2E storage boundaries remain unchanged.
