# Username Exchange — production schema audit

Date: 2026-12-17
Scope: schema metadata and aggregate counts only. No handle values or account identifiers are copied into this document.

## Existing namespace sources

The production schema currently stores RIM usernames in:
- public.profiles.username
- public.channels.username
- public.rim_bots.username
- public.rim_rin_bot_registry.username
- public.rim_system_bot_registry.username

Telegram bridge usernames are external Telegram identifiers and are not part of the RIM username namespace.

## Aggregate findings

- Profiles: 7 handles.
- Channels: 3 handles.
- Bot registry: 1 handle.
- RIN bot registry: 1 handle.
- System bot registry: 1 handle.
- Two normalized-handle collision groups exist across namespaces: one has three claims and one has two claims.
- Profiles and channels do not currently have a shared global unique constraint. Their per-table uniqueness does not prevent a profile and a bot from claiming the same normalized handle.
- One existing profile handle does not match the proposed public-handle syntax. No existing value is changed by this audit.

## Consequences

A naive backfill into a globally unique username table would either fail or silently choose one claimant. Neither behavior is acceptable. The exchange must not list or sell any handle with unresolved claims.

Before activation, the registry migration must:
1. Preserve every source claim in a claim table.
2. Create one normalized namespace row per handle.
3. Mark cross-source collisions as conflicted and non-tradable.
4. Reserve bot/system handles as occupied and non-tradable.
5. Permit ordinary listings only when a verified profile/channel claim is controlled by the seller.
6. Permit platform-admin vanity reservations only when the namespace row has no claims.
7. Use a single atomic RPC for purchase, payment, ownership transfer, cooldown and audit.
8. Define the buyer destination and the seller's replacement/alias behavior before enabling account-bound handle transfers.

## Important product decision still required in engineering

A profile currently has one primary username. Selling it without a replacement/alias strategy can leave the seller without a stable public identifier, while replacing the buyer's primary handle can discard the buyer's old identifier. The exchange should introduce an alias-aware registry and update username resolution/search before enabling account-handle purchases. Channel-bound handles can be transferred to a buyer-selected channel without transferring the channel itself.

## Status

This is an audit only. No username registry, listing table, purchase RPC, username transfer, profile update or channel update has been applied to production. The existing domain contract remains non-authoritative until the global registry and resolver are implemented and tested.
