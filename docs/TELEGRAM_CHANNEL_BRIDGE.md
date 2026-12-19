## RIM-to-Telegram outbound mirroring — source status 2026-12-20

The repository now contains an outbound path for new plaintext RIM channel posts:

- The channel feed invokes `telegram-channel-bridge` after the RIM post is persisted. Telegram delivery failure does not roll back the RIM publication.
- The authenticated Edge Function checks that the caller is the current channel owner or an `admin` member, rejects E2E channels, and resolves mappings belonging to the channel's **current owner**. This distinction matters when an administrator publishes: the Telegram mapping is owned by the channel owner, not the acting admin.
- The outbound ledger is service-role-only and idempotent per `(bridge_id, rim_post_id)`. The claim RPC additionally verifies that the post belongs to the mapped channel, the channel owner still matches the mapping owner, and E2E is off.
- Outbound payloads currently support text, photos and GIF animations. Text/caption splitting is code-point-safe for emoji and other supplementary Unicode characters. Videos and arbitrary multi-attachment publishing are not yet supported.
- The migration `20261220003600_rim_telegram_channel_bridge_bidirectional.sql` is source-only until reviewed and applied to production. The Edge Function must be deployed separately; a successful repository CI run does not establish a live Telegram round-trip.
- To verify after deployment: connect a test Telegram channel, publish as the RIM channel owner, publish as a channel admin, publish a photo and GIF, verify the outbound ledger, verify duplicate invocation does not duplicate a completed post, and verify E2E channel posts are rejected. Also verify that changing channel ownership does not use the former owner's Telegram mapping.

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

## Production verification — 2026-12-17 (updated)

- **Active Edge Function:** `telegram-channel-bridge` v15. `telegram-auth` remains v12. The deployed v15 `index.ts` and `telegram-media.js` match main code commit `5b98abec99ca3cab8ba6b93e5cc535ad0780f238`. Deployed bundle SHA-256: `43204e0b0539d2949b4edfd21d0da4547082b27dd892a4c981604abf5aa06e40`.
- **Migration parity:** 194 production migrations / 194 repository SQL sources / 194 exact version matches, including private Telegram image RPCs. Broad `supabase db push` remains disabled; migrations are applied individually after review.
- **Notification dispatch:** cron runs every minute; pg_net timeout is 25 seconds; claim leases expire after two minutes; stale work is recovered; batches are capped at 10 and Telegram API requests time out after 8 seconds. The latest five dispatch requests returned HTTP 200 with `sent=0` and `failed=0`.
- **Media handling:** channel-post bridge supports photos, videos, GIF animation, static/video stickers, TGS file preservation, video notes, audio, voice notes, documents, live photos, polls, locations, venues and contacts. Downloads are streamed with a hard 20 MB limit and an 8-second network timeout. MIME types are now checked through an explicit allowlist; unsupported values are downgraded to `application/octet-stream` rather than reaching an undefined runtime variable.
- **Private bot media:** personal chats now support inbound Telegram photos and image documents (JPG, PNG, WEBP, GIF) up to 5 MiB, plus outbound RIM image notifications via short-lived signed URLs. Other files, voice/video, edit and delete synchronization remain unsupported. E2E and secret conversations remain excluded.
- **Production smoke limitation:** zero bot links, channel mappings and delivery rows exist. HTTP dispatch and empty-queue handling are verified, but a real account-linked message/media round-trip is not yet verified.
- **CI:** main verification run `50028434355` passed 1,661/1,661 unit/regression tests, 6/6 Signal Relay integration tests, required browser smoke tests, architecture/syntax checks, Cloudflare build and release packaging. Platform-hardening run `50028434377` and Pages deployment run `50028433045` also passed.

## Private bot image transport (Edge Function v12)
- Inbound Telegram photos and image documents are accepted only for JPEG, PNG, WEBP or GIF MIME types, up to 5 MiB. The Edge Function applies an 8-second download timeout, a streamed byte cap and image-signature verification before uploading to the existing private `chat-files` bucket.
- Private image objects use a per-user/per-conversation path and Telegram update ID. The service-only `rim_telegram_bot_send_photo` RPC validates the active link, current membership, plaintext conversation scope, exact storage path and object existence before inserting the canonical `chat_messages.image_path` row. Telegram update IDs provide idempotency.
- RIM-to-Telegram notifications use a media-aware claim RPC and 120-second signed URLs; GIFs use Telegram animation delivery and other accepted images use photo delivery. The outbox continues to store references and delivery metadata, not message bodies or file bytes.
- This is image transport, not a general file bridge: PDFs, arbitrary documents, video, audio, stickers, edits and deletes are not relayed by the private bot. Channel-post media remains a separate capability.

