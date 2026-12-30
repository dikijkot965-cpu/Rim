# ADR-2026-12-30: Message integrity, durable outbox and Realtime tombstones

## Status

Proposed in PR #275. Application code and tests are committed to the PR branch. The SQL migration is pending and has not been applied to production.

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
8. E2E group activation readiness requires at least two members and an active registered E2E device for every member. A one-member private group remains pending; the system must not silently downgrade it to plaintext or auto-activate it.

9. Serialize composer sends with a per-conversation FIFO queue. Add the optimistic bubble and capture the stable client ID/reply/topic metadata at enqueue time; serialize within a chat while allowing independent chats to progress concurrently.

## Consequences

- Conversation-filtered Realtime subscriptions can receive deletion tombstones as UPDATE events.
- Existing legacy outbox arrays are migrated to independent item records on read.
- Storage object cleanup can fail if the Storage API is unavailable; the user is notified while the message tombstone remains committed. Automatic retry of failed object cleanup is not yet implemented.
- Existing single-member pending E2E groups remain fail-closed until another member joins and completes device registration. Removing the redundant Storage policy leaves the explicit reference-based and owner/channel policies.
- Any trusted SECURITY DEFINER RPC that mutates chat_messages still requires its own authorization audit; column grants do not replace RPC-level checks.

## Rollout and validation

Current implementation branch: `fix/rim-message-send-queue-validated-20261230`. CI verification is required before merge.

- Replay migration 20261230113000 on an isolated PostgreSQL/Supabase branch.
- Run negative tests for created_at, edited_at, sender_id, conversation_id, forwarding metadata, direct DELETE, and unauthorized attachment cleanup.
- Test ordinary text, image/file forwarding rollback, deletion propagation across two clients, offline reconnect with more than 50 new messages, and timeout retry with the same client_message_id.
- Verify E2E readiness with one member, two members with all devices ready, and two members with one device missing.
- Apply to production only after isolated validation and explicit migration approval. Keep database push blocked until then.
