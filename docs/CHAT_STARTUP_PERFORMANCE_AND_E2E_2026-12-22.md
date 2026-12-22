# RIM chat startup, feed performance and E2E transport repair — 2026-12-22

## Scope

This change targets the startup path and visible data in the conversation list, the social feed and channel feeds. It also removes a known E2E read-state/RLS conflict and makes the Signal relay transport retry-safe.

## Conversation list

- The list controller no longer publishes a new conversation projection before direct-peer identity has been resolved. It hydrates latest-message metadata before the first stable paint, so the visible name, preview, timestamp and read ticks do not cycle through intermediate placeholders.
- Group and channel rows now use their own avatar metadata; previously the avatar refresh path was restricted to direct chats.
- Avatar Storage signing is coalesced: concurrent requests for different paths are batched into createSignedUrls calls, with a bounded batch size. The first eight visible sidebar avatars are assigned eager loading and high fetch priority.
- ConversationRepository now executes independent conversation/channel and peer/profile batches with a bounded worker pool rather than serially waiting for every batch.
- Conversation activity hydration now runs independent 200-conversation pages concurrently with a cap of four workers.

## Feed and channel first paint

- The social feed paints its last account-scoped cached snapshot before starting the remote refresh.
- The primary feed_posts read now overlaps the independent personalization-preference reads.
- The remote feed is two-stage: base post text, author identity and channel attribution are returned and painted first. Likes, comments, saved state and media URLs are enriched in the background and reconciled into the existing feed. Author avatar paths are signed before the base first paint; visible author avatars use eager loading.
- Channel feed rendering no longer waits for Signal Relay startup. Local E2E history is read from the device, the channel shell is painted, and the incoming relay starts in the background afterward.
- Channel media URL signing uses bounded parallel batches.

## Startup failure notice

The old startup-failure handler replaced the conversation list with a destructive notice and a "Перезагрузить RIM" button. The button is removed. A real module/bootstrap error is still logged and displayed as a non-destructive notice; this change does not conceal or claim to fix a separate underlying module-load failure.

## E2E transport and laboratory

- A FunctionsFetchError / "Failed to send a request to the Edge Function" on a Signal send now receives one bounded retry with the exact same request body. The production rim_e2e_relay_send_envelope function was inspected and is idempotent for the same sender/device, target/device and clientMessageId; the retry therefore does not intentionally create a second envelope.
- Non-transport errors (authorization, validation, stale device, rate limits and application errors) are not retried. Plaintext fallback remains prohibited.
- Secret/E2E direct conversations are excluded from legacy plaintext conversation_read_state unread and read-cursor writes. The inspected 403 was for a direct conversation whose live row had is_secret=true and e2e_mode='required'; its user was a member. Its message IDs are device-local and cannot be valid references in the legacy plaintext table.
- The live lab's device check now distinguishes Relay reachability from local-device readiness and inspects registered/enabled device state plus EC/KEM prekey inventory after SDK startup. A Relay-accepted envelope is not labelled E2E success: success still requires the receiving client to emit a decrypted-message event and the diagnostic audit to persist.
- Fixed the lab's clear-journal action, which referenced a non-existent logNode variable.

## Presence

The live project does not expose rim_touch_own_presence. After the first PGRST202 response, the controller now remembers that the RPC is unavailable for the current controller lifetime and uses the existing profile heartbeat fallback instead of issuing the same failing RPC on every heartbeat.

## Database and security boundary

- No production SQL migration was added or applied.
- No RLS policy was weakened.
- E2E ciphertext remains on the authenticated relay path; a transport retry does not introduce plaintext fallback.

## Verification and limits

Regression coverage was added for stable conversation first paint, E2E read-state isolation, batched avatar signing, parallel activity hydration, feed cache-first/two-stage rendering, channel first-paint ordering, retry idempotency, lab readiness and non-destructive startup errors.

Verification completed: RIM build and verification run 51036100574 passed; the generated browser bundle was published in commit 2bda6c6da0ccefe66fea6876ada9cd4761b3bfcb; platform hardening run 51036021634 passed all 2,147 tests; Signal relay integration tests passed 6/6 in the full build; GitHub Pages deployment run 51036490304 succeeded. The dedicated E2E verification run 51033925869 also passed. A manual two-account authenticated E2E exchange and a real Android WebView performance profile are still required before claiming device-level end-to-end success or measured Telegram-class latency.
