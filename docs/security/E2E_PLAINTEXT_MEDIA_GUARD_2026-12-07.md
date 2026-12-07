# E2E plaintext media and Storage guard — 2026-12-07

## Production finding (read-only)

The active `chat-files` bucket is private, but its upload policies call `private.rim_chat_media_upload_allowed(name)`, which previously enforced image/video moderation flags only. It did not inspect the target conversation's or channel's E2E mode. Audio and other file extensions fell through to `true`.

The production RLS policies also allowed conversation members to insert rows into `chat_message_attachments` and `chat_voice_messages` without an E2E-specific trigger. The existing encrypted-message trigger required an encrypted payload and an empty body for E2E-required conversations, but it did not reject `image_path`, stickers, topic/reply/forward metadata, or separate attachment/voice rows.

The client already blocks unsupported media in E2E-required conversations. That is not a sufficient server-side boundary: a direct Storage/API request can bypass the client.

The bucket is private and existing read policies still require a member-visible message/attachment relationship. This audit does not claim that every unauthorized upload was publicly readable. The finding is that plaintext media objects and metadata could be created inside E2E scopes despite the client prohibition.

## Read-only production snapshot

The active Supabase project was inspected without changing its schema. At the audit snapshot:
- 3 pending secret direct invitations existed, with no chat messages in those conversations.
- 0 E2E channel posts had a plaintext `image_path`.
- 0 E2E conversation attachment rows existed.
- 0 E2E voice metadata rows existed.
- 0 E2E channel wallpaper paths existed (2 channel wallpapers overall).
- 0 E2E channel reactions, polls, poll votes, comments, or scheduled posts existed.
- 2 pending private E2E groups contained 27 messages; 18 had plaintext sticker/forward metadata. One plaintext message reaction also existed in a pending group. There were 0 E2E chat polls or poll votes. These rows must remain quarantined until explicitly reconciled.

The latest live read-only revalidation found that all 27 rows are legacy plaintext records: none has an encryption version or encrypted payload, 26 have a non-empty body, 17 have forwarding metadata, and one has a sticker reference. There is one plaintext message reaction. Each group currently has exactly one member and one active registered device; both are private, pending, non-secret groups. These records are not encrypted and must never be represented as such.

The revised preflight treats historical messages and reactions in pending scopes as retained legacy history rather than a reason to postpone installing server-side quarantine. It emits an inventory notice and does not mutate these rows. The migration still fails on invalid plaintext rows in `required` scopes and on unsupported E2E attachments, voice, polls, pending channel posts and other side-table content.

This does **not** reconcile or encrypt the old history. New plaintext messages/reactions remain blocked in pending scopes, and the activation guard refuses promotion to `required` while legacy messages or reactions remain. The active group-member guard also refuses adding new members while the group is pending. Recheck all counts immediately before deployment; they are not permanent invariants.

## Encrypted media transport

The client now encrypts supported images and voice recordings with per-file AES-256-GCM keys before Storage upload. The content key, sender binding, message ID, MIME type, size, digest, and audio duration (when applicable) are carried inside the Signal-encrypted message. The server stores only an opaque `.bin` object under the dedicated `user/conversation/e2e/` path. Conversation members can read that ciphertext through the E2E-specific Storage policy; the timeline downloads and decrypts it locally.

The guard continues to reject legacy plaintext image, voice, document, and attachment paths in pending/required E2E scopes. Unsupported media types remain fail-closed.

## Migration fix

The migration starts with a read-only preflight. Historical messages and reactions in pending scopes are reported and retained unchanged so the server-side quarantine can be installed without a destructive cleanup. The preflight still aborts on invalid plaintext in required scopes and on unsupported E2E side-table records. The activation guard continues to reject promotion of a pending conversation containing legacy messages, attachments, voice, reactions or polls.


`20261207040000_rim_e2e_plaintext_media_guard.sql`:

