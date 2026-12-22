# RIM channel design v2

Date: 2026-12-22

## Reference implementation

The visual and interaction audit used the official Telegram for Android repository:
- Repository: https://github.com/TelegramMessenger/Telegram-Android
- License: GPL-2.0
- Relevant source areas inspected: `ChatEditActivity.java`, `ChatReactionsEditActivity.java`, `ChannelAdminLogActivity.java`, `MessageStatisticActivity.java`, and `ChatUsersActivity.java`.

RIM does not import Android UI classes or copy Telegram source files. The reference is used to understand channel information hierarchy, administration entry points, audience controls, reaction settings and statistics. The implementation remains native to RIM's JavaScript/CSS/Supabase architecture. Any future direct reuse of GPL-covered source code requires a separate license-compatibility review.

## Implemented in this visual pass

The existing RIM channel surface already provides the application structure and data-backed sections. This pass consolidates its visual treatment through the scoped `assets/css/rim-channel-telegram.css` layer:

- compact channel header with identity, audience count and contextual actions;
- channel profile block with avatar, title, handle, description and subscribe state;
- horizontally scrollable section navigation;
- publication cards with author identity, pinned state, media, reaction controls and comment area;
- publication context menu and reaction picker;
- pinned-publication, poll, information and administrator surfaces;
- composer, media gallery and image/video lightbox;
- mobile safe-area spacing, narrow-screen layouts, visible keyboard focus and reduced-motion behavior.

The stylesheet is loaded with a new cache key in `index.html`. The design-contract test checks the required selectors and mobile/accessibility rules.

## Existing application functionality retained

This change does not replace the channel domain or persistence layer. It preserves the existing `ChannelFeedController`, `ChannelSettingsController`, `ChannelFeedRepository`, publication renderer, media renderer and their Supabase contracts. Existing posts, polls, reactions, comments, pinned posts, media, links, member roster, join requests, scheduled posts and administrator audit views remain owned by their current controllers and repositories.

## Validation

- Added `tests/channel-telegram-design.test.js`.
- GitHub Actions was triggered by the main-branch commits; final status must be read from the corresponding workflow runs before calling the change verified.
- No local browser visual-regression run is claimed in this environment.

## Not included / remaining parity work

This is a visual-system pass, not a claim of complete Telegram Channels feature parity. Remaining work includes an end-to-end screenshot comparison against the target Telegram version, visual QA on real Android viewport sizes, and any missing server-backed channel capabilities identified by that comparison. Features must not be presented as available merely because a visual control exists.


## Telegram WebK source comparison — 2026-12-22

For a web-native reference, the audit also inspected the public Telegram Web K source:
- Repository: https://github.com/morethanwords/tweb
- License declared by the repository: GPL-3.0.
- Relevant channel-management surfaces inspected: `editChat.tsx`, `chatAdministrators.tsx`, `chatMembers.tsx`, `chatRequests.tsx`, `chatReactions.tsx`, `statistics.tsx`, `chatDiscussion.tsx`, and `adminRecentActions/index.tsx`.

The WebK comparison is more directly applicable to RIM's browser-based client than Android view classes. It confirms the importance of separating channel identity/editing, audience, administrator permissions, join requests, reaction policy, discussion linkage, statistics and recent actions into distinct management surfaces. RIM retains its own controllers, domain rules, Supabase repositories and authorization model; no Telegram source code, assets or icons were copied.

### Gap closed in this pass

The channel settings renderer already emitted a dedicated `rim-cs-tabs` navigation and an accessible close action, but the channel stylesheet did not define those selectors. The new scoped rules provide horizontally scrollable active-state tabs, mobile scroll snapping, visible keyboard focus, a consistent close control and reduced-motion behavior. This is a presentation-only change; it does not add unsupported server capabilities.

### Remaining parity boundary

The WebK source contains capabilities whose behavior depends on Telegram's server API and data model. RIM must not imply those are implemented merely by copying their appearance. Channel statistics and any additional granular administrator permissions remain subject to a separate RIM domain/API audit before their controls are exposed.


## Telegram channel conversation redesign — 2026-12-23

This pass corrects the previous over-emphasis on the profile hero and per-post social-card header. The default Posts view now follows a compact channel conversation hierarchy:

- the channel identity remains in the sticky top bar;
- the duplicated large profile hero is removed from the message timeline;
- the administrator dashboard is not injected above every timeline; it is retained on the About surface;
- posts use a compact channel label, message content/media, timestamp and edited marker;
- the post action menu remains available to authorized managers;
- reactions, comment entry, pinned state and E2E restrictions remain owned by existing domain/controller behavior;
- multi-attachment media uses a compact two-column layout, with a single attachment remaining full width;
- date separators, dark conversation surface, mobile safe-area and keyboard focus are explicitly styled.

No view counts are fabricated: the current channel_posts read contract does not select or persist per-post view counts. Telegram server-backed capabilities are not represented as implemented in RIM. This is a RIM-native presentation adaptation, not a copied Telegram implementation.

### Validation additions
- Publication renderer contract tests cover semantic timestamps, edited state and compact attribution.
- Channel design tests assert that the duplicated hero is absent from the enriched timeline and the new visual hierarchy is present.
- The complete project verification and browser smoke workflows must be checked against the new commit before claiming full verification.


### Follow-up correction
The manager quick-action panel is now rendered inside the About section rather than before the channel navigation. The now-obsolete duplicate hero join/E2E controls were removed from the enriched timeline renderer; subscription and E2E setup remain in the initial shell and settings flows. The manager panel is visible only when that About section is active.


### Manager and E2E parity correction
The manager quick-action panel is retained in the DOM for managers and shown only on the About tab, avoiding a dashboard above every channel timeline while preserving existing shortcuts and role-scoped settings. The compact top bar retains the manager count. Private manager channels with E2E pending/required receive an explicit E2E action banner; plaintext media, polls, reactions and comments remain blocked by the existing policy.


### Timeline completion pass
The administrator composer now follows the publication history (and remains sticky at the bottom of the channel view), matching the channel-message workflow rather than placing the editor above the feed. Pinned posts and polls remain ahead of the history. Multi-attachment posts now use Telegram-like album geometry, including the three-item large-plus-two layout. The stylesheet cache key is bumped with this pass.


### Secondary channel surfaces
The parity layer now also styles all secondary channel UI surfaces: manager metrics, comment bodies and reply previews, emoji categories and custom reaction input, forward-target picker, link rows, media upload hint, empty/end-of-feed state and the discussion shortcut. The media input is visually hidden without removing it from the programmatic file-picker flow. Styles remain scoped to `#rimChannelFull`.


### Theme compatibility
The Telegram-like channel surfaces now inherit RIM's active design theme rather than forcing dark colors. Explicit Telegram-inspired light and dark palettes are provided, while the imperial and seasonal themes continue to supply their own RIM tokens. Channel settings also receive a dedicated light-theme adaptation. This avoids changing the user's global appearance preference when opening a channel.


### Channel management theme parity
The settings modal, profile card, section tabs, form fields, role choices, member rows and action buttons now inherit RIM's active theme tokens. The light theme keeps Telegram-like pale surfaces; imperial, dark and seasonal themes retain their own palettes. No global theme setting is modified.
