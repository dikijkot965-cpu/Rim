# Chat loading and interaction regression repair — 2026-12-20

## Scope

This repair addresses the reported regressions in channel opening, repeated direct-chat opening, conversation-list first paint, sidebar previews and message actions.

## Root cause: reopening the same direct conversation

The modular timeline loader writes a loading placeholder into the #messages host before requesting history. MessageListRenderer separately caches the IDs and signatures it last rendered. Its previous fast path treated an unchanged model snapshot as proof that the DOM was still present. On reopening the same conversation, the loader replaced the DOM with the placeholder, but the renderer saw unchanged IDs/signatures and returned without repainting. The loading placeholder therefore remained visible.

The renderer now:
- includes the active conversation ID in its render-context key;
- verifies that the current message DOM IDs still match the cached IDs before skipping a render or appending a delta;
- performs a full repaint when another component has replaced the timeline DOM.

This preserves the existing request-generation, account-scoping, offline-cache and serialized Realtime teardown mechanisms. It does not bypass E2E protections or change message persistence.

## Initial conversation-list paint

ConversationListController.load previously awaited direct-peer resolution before publishing and painting the list. Favorites could therefore be the only visible row while a peer query was pending.

The list now publishes and paints the membership-scoped conversations immediately after listForUser resolves. Existing peer identities are retained from the previous projection. Direct-peer resolution, avatar enrichment and other decoration continue asynchronously and repaint only if the originating account/load/render tokens remain current.

## Sidebar preview projection

ConversationStateController now:
- preserves the latest message sender ID alongside the preview;
- reads peer read cursors for direct conversations in bounded batches;
- marks the last outgoing direct message read only when the peer cursor is at or beyond its timestamp;
- refreshes preview read state when the read-state Realtime channel changes;
- resolves conversations omitted by a saturated global latest-message batch using the repository's per-conversation latest-message method.

ConversationListController exposes the message time at the upper-right of the title row and one/two read ticks at the lower-right of the preview row. Ticks are shown only for the current user's latest direct message; the UI does not infer read state for groups or channels.

## Message action sheet

A normal tap on a non-pending, server-backed message now opens the action sheet. Long-press and desktop context-menu routes remain available. Links, buttons, inputs, media controls, text selection, local-only E2E rows and pending outbox rows retain their existing specialized behavior.

The action sheet continues to use the existing action service and includes reply, copy, forward, owner-authorized delete, reactions and the expanded emoji picker. This change restores the entry point; it does not bypass permission checks in the command layer.

## Channel feed resilience

ChannelFeedRepository treats membership and the main publication query as required. Polls, pinned-post projection and aggregate counts are secondary panels; their failures now return an otherwise usable feed with empty/default secondary data and explicit degraded-component metadata. Avatar and media signing failures remain non-fatal to publication text. ChannelFeedController records degraded-panel diagnostics.

## Files changed

- src/application/message-list-renderer.js
- tests/message-list-renderer.test.js
- src/application/conversation-list-controller.js
- tests/conversation-list-controller.test.js
- assets/css/rim.css
- src/application/conversation-state-controller.js
- tests/conversation-state-controller.test.js
- src/infrastructure/supabase/channel-feed-repository.js
- src/application/channel-feed-controller.js
- tests/channel-feed-repository.test.js
- CHANGELOG.md

## Validation

Regression tests were added for:
- same-conversation reopen after external loading-placeholder insertion;
- renderer cache isolation between conversations;
- normal message tap opening the complete action sheet;
- immediate list paint before peer identity enrichment;
- sidebar timestamp and sent/read tick projection;
- peer read-cursor hydration;
- saturated activity-batch fallback;
- channel feed availability when the optional poll query fails;
- channel avatar signing rejection (existing targeted regression).

GitHub Actions build and verification workflows were triggered on main. At the time this document was written, the latest workflow status was pending. No local npm test, build, browser E2E or production deployment is claimed.

## Remaining verification

1. Confirm all targeted tests pass in GitHub Actions.
2. Run the full repository test/build workflow and inspect failures rather than treating queued status as success.
3. Exercise repeated open/close/reopen of the same direct chat in a real browser, including switching to a second chat and back.
4. Exercise a channel with avatar storage failure and a channel where optional polls are unavailable.
5. Confirm read ticks against two real accounts and the deployed conversation_read_state RLS policy.
6. Confirm the final Pages/Cloudflare artifact contains the updated CSS and JS chunks.
