# Telegram-style channel UI

The channel surface uses the existing RIM channel feed, membership, moderation, invitation, media and discussion services. The presentation layer is scoped to `rim-cf-*` and `rim-channel-settings` selectors so direct chats and groups retain their own UI.

## Implemented presentation

- Compact Telegram-like channel header, avatar, subscriber line, channel search trigger and settings/info actions.
- In-channel search filters the currently loaded publication cards without issuing a new server query; the result count is announced accessibly.
- Message-style publication cards, pinned publication strip, reactions, lazy-loaded comments, media and links galleries, polls, scheduled posts and channel tabs.
- Channel-management overview, member/admin lists, join-request review and scheduling controls for authorized managers.
- Responsive dark Telegram-inspired styling for the feed, settings modal, member rows, polls, search and mobile layouts.
- Full-height mobile channel view with safe-area-aware header and scrolling feed; settings sheet has bounded viewport height, internal scrolling, keyboard focus rings and reduced-motion support.
- The compatibility invite extension is explicitly disabled when the modular settings controller owns the surface; it never adds a second role editor or invite-creation control.
- Mobile-first spacing and desktop max-width behavior.
- Channel settings expose avatar, title, description, public/private access, username, discussion group, invite creation/revocation, member roles, subscriber moderation and active restrictions.
- The role editor has one canonical control set and uses only deployed role values (`admin`, `moderator`, `subscriber`); the legacy invite-list extension must not inject duplicate role fields or obsolete role values.
- The compatibility-only legacy settings fallback reads the checked public/private radio (not the first radio's value) and accepts the same 3–32 character username range as the modular controller.

## Backend boundaries

- Subscribe/leave, publishing, reactions, comments, moderation, roles, invite creation/revocation, scheduled posts and discussion navigation use existing RIM commands/RPCs.
- Role selector values are aligned with the deployed `channel_members_role_check` constraint: `admin`, `moderator`, `subscriber`.
- This UI does not invent Telegram-only server capabilities. Message signatures, granular per-admin capability matrices, slow mode, content protection and custom reaction catalogs are not exposed until their server-side contracts exist.
- No SQL migration or production database mutation is part of this UI change.

## Verification

Verification on commit `348c897450eb08203ff9ad7874899c2ba0cc6e45`: GitHub Actions build/verification, required browser smoke tests, architecture and syntax checks, full unit/regression suite, Signal relay integration tests and package staging all completed successfully. Platform-hardening verification also completed successfully. Cloudflare Pages build and deployment completed successfully. Android device-level visual verification remains outstanding.


## Avatar preview follow-up

- The settings profile now renders the channel's existing `avatar_url` when present, escapes the URL before inserting it into markup, disables referrer transmission for the remote image, and keeps the heraldic fallback when no avatar is set.
- The avatar is constrained to its circular frame with `object-fit: cover`; the file-picker and existing upload command remain unchanged.
- Regression tests cover the escaped URL, fallback rendering and responsive image styling.


## Full channel identity and responsive visual pass

- Restored the full channel identity block in the enriched feed: circular channel avatar, title, public/private descriptor, subscriber count and description are visible together rather than being hidden by compact-shell overrides.
- Reworked the identity block for narrow phones: avatar and title remain visible, subscriber count wraps beneath the title, and primary actions become a two-column grid.
- Refined publication cards, pinned-post treatment, active tab indicator, empty-feed state and media sizing while keeping the Telegram-inspired dark palette scoped to channel UI.
- Refined settings hierarchy, selected public/private state, profile card, security status and sticky save action.
- No backend behavior or Telegram-only server feature is fabricated; existing RIM commands and RPC contracts remain authoritative.


## Audience management follow-up

- The subscriber roster now includes live composition counters for total members, administrators, moderators and subscribers.
- Added local search across display name, username, member ID and role, plus a role filter. Filtering is delegated from the settings root and does not issue extra database requests.
- Each row has a distinct identity marker and role badge; the channel owner is explicitly marked and never receives moderation buttons.
- The roster announces the visible/total count and provides separate empty-roster and no-search-results states.
- Search, filter and roster styling are responsive for narrow mobile screens. No new backend contract or permission is introduced.


## Role and mobile navigation consistency

- The channel composer uses the canonical domain publishing rule: channel owners and administrators can publish; moderators and subscribers cannot. The separate manager flag remains owner/admin-only.
- The aggregate manager count includes both administrators and moderators and is labelled as the channel admin team, avoiding a misleading administrator-only count.
- Sticky section tabs use the safe-area-aware mobile header height so they do not overlap the top bar on devices with a status-bar inset.
- Regression coverage verifies that moderator and subscriber memberships cannot publish, and that publishing permissions stay consistent between the domain and feed controllers.

## Channel bridge management UX — 2026-12-17

- The channel owner can enter a Telegram public username, `t.me` link or numeric channel ID in the channel settings.
- The bridge list and controls remain scoped to the current RIM channel and retain the existing create, pause/resume and delete API actions.
- Supabase Functions error responses are parsed for their JSON error code so a Telegram permission failure is not presented as a generic transport failure.
- The settings modal uses shared responsive section cards for appearance, privacy, security and integrations. Existing settings action IDs and their handlers are preserved.
- Production log findings and Telegram API acceptance steps are documented in `docs/TELEGRAM_CHANNEL_BRIDGE.md`.


## Comment replies and keyboard reactions — 2026-12-20

- Channel post comments support left-swipe reply selection and a visible reply preview with cancel control.
- Reply references are stored in `channel_post_comments.reply_to_comment_id`; the migration trigger rejects cross-post reply targets.
- Comment writes continue through the existing Supabase RLS boundary and are blocked in channels whose E2E mode is required or pending.
- The reaction overflow control is now `🙌`; users can also enter a supported emoji sequence from the device keyboard instead of being limited to the curated grid.
- Production migration `20261220053400_rim_channel_comment_replies` is applied and verified; threaded replies are backed by the live schema guard.


## Modular tab policy and keyboard accessibility

- Channel tab availability is now defined in the pure `src/application/channel-tab-policy.js` module rather than duplicated inside the large feed controller.
- Public tabs are always available; member, admin, join-request and scheduled-publication tabs are exposed only to channel owners and administrators.
- The renderer normalizes stale or forged UI state to the public publications tab. The click handler independently rejects unavailable tabs before changing the active view.
- The tab strip uses the ARIA tablist/tab pattern, exposes a single selected tab, and supports ArrowLeft/ArrowRight/Home/End keyboard navigation.
- This is presentation-level defense in depth only. It does not replace server-side authorization; Supabase RLS and RPC checks remain authoritative.
- No database schema, production data or Edge Function was changed.


## Media renderer extraction

- Channel post attachments are rendered by the pure `channel-media-renderer.js` module, separate from the feed lifecycle controller.
- The renderer supports photo, video, audio/voice, sticker and document attachment presentation, and preserves text posts when signed media is unavailable.
- Attachment URLs still pass through the existing HTTP(S)/same-origin URL policy; names and labels are escaped before markup generation.
- Invalid, negative or non-finite file sizes are omitted instead of producing misleading `NaN КБ` labels.
- Unit coverage exercises media types, escaping, unsafe URL rejection, legacy single-image fallback and malformed file metadata.


## Supabase comment-reply migration hardening

- The pending additive migration for threaded channel comments now validates that reply targets belong to the same post, rejects direct self-replies and detects longer reply cycles through a recursive parent-chain check.
- The recursive query uses `UNION` rather than `UNION ALL`, so repeated rows terminate even if malformed historical data already contains a cycle.
- The migration is additive: one nullable self-reference, one partial index and one invoker trigger. It does not relax or replace the existing channel-comment RLS policies.
- Applied to the connected production Supabase project as migration `20261220053400_rim_channel_comment_replies`; the column, trigger function, trigger and partial index were all verified after deployment.


## Threaded-comment migration integration coverage

- Added an isolated PostgreSQL 17 integration scenario for the pending reply migration.
- The scenario verifies normal nested replies, same-post enforcement, self-reply rejection, longer-cycle rejection and `ON DELETE SET NULL` behavior.
- The test runs against a disposable database in CI; it does not touch the connected production Supabase project.


## Unified channel feature audit — 2026-12-20

- Publication cards render text, edited/pinned state, author identity, media attachments, reactions, poll summaries and comment entry points through the existing channel feed read model.
- Context actions include copy text, copy link, forward, pin/unpin, edit and delete. Manager-only operations continue through the existing command/repository boundaries.
- Reaction selection supports curated categories, searchable emoji and keyboard-entered emoji; reaction counts and the caller's selected state are derived from the channel reaction rows.
- Comments are lazy-loaded, profile-enriched and threaded with reply previews. The production trigger rejects cross-post targets and reply cycles; E2E-required/pending private channels remain fail-closed for plaintext comments.
- The media viewer builds a channel-scoped gallery from rendered media, supports previous/next, Escape and arrow-key navigation, traps keyboard focus and restores focus on close.
- Settings remain a separate modal/controller surface. Audience management includes role-aware subscriber/admin lists, search/filter, join-request review, invitations and moderation actions.
- Polls, scheduled publication queue, in-channel publication search and channel media/link galleries are wired to the existing repository methods. Search uses a channel-scoped Supabase query across publication history (up to 50 results per request), then enriches result cards with author profiles and reactions. One-character terms remain local to the already loaded feed to avoid excessive requests.
- Media URLs are sanitized at both rendering and viewer boundaries; filenames and captions are escaped. Database RLS/RPC policies remain the authorization source of truth.


### Channel administration audit

The manager-only **Журнал действий** tab reads `channel_admin_action_log`, an append-only channel-scoped table. RLS allows reads only to channel managers and inserts only when `actor_id = auth.uid()` and the actor can manage that channel. Authenticated users cannot update or delete audit rows. The client records successful post pin/unpin, edit/delete, join-request decisions and scheduled publish/cancel actions. This is a user-attributed application audit trail, not a tamper-proof database trigger log.
