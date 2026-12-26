# Third-party notices

## Telegram Web K (TWeb)

- Project: https://github.com/morethanwords/tweb
- Upstream source file adapted: src/components/sidebarLeft/tabs/newChannel.tsx
- Upstream license: GNU General Public License, version 3.0 (GPL-3.0-only)
- Upstream repository identifies Telegram Web K as GPL v3; the full license text is included in the repository root as LICENSE.

RIM's channel-create controller is a modified adaptation of the upstream create-channel flow. The SolidJS tab lifecycle, AppChatsManager, MTProto peer IDs, Telegram translation keys and Telegram avatar manager were replaced with RIM's DOM lifecycle, ChannelCommandService, atomic Supabase RPC and RIM Storage. RIM-specific validation, privacy controls, E2E flag handling, event wiring and error handling are modifications.

The adaptation was added on 2026-12-26. It is not an unmodified copy of the upstream component. The TWeb source and its contributors retain their upstream copyright; this notice does not claim ownership of Telegram's code, marks or branding.

The repository's integrated TWeb-derived channel work is distributed under GPL-3.0. Other third-party dependencies retain their respective licenses; see their upstream notices.
