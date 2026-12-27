# ADR: Cancel stale unread-count work on account changes

- Date: 2026-12-27
- Status: Accepted

## Context

The conversation-state controller reads read cursors and then fans out bounded unread-count requests. The existing final publication guard prevented stale results from changing the current account's UI, but it did not stop the old request chain after the authenticated account changed. In particular, a delayed read-state response could still start count requests for the previous account, and active workers could continue consuming the queue after their account context became obsolete.

## Decision

1. Revalidate both the refresh sequence token and authenticated user ID immediately after the read-state request.
2. Revalidate the same ownership before each worker claims another conversation.
3. Revalidate after each unread-count request before storing its result or scheduling more work.
4. Suppress stale-account error logging from obsolete refreshes.
5. Keep the existing bounded worker pool, repository contracts, read-state schema, and rendering behavior unchanged.

## Consequences

- Account switches cancel queued unread-count work without relying on a later refresh to finish.
- In-flight repository requests cannot be forcibly aborted through the current repository contract, but their results are discarded and workers exit without claiming additional IDs.
- No database schema, RLS policy, E2E behavior, or message payload changes.

## Verification

Run:

- `npm run typecheck`
- `node --test tests/conversation-state-controller.test.js`
- `npm run check:syntax`
- `node scripts/sync-typescript-runtime.mjs --check`
