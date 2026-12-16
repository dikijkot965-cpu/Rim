# Telegram-style channel UI

The channel surface uses the existing RIM channel feed, membership, moderation, invitation, media and discussion services. The presentation layer is scoped to `rim-cf-*` and `rim-channel-settings` selectors so direct chats and groups retain their own UI.

## Implemented presentation

- Compact Telegram-like channel header, avatar, subscriber line and overflow actions.
- Message-style publication cards, pinned publication strip, reactions, comments, media gallery and channel tabs.
- Mobile-first spacing and desktop max-width behavior.
- Channel settings expose avatar, title, description, public/private access, username, discussion group, invite creation, member roles, subscriber moderation and active restrictions.

## Backend boundaries

- Subscribe/leave, publishing, reactions, comments, moderation, roles, invite creation/revocation, scheduled posts and discussion navigation use existing RIM commands/RPCs.
- Role selector values are aligned with the deployed `channel_members_role_check` constraint: `admin`, `editor`, `subscriber`.
- This UI does not invent Telegram-only server capabilities. Message signatures, granular per-admin capability matrices, slow mode, content protection and custom reaction catalogs are not exposed until their server-side contracts exist.
- No SQL migration or production database mutation is part of this UI change.

## Verification

Run `npm test`, `npm run check`, `npm run check:syntax` and `npm run build:cloudflare`. Browser verification is still required on Android after the updated Pages build is deployed.
