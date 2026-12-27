# Third-party notices

## Telegram Web K (TWeb)

- Project: https://github.com/morethanwords/tweb
- Upstream source files adapted: src/components/sidebarLeft/tabs/newChannel.tsx, src/components/sidebarRight/tabs/editChatInviteLink.tsx, src/scss/partials/_chatTopbar.scss, src/scss/partials/_chatBubble.scss, src/scss/partials/_chatVariables.scss, and src/scss/partials/_chatlist.scss
- Upstream license: GNU General Public License, version 3.0 (GPL-3.0-only)
- Upstream repository identifies Telegram Web K as GPL v3; the full license text is included in the repository root as LICENSE.

RIM's channel-create controller and invite-link editor are modified adaptations of the upstream create-channel and invite-link flows. The channel feed, message bubble, topbar, media, directory and settings presentation also adapt the upstream Web K visual patterns into RIM-owned markup and CSS. The SolidJS tab lifecycle, AppChatsManager, MTProto peer IDs, Telegram translation keys and Telegram avatar manager were replaced with RIM's DOM lifecycle, ChannelCommandService, atomic Supabase RPC and RIM Storage. RIM-specific validation, privacy controls, E2E flag handling, Supabase RPC wiring, event handling and error handling are modifications. Telegram's paid invite subscription and member-approval options were intentionally not ported because RIM has no verified matching backend contract.

The adaptation was added on 2026-12-26. It is not an unmodified copy of the upstream component. The TWeb source and its contributors retain their upstream copyright; this notice does not claim ownership of Telegram's code, marks or branding.

The repository's integrated TWeb-derived channel work is distributed under GPL-3.0. Other third-party dependencies retain their respective licenses; see their upstream notices.


### Channel visual adaptation source reference

- Reviewed upstream revision: `morethanwords/tweb@d738cc3564703c9073ecb2dbba82802530e76e35` (`master`, inspected 2026-12-27).
- Relevant upstream visual and behavior references: `src/components/chat/chat.ts`, `src/components/chat/topbar.ts`, `src/components/chat/bubbles.ts`, `src/components/chat/chatType.ts`, `src/components/news/channelControls.ts`, `src/components/news/channelControls.module.scss`, `src/scss/partials/_chatBubble.scss`, and `src/scss/partials/_chatBubbleless.scss`.
- RIM's `assets/css/rim-channel-tweb-exact.css` is a scoped adaptation of the upstream topbar, incoming-message bubble, media, reaction and channel-surface patterns. It is not an unmodified upstream stylesheet. RIM retains its own DOM, feed lifecycle, media signing, authorization and Supabase contracts.
