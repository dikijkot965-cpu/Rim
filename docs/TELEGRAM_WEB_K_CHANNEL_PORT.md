# Telegram Web K channel creation port

Adapted upstream source: morethanwords/tweb, src/components/sidebarLeft/tabs/newChannel.tsx (GPL-3.0). This RIM slice ports the creation flow rather than importing Telegram's SolidJS runtime, MTProto managers, peer IDs or language-pack system.

## Ported behavior
- Create-channel entry point in the RIM channel directory.
- Invite-link editor adapted from TWeb's editChatInviteLink.tsx: optional use-count limit and expiry duration, with validation and an explicit unlimited state.
- Avatar selection and preview, title, description, optional public handle.
- Public/private selection and a private-only E2E request.
- Duplicate-submit prevention, inline validation, error feedback and object-URL cleanup.
- Creation delegates to the existing ChannelCommandService.create and atomic rim_create_channel Supabase RPC; the browser does not insert channel rows directly.

## Adaptation boundaries
- Authorization remains enforced by the existing RPC and RLS.
- E2E selection only requests the existing server flag; it does not claim that E2E channel messaging is activated.
- Adding subscribers after creation is not exposed until a verified RIM channel-member invitation flow is wired.
- Telegram's paid invite subscriptions and approval-request toggles are not exposed because RIM does not have matching verified billing and approval RPC contracts.
- No database migration is required.
