# Telegram private bot

## Current production state

- Private bot is part of the unified `telegram-channel-bridge` Edge Function, deployed as v8.
- Telegram authentication remains Edge Function v12.
- Production database migration ledger: 188/188 exact source matches.
- There are currently no linked bot users and no queued notifications. Cron dispatch is active and the latest five empty-queue requests returned HTTP 200.

## Account linking

The bot links only to an existing RIM account whose Telegram identity is already authenticated through Telegram OIDC. It does not create a new RIM account automatically, merge duplicate accounts, or silently transfer an identity from another RIM account.

The user signs into the existing RIM account with the matching Telegram identity, then starts the bot with `/start`.

## Private-chat commands

- `/start` — link or reactivate the bot connection.
- `/help` — show supported commands.
- `/chats` — list conversations eligible for bot relay.
- `/use N` — select a conversation from that list.
- `/stop` — disable the link and clear pending notification deliveries.

Only conversations that are neither E2E-enabled nor marked secret are eligible for server-side bot relay.

## Message support

The private DM bot currently sends and receives **text only**. Media, edit and delete synchronization in private bot chats are not implemented.

The separate channel-post bridge supports photos, video, GIF animation, stickers, documents, audio, voice notes, video notes, live photos, polls, locations, venues and contacts. Telegram's Bot API file-download limit is 20 MB per file. TGS stickers are preserved as downloadable files but are not animated inline, and albums are mirrored as separate posts.

## Notifications and delivery reliability

- RIM-to-Telegram notifications are opt-in and default off.
- E2E and secret conversations are excluded.
- The outbox stores message/user references, status, attempts and a claim timestamp; it does not store message bodies.
- Disabling notifications or unlinking clears pending/processing deliveries.
- Dispatch runs once per minute, claims at most 10 eligible messages, uses an 8-second Telegram API timeout and a 25-second pg_net request timeout.
- A two-minute lease recovers jobs abandoned by a timed-out worker. Failed sends use bounded retries; work that is no longer eligible is retired instead of remaining stuck.

## Security

- The webhook validates Telegram's configured secret token.
- The dispatch endpoint validates a separate secret held in Supabase Vault.
- Bot-only database RPCs are executable by `service_role`; notification settings RPCs scope access through `auth.uid()`.
- Telegram link and outbox tables are not directly readable by `anon` or `authenticated` roles.
- E2E and secret chat contents are never forwarded to Telegram.

## Outstanding acceptance

A real account-linked test is still required: link a test RIM account, start the bot, select a non-secret conversation, send a text message in both directions, disable notifications, and verify pending work is cleared. Private-bot media relay remains a separate implementation task.
