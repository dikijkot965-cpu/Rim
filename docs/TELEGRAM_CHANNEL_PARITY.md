# Telegram channel publication parity

This increment ports three channel-level behaviours into the RIM channel architecture without importing Android UI classes or replacing the existing feed:

- **Protected content:** the channel owner can disable the built-in copy, share-link and forward actions in the RIM publication menu. The feed controller also rejects those delegated actions when the policy is active.
- **Author signatures:** publication cards show the publishing administrator's display name only when enabled.
- **Reaction policy:** owners can allow all reactions, restrict reactions to a configured list of up to 20 emoji, or disable reactions. The client renderer reflects the selected mode and a PostgreSQL trigger independently enforces it on writes to `channel_reactions`.

## Architecture

- `channel_telegram_settings` stores channel-scoped preferences.
- `rim_channel_get_telegram_settings` reads the settings for an authenticated channel reader.
- `rim_channel_update_telegram_settings` is the only write path. It checks channel ownership, admin membership or superadmin status, validates the reaction policy, and records the change in `channel_admin_action_log`.
- `rim_guard_channel_reaction_settings` is a database trigger. Client-side hiding is not treated as an authorization boundary.
- `ChannelSettingsRepository` loads settings; `ChannelCommandService` validates and saves; `ChannelSettingsController` renders and hydrates the publication tab; `ChannelFeedRepository` loads the settings into the feed read model; `channel-publication-renderer` and `ChannelFeedController` apply the UI policy.

## Deployment and verification

Apply migration `20261220153000_rim_telegram_channel_publication_controls.sql` before deploying the client bundle. The migration assumes the existing RIM schema objects `channels`, `channel_members`, `channel_posts`, `channel_reactions`, `channel_admin_action_log`, `app_can_manage_channel`, and `app_user_roles`.

Run:

```sh
node --test --test-concurrency=1 tests/channel-telegram-parity-settings.test.js tests/channel-settings-controller.test.js tests/channel-settings-repository.test.js tests/channel-feed-repository.test.js
npm run check:syntax
npm run build:cloudflare
```

## Explicit limits

This is a focused parity increment, not a claim that RIM now fully reproduces Telegram Channels. Protected content currently suppresses RIM's built-in copy/forward UI and rejects those UI actions; it cannot prevent screenshots, external capture, or a privileged client retrieving media URLs. The existing storage authorization and signed-URL lifecycle remain the actual media-access boundary. Telegram's native Android classes are not transplanted into the browser application; their user-visible behaviours are adapted to RIM's controllers, Supabase contracts and CSS.
