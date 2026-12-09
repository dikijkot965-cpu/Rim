# Secret direct chats without peer acceptance — 2026-12-09

## Decision

Creating a secret direct conversation is an initiator action. The RPC `rim_create_secret_direct_chat(p_other_user)` creates the conversation and both membership rows atomically. The other participant does not have to accept an invitation before the conversation exists or before the Signal exchange can begin.

The client must not gate E2E scope readiness, message sending, or identity verification on `rim_e2e_direct_invitation_acceptances`.

## Important distinction

“No peer confirmation” does not mean “send plaintext while the peer is offline or unprepared”.

- Chat creation is immediate.
- The Signal runtime establishes pairwise sessions for registered devices.
- The E2E send path remains fail-closed until device/prekey and relay readiness is established.
- No message is sent through the ordinary plaintext message path for a secret scope.
- A peer without a registered compatible device can see the conversation, but encrypted delivery waits for device readiness.

This is a cryptographic readiness condition, not an invitation or consent workflow.

## Legacy SQL boundary

The production migration `20261128133411_rim_iteration_185_direct_e2e_invitation_and_peer_identity.sql` created an acceptance table and status/accept RPCs. The current client no longer uses them as an authorization gate.

The file `supabase/archive/unapplied/20261207010000_rim_e2e_direct_invitation_consent_guard.sql` is an un-applied candidate that adds a server-side pending-invitation message guard. **Do not apply this migration**: it encodes the superseded acceptance requirement and would contradict this product decision. Keep it archived for historical audit; do not promote it to `supabase/migrations`.

No production SQL was changed by this UI/runtime change. The acceptance table and RPCs are legacy compatibility artifacts until a separately reviewed cleanup migration is justified.

## Groups and channels

Secret groups and secret channels are created private and E2E-required from their first database row by the existing secret community creation path. Adding members does not require an accept button. The server continues to enforce membership, scope privacy, device readiness and encrypted-only message/media boundaries.

Public groups and public channels remain outside E2E.

## Search and local history

Ordinary chat search uses the conversation-scoped repository query. Secret-chat search runs against the current account's device-local encrypted cache: rows are decrypted in memory for matching and remain AES-GCM encrypted at rest. The search query and plaintext results are not sent to Supabase. Search is bounded to 5,000 local rows per conversation; if that limit is exceeded, the operation fails explicitly rather than silently returning a partial result.

## Removal

“Delete chat” from the chat actions menu removes the current user's membership only. It does not delete the other participant's history or pretend to revoke ciphertext already delivered to another device. Group/channel removal is subject to the existing server-side membership policy.

## Verification gates

- Unit/regression tests must cover immediate creation, no acceptance UI, no acceptance gate in `E2EScopeRepository`, and local-only E2E search.
- CI must pass on the final main commit.
- Production two-account Android/browser acceptance is still required to prove actual delivery, offline/reconnect, multi-device behavior and revocation. Automated relay tests alone do not prove this.
