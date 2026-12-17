# RIM Telegram Channel Bridge

The bridge mirrors new Telegram channel publications into an owner-controlled RIM channel through a Supabase Edge Function.

## Runtime
- Supabase project: `xxvcsaomkyknudoaixbs`
- Function: `telegram-channel-bridge`
- Webhook: `/functions/v1/telegram-channel-bridge/webhook`
- Secret: `TELEGRAM_BOT_TOKEN` (Supabase Edge Function secret; never commit or expose it).
- Telegram webhook authentication uses a SHA-256-derived Telegram `secret_token`; no additional secret is stored in source control.

## Configure a mapping
The owner can also configure a mapping in the RIM channel settings under **Автопубликация из Telegram**. Enter a public channel username (for example `@channelname`) or a numeric Telegram channel ID. The same authenticated Edge Function API can be called directly with the current RIM user's access token:

```http
POST /functions/v1/telegram-channel-bridge
Authorization: Bearer <RIM_ACCESS_TOKEN>
Content-Type: application/json

{"action":"create","telegram_chat_id":"@channelname","rim_channel_id":"00000000-0000-0000-0000-000000000000"}
```

The Telegram bot must be an administrator of the source channel. The RIM user must own the destination channel. E2E-enabled RIM channels are rejected because a server-side integration cannot publish plaintext into an encrypted channel.

Other actions: `list`, `set_active`, `delete`, `setup_webhook`, and `get_bot`.

## Delivery behavior and limits
- New channel posts and edited channel posts are received by webhook.
- A delivery ledger deduplicates Telegram message IDs per mapping; the database publication RPC inserts/edits the RIM post and commits the delivery record in one transaction.
- Text, captions, photos, videos, GIF animations, stickers, video notes, audio, voice notes, documents and supported paid-media attachments are copied into the existing private `chat-files` bucket. A JSON `channel_posts.media_items` manifest stores safe display metadata and object paths; `image_path` remains populated for the first photo/static image to preserve legacy clients.
- The channel feed signs every referenced object and renders native image, video, audio and download controls. WebM video stickers and MP4 animations loop inline; static WebP stickers render as images. Animated `.tgs` stickers are preserved as downloadable files with their emoji label, but are not yet animated in the RIM feed because the current client has no TGS/Lottie renderer.
- The hosted Telegram Bot API `getFile` download limit is 20 MB per file. Larger files are recorded as failed deliveries and Telegram retries the webhook; support for larger files requires a separately operated local Bot API server or another authorized media transport.
- Protected Telegram content cannot be copied through Telegram's Bot API.
- Posts are authored by the RIM channel owner and include a source link when available.
- Telegram album items arrive as separate message updates and are currently mirrored as separate RIM posts; the media-group ID is retained in the delivery ledger for future album grouping.
- Failed deliveries are recorded for diagnostics. Repeated Telegram webhook updates are idempotent.

## Verification
- Check `GET /functions/v1/telegram-channel-bridge/health` for service and token configuration (only booleans are returned).
- In RIM, open the destination channel → Settings → Автопубликация из Telegram, then enter the source channel username or numeric ID.
- Add the Telegram bot as an administrator of the source channel before connecting it. The mapping flow verifies this and configures the webhook automatically.
- Publish text, photo, video, GIF, static sticker, video sticker, voice and document examples, then verify the RIM rendering and `rim_telegram_bridge_deliveries` ledger.
- Files over 20 MB cannot be downloaded through Telegram's hosted Bot API `getFile` endpoint; the webhook returns a retryable failure rather than silently publishing a media-less post.


## Media pipeline testability
- Pure Telegram media parsing, extension selection, source-link formatting and bounded response reads live in `supabase/functions/telegram-channel-bridge/telegram-media.js`.
- These helpers are imported by the Edge Function and tested directly by Node's built-in test runner; no network or Supabase credentials are required.
- Generic `application/octet-stream` documents default to `.bin`; only sticker descriptors use `.tgs` when Telegram provides no more specific file extension.
- Regression tests cover Telegram media deduplication, photo-size selection, TGS/video stickers, exact and exceeded byte limits, empty payloads and private-channel source links.
- Both webhook updates (1 MiB) and authenticated management requests (16 KiB) are now bounded while streaming the request body; oversized bodies are rejected before the full payload is buffered.

## Production verification — 2026-12-17

- **Active Edge Function:** `telegram-channel-bridge` v10. `telegram-auth` remains v12. The deployed bridge source hash was verified against main commit `0c7026b71bc667b5d6c706c528241b872dd3f77e` (bundle SHA-256 `e32445d42f3b5fefe135d5c3c9a4fe87025ab21a26a2802a608c3a59ea184574`).
- **Migration parity:** 189 production migrations / 189 repository SQL sources / 189 exact version matches. Broad `supabase db push` remains disabled; migrations are applied individually after review.
- **Notification dispatch:** cron runs every minute; pg_net timeout is 25 seconds; claim leases expire after two minutes; stale work is recovered; batches are capped at 10 and Telegram API requests time out after 8 seconds. The latest five dispatch requests returned HTTP 200 with sent=0 and failed=0.
- **Media handling:** channel-post bridge supports photos, videos, GIF animation, static/video stickers, TGS file preservation, video notes, audio, voice notes, documents, live photos, polls, locations, venues and contacts. Telegram Bot API downloads remain limited to 20 MB per file. TGS is downloadable but not animated inline; albums are separate posts.
- **Private bot distinction:** the private DM bot currently relays text only. Its media/edit/delete path is not yet implemented. This does not limit the separate channel-post media bridge.
- **Production smoke limitation:** zero bot links, channel mappings and delivery rows exist. HTTP dispatch and empty-queue handling are verified, but a real account-linked message/media round-trip is not yet verified.


## Private bot mode

The same Telegram bot also has a private chat interface linked to the user's existing RIM identity. It does not create a second RIM account.

Commands:
- `/start` — activate the private bot link after Telegram identity linking in RIM settings.
- `/chats` — list eligible conversations; E2E and secret chats are hidden.
- `/use 1` — choose the conversation used for outgoing Telegram text.
- `/last` or `/last 15` — retrieve recent messages from the selected eligible conversation.
- `/notify_on` and `/notify_off` — enable or disable incoming RIM message notifications.
- `/stop` — disable the bot link and clear queued notifications without deleting the RIM account or message history.\n\nThe same setup call registers these commands with Telegram, so they appear in the client's native bot-command menu.

Private bot messages are inserted into the canonical `chat_messages` table with an idempotency key derived from Telegram's update ID. Incoming RIM notifications use an outbox containing only a message ID and recipient ID; the text is read from the canonical RIM row when dispatching. No second RIM message copy is stored. Telegram necessarily stores the messages it sends to the user's Telegram chat, under Telegram's own service and retention rules.

The private bot currently accepts and sends text only. `/last` represents attachments with a short placeholder rather than duplicating their bytes. Media upload from Telegram into a RIM chat, and media forwarding from RIM notifications into Telegram, remain separate work items. E2E and secret conversations are excluded in both directions.