## Deployment verification — 2026-12-17
- Supabase Edge Function `telegram-channel-bridge` v12 is ACTIVE; the existing webhook endpoint and `verify_jwt=false` configuration are preserved. Webhook requests continue to authenticate with the Telegram secret token, while administrative actions validate the RIM JWT in the function.
- Production migration `20261217123559` is applied and the production/repository migration ledger is aligned at 192/192.
- Automated verification passed on main: 1,672 unit/regression tests, 6 Signal Relay integration tests, 3 browser smoke tests, PostgreSQL private-image bridge integration, platform hardening and Pages deployment.
- No linked-user production round trip has yet been performed: current active bot-link count is zero.
## `/last` image history
- The private bot's `/last [N]` now has source support for sending image messages and GIFs inline, with short-lived signed URLs. Other attachments retain safe placeholder text. Messages are sent in chronological order.
- The history RPC checks active link, selected conversation membership, `e2e_mode='off'`, `is_secret=false`, and message-level encryption markers. Its execution is restricted to `service_role`.
- Production migrations `20261217124904` and `20261217125005` are applied. The Edge Function v14 is deployed and ACTIVE; automated verification passed.
## v15 deployment
- Supabase `telegram-channel-bridge` v15 is ACTIVE with two-way private image transport and image-aware `/last` history.
- Deployment bundle SHA-256: `3c4ea46b845f51c803b3e36c354cf857fd5da2c32f259a8ba7e68d86fd456c5d`.
- Production migration ledger is aligned at 194/194. The private-image SQL integration verifies RPC grants, idempotency, E2E/secret filtering and attachment placeholders.
- Live user acceptance is still outstanding because there are currently no active Telegram bot links.
- Latest v15 source verification: 1,673/1,673 unit/regression tests, 6/6 Signal Relay tests, browser smoke tests, PostgreSQL private-image integration, platform hardening and Pages deployment all passed.
- Deployment recheck: Edge Function v15 is ACTIVE and both deployed source files match current `main` exactly. Bundle SHA-256: `43204e0b0539d2949b4edfd21d0da4547082b27dd892a4c981604abf5aa06e40`.
## v15 deployment verification — 2026-12-17

- Supabase Edge Function `telegram-channel-bridge` v15 is ACTIVE. Deployed bundle SHA-256: `43204e0b0539d2949b4edfd21d0da4547082b27dd892a4c981604abf5aa06e40`; source commit: `5b98abec99ca3cab8ba6b93e5cc535ad0780f238`. Telegram OIDC remains v12.
- Private bot supports text and image relay (JPG, PNG, WEBP, GIF up to 5 MiB) in both directions. `/last` includes image/GIF previews; other private attachments remain placeholders. Permanent invalid/oversized image updates receive a user-facing rejection and an acknowledged webhook response; transient failures remain retryable.
- Migrations `20261217123559`, `20261217124904` and `20261217125005` are applied; production migration parity is 194/194.
- CI: 1,673/1,673 unit/regression tests, 6/6 Signal Relay tests, 3/3 Chromium smoke tests, PostgreSQL private-image/history integration, platform hardening, Cloudflare build and Pages deployment passed. No linked bot users exist yet, so live account-linked acceptance remains outstanding.

## Integration reliability correction — 2026-12-17

Production log review identified two Telegram API failure modes during channel linking:
- `getChatMember` can return `Bad Request: member list is inaccessible` when the bot cannot inspect channel membership. The management endpoint now returns the actionable `telegram_bot_must_be_channel_admin` response (HTTP 409) instead of an opaque HTTP 500.
- Repeated mapping creation called `setWebhook` each time. Telegram rate-limited this with HTTP 429 (`retry_after`). Webhook setup now checks `getWebhookInfo` first and only calls `setWebhook` when the configured URL differs. Telegram `retry_after` is preserved in the API response.

The RIM client now reads the structured JSON body attached to Supabase Functions HTTP errors before displaying a message. It distinguishes channel-admin requirements, Telegram rate limiting and transport/network failures. Public `t.me/<username>` links are normalized to the Bot API's `@username` format; numeric channel IDs remain supported.

### Acceptance checklist
1. Add the configured RIM bot as an administrator of the source Telegram channel.
2. Open the destination RIM channel → Settings → Автопубликация из Telegram.
3. Enter `@username`, `t.me/username` or the numeric channel ID.
4. Confirm the bridge appears in the list and remains present after closing/reopening settings.
5. Create a second mapping and verify the function does not issue another `setWebhook` request when the webhook URL is already correct.
6. Verify missing admin rights produce an actionable message, and a Telegram 429 displays its retry delay.
7. Publish a text post and a media post, then verify both arrive in the intended RIM channel without duplicates.

The production function was inspected at version 15. This PR changes repository source and tests only; deployment and an authenticated real-channel acceptance run remain separate rollout steps.


## Bidirectional RIM → Telegram (source implementation)

The main branch now includes the reverse publication path for owner-authored RIM channel posts:

- Existing bridge rows gain `sync_rim_to_telegram` (enabled by default, so existing active mappings become bidirectional).
- The RIM channel composer invokes `telegram-channel-bridge` with `action: "publish_rim_post"` after a successful RIM database insert. A Telegram delivery failure does not roll back the already-published RIM post.
- The Edge Function verifies the authenticated RIM user owns the destination channel and refuses channels whose E2E mode is not `off`.
- Text, image and GIF posts use Telegram `sendMessage`, `sendPhoto` or `sendAnimation`. Long text is split into Telegram-safe chunks.
- `rim_telegram_bridge_outbound_deliveries` records each (bridge, RIM post) pair. Service-role-only claim/finish RPCs prevent duplicate concurrent sends and permit retry after a recorded failure.
- The inbound Telegram webhook path remains unchanged; inbound mirrored posts are not automatically re-published by this client-side RIM composer path, avoiding a direct echo loop.

**Deployment status:** source and migration are committed to `main`, but live Supabase migration application and Edge Function deployment have not been performed or verified in this session. Apply `20261220003600_rim_telegram_channel_bridge_bidirectional.sql` before deploying the updated function. Native RIM post reverse media currently covers the channel post's `image_path` (photo/GIF); arbitrary multi-attachment and video publishing are not yet claimed as supported.
