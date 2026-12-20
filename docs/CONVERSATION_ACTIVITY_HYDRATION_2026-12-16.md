# Conversation activity hydration — Iteration 241

## Defect

The `hydrateActivity()` method built its allowed-ID set from an undefined `eligibleRows` variable. The method therefore threw before issuing the message query.

The outgoing-message composition callback catches this failure, so the send operation could succeed while list activity and unread projection refresh were silently skipped.

## Change

The controller now filters the loaded conversation projection before building the allowed ID set:

- excludes rows marked with `_rimEntityKind === 'channel'`;
- excludes rows with `type === 'channel'`;
- keeps direct and group conversations eligible;
- intersects explicitly requested IDs with the eligible set.

No channel-feed code is changed.

## Concurrency hardening

Activity hydration and unread refresh previously shared one generation token even though they update independent projections. A concurrent unread refresh could invalidate an in-flight activity query and silently discard the result. They now use independent tokens; realtime shutdown invalidates both to prevent stale state from crossing logout/session teardown.

The outgoing-message post-commit hook now isolates hydration, sorting and unread refresh errors. A failure in one projection no longer prevents the remaining projection updates, and failures are logged with distinct event names.

## Regression coverage

`tests/conversation-state-controller.test.js` covers an explicit ID set containing one group, one direct conversation and two channel representations. It verifies only direct/group IDs are queried and that channel rows are not assigned message activity.

Assertions use conversation IDs rather than array positions because `hydrateActivity()` intentionally sorts rows by last activity.

## Verification

The Iteration 241 GitHub Actions run is the release authority. No Supabase schema or production data changes are required.


## Startup ordering correction — 2026-12-20

The chat-list repository now selects the already-maintained `conversations.last_message_at` field for direct and group conversations and sorts the initial result by that value (falling back to `created_at` only when no message has been sent). The initial renderer paints this stable server-provided order immediately. Latest-message preview hydration runs after the first paint in the background; it may update preview text but preserves the persisted activity timestamp, preventing late list reordering. Channel entries continue to use their latest post timestamp from `channel_posts`.

Regression coverage now asserts that a conversation created earlier but messaged more recently appears first, and that initial rendering does not wait for preview hydration.


## First-paint and monotonic activity follow-up — 2026-12-20

The sidebar now paints directly from the repository projection, which already carries `last_message_at` and globally sorts direct/group conversations and channels by activity. It no longer waits for the optional message-preview query. Preview hydration is asynchronous and uses a monotonic comparison so an older delayed message cannot replace the persisted activity timestamp or latest-message preview. Realtime inserts use the same guard. The database trigger's monotonic update is covered by `tests/sql/conversation-activity.integration.sql` and migration `20261220091432_rim_conversation_activity_monotonic.sql`; it was applied to production as migration `20261220091432` on 2026-12-20. The monotonic activity watermark and historical backfill are now active.
