# Telegram private bot

## Production state — 2026-12-17

- Unified Supabase Edge Function: `telegram-channel-bridge`, version **15**.
- Telegram OIDC Edge Function: `telegram-auth`, version **12**.
- Deployed v11 `index.ts` and `telegram-media.js` match the source at main commit `9e643fbd0167e82cfb208373c3895be0d975aff1` byte-for-byte.
- Production migration ledger and repository inventory: **190/190 exact version matches**. Broad `supabase db push` remains disabled.
- The private bot currently relays text only. Media upload/forwarding, edit synchronization and delete synchronization in private chats are not implemented.
- The separate Telegram channel-post bridge supports media mirroring; it is not the same feature path as private-chat relay.

## Account linking

The bot links only to an existing RIM account. The user must sign into the intended RIM account, open **Настройки → Telegram**, and link the Telegram identity through Telegram OIDC before using `/start`.

The bot checks that the Telegram identity is already attached to the RIM account. It does not create a second RIM account, silently transfer an identity from another account, or automatically merge duplicate accounts.

## Commands

- `/start` — activate the private bot link after identity linking.
- `/help` — show instructions.
- `/chats` — list eligible conversations.
- `/use N` — select a conversation from that list.
- `/last` or `/last 15` — retrieve the latest 1–20 messages from the selected conversation.
- `/notify_on` — enable RIM-to-Telegram message notifications.
- `/notify_off` — disable notifications; Telegram-to-RIM text relay remains enabled.
- `/stop` — disable the bot link and clear pending notification deliveries.

E2E-enabled and secret conversations are excluded from listing, selection, history retrieval, message relay and notification delivery.

## Message and notification behavior

- Ordinary Telegram text is inserted into the canonical RIM `chat_messages` table as the linked user.
- Telegram update IDs are used for idempotent retries.
- RIM notifications are opt-in and default off.
- The notification outbox stores message/user references and delivery state, not message bodies. The dispatcher reads the canonical RIM message when sending.
- Telegram necessarily retains its own copy of messages delivered to the Telegram chat under Telegram's service and retention rules.
- `/last` renders image and GIF previews from signed Storage URLs; non-image attachments and stickers are shown as placeholders and their bytes are not forwarded.
- Private-chat media, edit and delete synchronization are not implemented.

## Delivery reliability

- Dispatch cron is active once per minute.
- Each claim batch is capped at 10 jobs.
- A two-minute claim lease recovers jobs abandoned by timed-out workers.
- Telegram API calls have an 8-second timeout; pg_net uses a 25-second HTTP timeout.
- Disabling notifications or unlinking clears pending/processing deliveries.
- The latest five cron requests returned HTTP 200 with `sent=0` and `failed=0`.

## Security boundaries

- The `/last` database function requires `e2e_mode='off'` and `is_secret=false` and independently rejects any message row with E2E encryption markers. Its EXECUTE grant is service-role-only.

- Webhook updates are authenticated with Telegram's configured secret token.
- The dispatch endpoint checks a separate secret held in Supabase Vault.
- Bot-only database RPCs are restricted to `service_role`; settings RPCs scope access through `auth.uid()`.
- Telegram link and outbox tables are not directly readable by `anon` or `authenticated`.
- E2E ciphertext, E2E plaintext and secret conversations are never forwarded to Telegram.

## Live acceptance still required

Production currently has **zero active Telegram user links**, zero pending notification rows, zero active channel mappings and zero channel delivery rows. Empty-queue dispatch is working, but an account-linked round-trip has not yet been demonstrated.

Acceptance requires linking a test RIM account, sending `/start`, selecting a non-secret conversation, sending text in both directions, toggling notifications and verifying cleanup after `/stop`. Private-bot media relay remains outstanding.


## v15 production state — 2026-12-17

- Active Edge Function: `telegram-channel-bridge` v15; deployed bundle SHA-256 `43204e0b0539d2949b4edfd21d0da4547082b27dd892a4c981604abf5aa06e40`, source commit `5b98abec99ca3cab8ba6b93e5cc535ad0780f238`. Telegram OIDC remains v12.
- Private bot supports text and bounded image relay (JPG, PNG, WEBP, GIF up to 5 MiB) in both directions. The `/last` command now includes image/GIF previews and safe placeholders for non-image attachments.
- Permanent image validation failures are acknowledged to the user without repeated Telegram webhook retries; transient download/storage failures remain retryable.
- Migrations `20261217123559`, `20261217124904` and `20261217125005` are applied. Production migration ledger is 194/194.
- CI passed 1,673/1,673 unit/regression tests, 6/6 Signal Relay tests, 3/3 browser smoke tests, PostgreSQL private-image/history integration, platform hardening and Pages deployment. Production still has zero linked bot users; live round-trip acceptance remains outstanding.
