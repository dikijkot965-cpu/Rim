# RIM chat interaction update — 2026-12-20

## Implemented in main

- Message timelines now recognize left-swipe reply gestures. Vertical scrolls and short movements are excluded.
- Message actions are no longer opened by an ordinary tap. Touch long-press opens the action sheet outside selectable message text; text long-press remains available for native selection. Desktop context-menu opens the same sheet.
- The message action sheet has a compact top toolbar (copy, forward, owner delete), reactions, and a bottom reply/forward action row.
- The `🙌` control opens the extended reaction picker. A keyboard-entered custom emoji can be submitted as a channel-post reaction.
- The latest pinned message is shown in a compact banner above the active message list and jumps to the pinned message.
- Offline text outbox entries now retain reply target and topic identifiers through reconnect delivery.
- Channel post comments now support swipe-to-reply. The reply target is stored in `channel_post_comments.reply_to_comment_id`; a database trigger rejects replies to comments belonging to another post. Plaintext comment writes are blocked for E2E channels.
- The forwarding picker is a searchable chat list with previews and unread badges where the conversation model supplies them. It sends an optional caption as a separate text message immediately before the forwarded message and exposes a sender-visibility preference; sender visibility remains the default.
- RIM channel composer posts are dispatched to the reverse Telegram bridge. The Edge Function supports text, photo and GIF delivery, validates channel ownership/E2E mode, and uses an idempotent outbound delivery ledger.

## Deployment and verification

- All source changes and migrations are committed to `main`.
- Apply the two new SQL migrations before expecting comment threading or RIM → Telegram delivery to work against a live Supabase project:
  - `20261220003600_rim_telegram_channel_bridge_bidirectional.sql`
  - `20261220003630_rim_channel_comment_replies.sql`
- Deploy the updated `telegram-channel-bridge` Edge Function after applying the bidirectional bridge migration.
- The reverse Telegram path currently mirrors native channel text/photo/GIF content. Arbitrary multi-attachment and video publishing are not yet claimed as supported.
- CI is the source of truth for build/unit-test status. A source commit is not evidence that migrations were applied or the Edge Function was deployed.