- Makes the Storage policy helper inspect the target conversation/channel before allowing any upload extension.
- Applies the same E2E helper to the `chat_files_update_own_folder` policy's `USING` and `WITH CHECK` expressions, closing the Storage upsert/overwrite path as well as fresh INSERT uploads.
- Takes a row-level SHARE lock on the target scope so a concurrent transition into E2E cannot race an upload authorization.
- Blocks legacy plaintext media in `pending` and `required` scopes, including audio, documents, images and video. A narrow exception permits only opaque `.bin` objects under `user/conversation/e2e/` when the conversation is already E2E-required; the descriptor and content key are carried inside the Signal message.
- Fails closed for secret direct chats in an invalid E2E mode, unknown E2E modes, malformed channel paths, missing conversation rows, and folder-only conversation paths.
- Preserves ordinary-chat media settings and personal Storage namespaces.
- Extends the encrypted-message trigger to reject plaintext image/sticker/topic/reply/forward metadata and blocks all messages while an E2E scope is pending.
- Adds BEFORE INSERT/UPDATE guards to `chat_message_attachments` and `chat_voice_messages`, taking a SHARE lock on the parent message before checking its conversation.
- Adds server-side guards for `message_reactions`, `chat_polls`, `chat_poll_options` and `chat_poll_votes`; ordinary chats remain supported while E2E scopes reject plaintext reactions and polls.
- Adds a conversation activation guard that refuses to enable E2E while plaintext messages, attachments, voice, reactions or polls remain. Existing pending plaintext history therefore remains quarantined and cannot be relabelled as encrypted.
- Client-side scope handling now treats `pending` as an enforced quarantine state: direct/group plaintext sends, offline outbox writes, attachments, reactions and channel plaintext controls are blocked. Missing scope verification or an unknown outbox conversation type also fails closed.
- Rejects inconsistent E2E metadata on ineligible/public scopes instead of treating it as plaintext-off; a missing E2E schema can preserve legacy mode only after confirming `is_secret=false` on a direct conversation; null/unknown secret flags fail closed.
- Replaces the `chat_files_update_own_folder` policy so both `USING` and `WITH CHECK` call the E2E-aware helper; this blocks upsert overwrite and moves from personal folders into E2E folders.
- Adds channel-content triggers for posts, polls, poll votes, reactions, comments, scheduled posts and wallpapers. Only encrypted text-only posts are permitted in private E2E channels; public channels cannot be E2E-enabled.
- Extends the existing channel-post plaintext guard to reject `image_path` in E2E-required private channels, including updates that point to previously uploaded personal files.
- Covers both `channels/channel_id/user_id/file` and `user_id/channels/channel_id/file` Storage paths, and blocks plaintext wallpaper metadata for pending/required E2E channels.
- Uses `FOR SHARE` on the parent message before validating attachment metadata, serializing attachment creation against message conversation moves.
- Rejects NULL/empty Storage names and empty path components instead of treating malformed paths as personal namespaces.
- Leaves historical attachments untouched; this migration does not delete files or retroactively claim that legacy media was encrypted.

## Concurrency and compatibility

The Storage policy helper is VOLATILE because it takes a row-level SHARE lock on the target conversation/channel. E2E activation takes an UPDATE lock on that same row, so upload authorization and scope transition serialize rather than relying on a stale STABLE snapshot. The guard also rejects a conversation/channel folder without a filename, preventing a path-shape bypass.

## Verification

The PostgreSQL 17 integration fixtures use isolated databases and test:
- normal conversation and channel media compatibility;
- E2E-required plaintext, pending, secret-misconfigured and unknown-mode upload rejection; and acceptance of the dedicated opaque E2E `.bin` namespace;
- image, video, audio, document, NULL/empty, repeated-separator, trailing-empty and folder-only Storage paths;
- Storage UPDATE/UPSERT attempts to overwrite an existing E2E object or move a personal object into an E2E folder;
- encrypted text-only message acceptance;
- migration installation with a pre-existing pending plaintext message/reaction, proving both rows remain unchanged;
- rejection of new pending-scope plaintext messages and reactions after installation;
- rejection of pending-to-required activation while legacy history remains;
- rejection of invalid required-scope plaintext by the preflight;
- plaintext message, image path, sticker metadata and E2E attachment/voice metadata rejection;
- updates that attempt to move attachments or voice metadata into an E2E scope;
- Storage UPDATE/UPSERT overwrite and personal-to-E2E path moves;
- E2E channel post, poll, poll-vote, reaction, comment, scheduled-post and wallpaper INSERT/UPDATE attempts;
- E2E channel-post INSERT/UPDATE attempts to attach an existing plaintext object;
- pending and unknown-mode private channel writes fail closed; public channels cannot be E2E-enabled;
- NULL, empty, repeated-separator and trailing-empty Storage paths;
- least-privilege function execution grants.

## Deployment safety

This change is now included in `supabase/migrations/20261207040000_rim_e2e_plaintext_media_guard.sql`. It has not been applied to production. No production rows, Storage objects, RLS policies, functions or triggers were modified by this work. The quarantine path preserves pending legacy history while blocking new plaintext writes; a dedicated `.bin` namespace is reserved for the new Signal-encrypted image pipeline. This does not make existing rows or files encrypted.

A separate privacy migration `supabase/migrations/20261207020000_rim_e2e_group_privacy_invariant.sql` is included because the live `rim_group_update_settings` RPC can change `is_private` without checking pending/required E2E state. The active member-add guard prevents adding members to pending groups, but it does not prevent changing their visibility flag. The migration blocks public visibility and conversation-type changes while E2E remains pending/required. Its PostgreSQL integration fixture is part of the security SQL workflow.

The two SQL migrations were replayed together inside an explicit `BEGIN`/`ROLLBACK` transaction against the live production schema. The complete DDL/function/trigger/policy replay succeeded; the transaction was rolled back. A follow-up catalog query confirmed the production migration count remains 156, the pending E2E snapshot remains 2 groups / 27 messages / 1 reaction, and no staged guard trigger persisted. This is schema-compatibility evidence, not deployment evidence.

Neither migration has been applied to production. Do not run `supabase db push` without a separate reviewed deployment, complete schema-equivalence preflight, and post-deployment verification.
