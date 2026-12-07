# RIM hybrid E2E device transfer — 2026-12-07

## Scope

This implementation adds the RIM-native provisioning path for a second browser/device while retaining the pinned `@open-e2ee/signal-protocol-sdk@14.7.0` runtime and RIM's existing Supabase relay.

The transfer provisions the account's Signal identity and private-group master keys. It does not export pairwise session state or old local message history. Existing message history remains on the original device; the linked device establishes its own fresh sessions and receives future messages after its prekeys are synchronized.

## Cryptographic envelope

A joining device generates:
- an ephemeral X25519 receiver key pair;
- an ML-KEM-768 key pair;
- a separate Ed25519 device-approval key managed by the existing approval vault.

The X25519 and ML-KEM private keys are wrapped together by a non-exportable AES-GCM CryptoKey before persistence in IndexedDB. The raw receiver secrets are not stored as ordinary IndexedDB fields. The wrapping record is bound by authenticated additional data to the account ID and request address.

The primary device:
1. reads the server's pending request;
2. verifies its account, slot, expiry, and approval public key;
3. exports the ACI/PNI identity key pairs and available private-group master keys from its local Signal stores;
4. generates a random one-time link token;
5. seals the payload using X25519 + ML-KEM-768, HKDF-SHA-256, and AES-256-GCM;
6. signs the approval through the primary-device approval vault.

The envelope's authenticated context binds the account ID, server-assigned secondary slot, request address, expiry, and joining device's approval public key. The one-time link token and all transferred private key material are inside the ciphertext. The Relay receives public encapsulation values, the opaque envelope, and proof material; it does not receive the plaintext Signal identity or group keys.

The joining device opens the envelope locally, verifies every request binding, imports the identity and group master keys into its own device-specific encrypted store, and submits the redemption proof. The server slot remains unregistered until the Signal SDK synchronizes the imported identity and publishes device-specific prekeys.

## Local storage and activation

- Device 1 retains its historical database name for compatibility.
- Slots 2–5 use independent per-account OPFS/SQLite databases, with the SDK's encrypted IndexedDB fallback only when OPFS is unavailable.
- The runtime refuses to start a secondary slot without an imported ACI identity.
- The runtime verifies that the local approval public key equals the server-bound key for that slot.
- A newly redeemed active slot may be temporarily unregistered while the SDK performs its first sync. Incoming delivery is not started until the server directory confirms that the slot is active, enabled, registered, and still bound to the same approval key.
- The local group-state adapter preserves master-key and receive-record metadata in the pinned SDK v14.7 format. RIM's current relay does not expose the SDK's complete `groupServer` capability, so the SDK group-session manager is intentionally not enabled. Group delivery remains pairwise Signal fan-out; transferred group master keys are preserved locally but are not yet used for a shared Sender Key session. The linked device establishes fresh pairwise sessions for group members.

## Failure and retry behavior

- Wrong account, slot, address, expiry, approval key, or receiver private key causes envelope authentication or payload validation to fail.
- A revoked/disabled slot is refused before client creation.
- A non-empty secondary store without a matching import marker is never overwritten.
- An interrupted import is resumable only when the existing local identity matches the transaction fingerprint.
- Conflicting PNI or group keys cause a hard failure rather than an overwrite.
- Receiver secrets are wiped from the active JS buffers after envelope open; persisted wrapped secrets are deleted after successful redemption.
- A failed redemption leaves the wrapped transfer record available for a retry; it does not silently create a fresh Signal identity.

## Message and media delivery model

- Direct text, group text, images, and voice recordings use Signal-encrypted payloads.
- Group delivery currently uses pairwise Signal fan-out: one encrypted envelope per participant. It is E2E, but it is not yet a single shared sender-key ciphertext using the SDK group-message API.
- Image and voice bytes are encrypted with per-file AES-256-GCM keys. The key and authenticated descriptor are carried inside the Signal payload; Storage holds only opaque ciphertext.
- The timeline decrypts media locally after an authenticated download. The server does not receive a plaintext media path or content key in a chat-message row.
- Existing message history and old media are not copied to a newly linked device. Historical plaintext is not retroactively encrypted.

## Server deployment boundary

The SQL snapshots for the direct-invitation consent guard (`20261207010000`), group privacy invariant (`20261207_e2e_group_privacy_invariant`), primary-device proof (`20261207030000`), and plaintext-media quarantine (`20261207040000`) remain under `supabase/archive/unapplied/`. They are deliberately **not** part of `supabase/migrations/`, have not been applied to production, and must not be deployed by `db push` as part of this PR. Both `e2eDeviceLinkPrimaryProofEnabled` and `e2eEncryptedMediaStorageEnabled` must remain false until the snapshots are reconciled with the production migration ledger, moved through review into the deployable migration set, and verified alongside matching Edge Functions and Storage RLS policies against the production schema.

No production schema, data, functions, or migration ledger were changed by this implementation. When enabled, E2E image and voice attachments encrypt file bytes with AES-256-GCM before upload; only opaque `.bin` objects are stored, while their keys, MIME types, hashes and (for audio) duration travel inside the Signal payload and are decrypted locally. The `e2eEncryptedMediaStorageEnabled` flag defaults to false, so these uploads fail closed until the member-scoped Storage read policy and plaintext-media guards are deployed. Legacy plaintext attachments, documents, polls, and unsupported media remain blocked; existing historical media is not retroactively encrypted.

## Required release verification

Before enabling the feature:
1. pass the full Node unit/regression suite and the pinned-SDK architecture check;
2. pass browser smoke tests using two isolated browser profiles;
3. test primary approval, secondary redemption, first SDK sync, direct-message fan-out, private-group state fetch, restart persistence, and device revocation;
4. verify the new device cannot read the primary device's historical local message store;
5. deploy the migration before deploying/enabling the feature flag.

Do not describe multi-device support as production-enabled until these checks pass.
