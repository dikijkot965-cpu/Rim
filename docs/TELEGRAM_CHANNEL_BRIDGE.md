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
- Text, captions and photo media are mirrored. Photos are copied into the existing private `chat-files` bucket and referenced by `channel_posts.image_path`.
- Videos, documents, audio, voice notes and animations currently retain source text/link with an explicit unsupported-media note; they are not silently represented as copied media.
- Protected Telegram content cannot be copied through Telegram's Bot API.
- Posts are authored by the RIM channel owner and include a source link when available.
- Telegram album items arrive as separate message updates and are mirrored as separate RIM posts.
- Failed deliveries are recorded for diagnostics. Repeated Telegram webhook updates are idempotent.

## Verification
- Check `GET /functions/v1/telegram-channel-bridge/health` for service and token configuration (only booleans are returned).
- In RIM, open the destination channel → Settings → Автопубликация из Telegram, then enter the source channel username or numeric ID.
- Add the Telegram bot as an administrator of the source channel before connecting it. The mapping flow verifies this and configures the webhook automatically.
- Publish a text post and a photo post, then verify the matching RIM posts and delivery ledger.
