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

The list now publishes and paints the membership-scoped conversations immediately after listForUser resolves. Existing peer identities are retained from the previous projection. Genuinely unresolved direct chats use a neutral «Загрузка собеседника…» placeholder rather than a misleading generic title. Direct-peer resolution, avatar enrichment and other decoration continue asynchronously and repaint only if the originating account/load/render tokens remain current.

## Sidebar preview projection

ConversationStateController now:
- preserves the latest message sender ID alongside the preview;
- reads peer read cursors for direct conversations in bounded batches;
- marks the last outgoing direct message read only when the peer cursor is at or beyond its timestamp;
- refreshes preview read state when the read-state Realtime channel changes;
- resolves conversations omitted by a saturated global latest-message batch using the repository's per-conversation latest-message method.

ConversationListController exposes the actual message creation time at the upper-right of the title row and one/two read ticks at the lower-right of the preview row. Peer read cursors are projected from conversation_read_state; one tick means sent/unread, two ticks mean read. The existing showRead privacy preference suppresses the sidebar ticks and avoids the peer-cursor query. Group/channel rows do not claim direct-message read receipts. Read-state Realtime events are accepted only for conversations in the current membership projection, allowing peer reads to refresh the two-tick state. The production RIM database has RLS enabled on conversation_read_state; its SELECT policy limits peer read-state visibility to direct-conversation members, and the table is present in supabase_realtime. Device-local E2E chats are excluded from legacy plaintext hydration and legacy Realtime message projection.

## Message action sheet

A normal tap on a non-pending, server-backed message now opens the action sheet. Long-press and desktop context-menu routes remain available. Links, buttons, inputs, media controls, text selection, local-only E2E rows and pending outbox rows retain their existing specialized behavior.

The action sheet continues to use the existing action service and includes reply, copy, forward, owner-authorized delete, reactions and the expanded emoji picker. This change restores the entry point; it does not bypass permission checks in the command layer.

## Channel feed resilience

ChannelFeedRepository treats membership and the main publication query as required. Polls, pinned-post projection and aggregate counts are secondary panels; both PostgREST errors and rejected query promises now return an otherwise usable feed with empty/default secondary data and explicit degraded-component metadata. Avatar, media-signing and rejected optional-panel query failures remain non-fatal to publication text. ChannelFeedController records degraded-panel diagnostics.

## Repository branch and PR review

The repository branch index returned 100 branch names on the first page and 5 on the second (105 available refs total). The review concentrated on branches and PRs touching the affected chat/channel surfaces; no wholesale branch merge was attempted.

- PR #93 / fix/mobile-chat-navigation-20261216 is open and not mergeable against current main (its branch is 54 commits ahead and 2116 behind). Its conversation-open account guards and channel E2E stale-open guards are already present in main. Its whole branch was not merged because it contains broad divergent changes.
- PR #98 / feat/telegram-channel-parity-settings-20261220 is open and not mergeable. It adds Telegram publication settings and migration 20261220153000. That migration is not established as deployed in the current production ledger, so the new settings-table dependency was deliberately not copied into the channel-opening path.
- PR #97 / refactor/remove-dead-creation-fallback-20261219 is open and not mergeable; it removes an unrelated Feed creation fallback and was left untouched.
- PR #96 is closed without merge. PR #94 and PR #13 are merged and their build/auth fixes are already represented in main. PR #20 is merged; PR #19 is a closed unmerged duplicate iteration.
- The release endpoint lists v4.1.8-iteration.246 as the newest published release. The tags endpoint was rejected by the GitHub connector, so a complete tag-ref inventory is not claimed.

No unrelated finance, RIN, or E2E branch was merged into the chat repair.

## Files changed

- src/application/message-list-renderer.js
- tests/message-list-renderer.test.js
- src/application/conversation-list-controller.js
- src/composition/conversation-session-surface.js
- tests/conversation-list-controller.test.js
- tests/conversation-list-load-integration.test.js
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
- channel avatar signing rejection;
- optional channel-poll query errors and rejected query promises;
- showRead privacy preference and peer read-state Realtime refresh;
- E2E legacy hydration and Realtime isolation.

GitHub Actions validation completed successfully on final runtime-code commit afd97ff41f5bcdf80ff847b026e738c0984c5d98:
- RIM build and verification: success — browser smoke tests, architecture/syntax checks, isolated bot runtime image, full unit/regression suite, Signal relay integration tests and source packaging all passed.
- RIM platform hardening verification: success.
- GitHub Pages build and deployment: success.
- Release publication was skipped because this was a bug-fix commit, not a new immutable release. No Cloudflare production deploy is claimed.
- The documentation-only follow-up commit dace2dc648fc55468ad673863c0623485cb69359 triggered another build and Pages run; those runs were in progress when this report was updated.
- No local npm commands or authenticated two-account manual UI test are claimed.

## Production schema verification

The active RIM application Supabase project was checked read-only (not the separate RIM Studio project). The live schema contains conversations, chat_messages, conversation_read_state, channels, channel_members, channel_posts and channel_polls; the channel query columns used by the feed repository exist. Relevant migrations are applied through 20261220112534, including the monotonic conversation activity watermark, channel pinned-post fields and direct-chat read-receipt RLS. No SQL migration was required or applied for this repair.

## Remaining verification

1. Exercise repeated open/close/reopen of the same direct chat with authenticated accounts in a real browser, including switching to another chat and back.
2. Exercise a channel with avatar storage failure and a channel where an optional panel query rejects.
3. Confirm peer read ticks with two authenticated accounts in the deployed client. The live RLS policy and Realtime publication were inspected, but this exact UI scenario was not manually performed.
4. Confirm the final documentation-only Pages deployment completes; the runtime-code Pages deployment already succeeded.
