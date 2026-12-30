# ADR-2026-12-30: Message integrity, durable outbox and Realtime tombstones

## Status

Accepted and implemented. The message-integrity migration was applied to the connected Supabase project as version `20261230101843`. Media-send queue changes are merged in PR #283; E2E pending-group recovery and readiness gating are merged in PR #284. PR #285 aligns the repository migration filename and CI references with the applied version.

## Context

The message audit identified four interacting correctness and security risks: outbox snapshots could overwrite concurrent enqueue operations; localized request timeouts were not classified as retryable; reconnect catch-up could leave gaps and stale rows; and authenticated clients had broad UPDATE/DELETE privileges over message identity and routing fields. Physical DELETE events are not reliably filterable by conversation ID in Supabase Realtime.

## Decisions

1. Persist each outbox item under its own localStorage key. Keep a migration reader for the legacy per-user JSON array. Flush and enqueue now update/remove only the affected item key, avoiding cross-tab whole-array overwrites.
2. Use typed timeout codes and preserve the stable outbox/client-message ID through retries.
3. On reconnect, refresh all currently visible server-backed message IDs and page new rows after the cursor, with a bounded catch-up pass.
4. Represent user deletion as a server-stamped tombstone UPDATE. The database clears message body/media metadata, removes attachment metadata, and the sender's client attempts deletion of owned chat-file objects.
5. Restrict authenticated UPDATE to message body and deleted_at. The database stamps created_at/edited_at, validates forwarding provenance on top-level client INSERT, rejects client mutation of immutable fields, and revokes authenticated physical DELETE. Trusted nested SECURITY DEFINER trigger inserts (for example, bot replies) are allowed at trigger depth greater than one, still receive server timestamps, and do not consume the human sender's rate-limit quota.
6. Apply a serialized server-side per-user limit of 12 new messages per 10 seconds. Idempotent retries of an already accepted client_message_id do not consume another slot.
7. Drop the legacy path-only `Chat members can view images` storage policy. Exact message-image, attachment, E2E, channel-post and owner-read policies remain responsible for legitimate access, so supported access is governed by explicit owner-read or message-reference policies rather than folder membership alone.
8. E2E group activation enters `pending` only when at least two members exist and every member has an active, registered compatible E2E device. Existing one-member `pending` groups are restored to `off` only when `is_secret` is false and no encrypted payload/version exists. Groups with encrypted history are preserved and require explicit recovery; ciphertext-bearing data is never silently downgraded.

9. Serialize composer sends with a per-conversation FIFO queue. Add the optimistic bubble and capture the stable client ID/reply/topic metadata at enqueue time; serialize within a chat while allowing independent chats to progress concurrently.

## Consequences

- Conversation-filtered Realtime subscriptions can receive deletion tombstones as UPDATE events.
- Existing legacy outbox arrays are migrated to independent item records on read.
- Storage object cleanup can fail if the Storage API is unavailable; the user is notified while the message tombstone remains committed. Automatic retry of failed object cleanup is not yet implemented.
- Pre-existing one-member pending groups without encrypted history are restored to `off`; groups with any encrypted payload/version remain untouched. New activation requests do not enter `pending` until all group members have compatible active devices. Storage reads remain governed by explicit owner, channel-member, conversation-member, or E2E-member policies.
- Any trusted SECURITY DEFINER RPC that mutates chat_messages still requires its own authorization audit; column grants do not replace RPC-level checks.

## Rollout and validation

Validation and rollout:

- Migration `20261230101843_rim_chat_message_soft_delete_and_immutable_fields` passed PostgreSQL 17 migration replay and was applied to the connected Supabase project on 2026-12-30.
- Production verification confirmed `deleted_at`, the insert/update guard triggers, attachment cleanup trigger, UPDATE grants limited to `body` and `deleted_at`, and no authenticated DELETE grant.
- Production verification found zero one-member pending groups after migration; groups with encrypted history were excluded from recovery.
- CI covers negative mutation tests, forwarding provenance, server timestamps, direct DELETE denial, rate limits, E2E readiness and encrypted-history preservation.
- Real two-account/two-device acceptance, offline deletion reconciliation for older history, automatic Storage-object cleanup retries, and 10,000-user load testing remain unverified.
- Two older repository migrations remain absent from the production migration ledger (`20261220003600_rim_telegram_channel_bridge_bidirectional` and `20261227183000_rim_channel_daily_analytics_v1`). They were not applied as part of this message-integrity rollout; reconcile them separately before running a broad `supabase db push`.
