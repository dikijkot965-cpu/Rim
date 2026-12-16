# RIM 4.1.8 — Iteration 241

Date: 2026-12-16

## Scope

Non-financial reliability maintenance. Finance, Exchanges and Banks were excluded.

## Fixed

- `ConversationStateController.hydrateActivity()` referenced `eligibleRows` without defining it. The resulting `ReferenceError` could prevent activity hydration after a successful outgoing message; the caller swallowed the exception, masking the failure.
- The controller now derives eligible conversation rows from the loaded conversation projection and excludes channel entities before querying `chat_messages`.
- Channel rows remain outside the chat-message conversation activity query and continue to use their separate channel-feed lifecycle.
- Added regression coverage for mixed group/direct/channel IDs and verifies state by conversation ID after the expected activity sort.
- Split activity-hydration and unread-refresh generation tokens. Concurrent unread updates can no longer invalidate an in-flight activity query; realtime shutdown invalidates both lifecycles.
- Outgoing-message post-commit refresh now isolates activity, sort and unread refresh failures and logs each independently.

## Supabase verification

- Confirmed the production client bootstrap points to the existing messenger project `xxvcsaomkyknudoaixbs`.
- Read-only catalog inspection confirmed the expected group/channel creation RPC signatures exist in that project.
- A separate connected project contains RIM Studio migrations; no endpoint switch, schema mutation or production data write was made.

## Validation

- Required Chromium smoke tests: 3/3 passed.
- Architecture check: 160 mapped modules; 24 legacy scripts.
- JavaScript syntax check: 581 files.
- Unit/regression suite: 1,573 passed, 0 failed.
- Signal relay integration: 6 passed, 0 failed.
- Cloudflare Worker and Pages build completed.
- Platform hardening verification passed.
- GitHub Pages deployment completed.

## Not performed

- No physical Android device test. The browser CI smoke suite is not a substitute for testing on a real Android device.
- No Supabase migration was applied.
- No Finance/Exchange/Bank code was modified.
