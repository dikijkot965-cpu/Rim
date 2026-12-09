# RIM E2E multi-device runtime and production status — 2026-12-09

## Current decision

Secret-chat creation does not require the other participant to accept an invitation. A secret direct conversation is created with both membership rows atomically. The legacy direct-invitation acceptance RPCs and empty acceptance table have been removed from production.

A cryptographic device-trust handshake is a separate operation: it protects linking a new device to an account. It is not a request to accept a chat and does not gate ordinary secret-chat sending.

## Production deployment

- Migration `20261209100623_rim_e2e_remove_legacy_direct_invitation_acceptance` removed `rim_e2e_get_direct_invitation_status`, `rim_e2e_accept_direct_invitation`, and the empty `rim_e2e_direct_invitation_acceptances` table. The table had zero rows. The migration used no `CASCADE`.
- Migration `20261209101443_rim_e2e_primary_device_link_proof` added device-bound approval-public-key columns and replaced the legacy device-link RPC signatures with the primary-proof contract.
- `rim-e2e-device-link` is ACTIVE V2; `rim-e2e-relay` is ACTIVE V3. Both retain `verify_jwt=true`.
- The new device-link RPCs are executable by `service_role`; `authenticated` cannot call the begin RPC directly.
- Live catalog verification: both approval-key columns and all V2 RPC signatures exist; the old chat-invitation RPCs/table are absent.
- Current device inventory (2026-12-10): 3 active registered primary devices, 0 secondary devices, 0 pending link requests. Two primary devices have not been seen in seven days.
- The client feature flag `e2eDeviceLinkPrimaryProofEnabled` remains disabled. No secondary device has been enrolled in production.

## Architecture

### Chat creation and messaging

- Direct secret-chat creation is initiated by one participant and creates both memberships atomically.
- The obsolete peer-acceptance API is retired. The archived, unapplied consent-guard migration is historical only and must not be promoted.
- Direct messages, private-group messages and private-channel text use Signal Protocol pairwise sessions.
- Group delivery fans out separately to each member/device. This is not the SDK-managed Sender Key group protocol.
- Required E2E scopes fail closed. There is no plaintext fallback.
- Relay mailboxes store opaque ciphertext and recover pending envelopes on subscription/reconnect.
- The local message cache uses AES-GCM. Secret-chat search decrypts only the current account's local cache; the query and plaintext results are not sent to Supabase.
- Optional peer identity challenge/ACK is a safety-verification operation, not a chat-creation or message-send acceptance gate.

### Trusted secondary devices

- The primary device uses a non-exportable Ed25519 approval key bound to slot 1.
- The new device creates a separate non-exportable approval key and receiver-side X25519 + ML-KEM-768 key material.
- The transfer envelope combines X25519 and ML-KEM-768 shared secrets, derives an AES-256-GCM key using HKDF-SHA-256, and binds the envelope to account, slot, request address, expiry and device approval key.
- The primary device signs approval with its device-bound key. The new device proves possession of its own approval key before redemption.
- The server allocates slots 2–5, rejects duplicate approval keys, enforces expiry, and makes redemption idempotent without reactivating revoked slots.
- Each device uses an account-and-slot-isolated local Signal store. Message history is not copied by the identity-transfer envelope and must not be described as synchronized.
- The runtime requires a matching local approval key and server device-directory record before using a secondary slot.

## Verification coverage

Automated source tests cover:

- two-account Signal encryption/decryption;
- offline mailbox queueing and delivery after connection;
- mailbox recovery after realtime disconnect/resubscription;
- private-group and private-channel pairwise fan-out;
- linked secondary-device Signal fan-out using transferred account identity and independent ratchet storage;
- secondary-slot runtime selection and local-store isolation;
- transfer-envelope cryptography, approval-key binding, expiry, retry and revocation guards;
- local AES-GCM cache and local-only search.

The Supabase Relay integration harness uses the production adapter against a deterministic test backend. It is not a substitute for sending messages between real production accounts.

## Explicitly unverified / remaining

1. Real two-account production acceptance: online, offline, reconnect, duplicate delivery, account isolation and membership changes.
2. Real Android hardware acceptance and simultaneous browser/Android use.
3. Full primary approval → secondary redemption → restart → prekey replenishment lifecycle on real devices.
4. Complete revocation behavior: stop the revoked runtime, reject stale local sessions, refresh peer device lists and define session/key lifecycle on remaining devices.
5. Encrypted media support across all protected scopes. Private-channel media remains unsupported; document/voice/poll paths must not be represented as E2E-ready unless their ciphertext path is separately verified.
6. Secret-group creation currently checks initial members' registered device readiness. This is a cryptographic readiness check, not a peer acceptance prompt; sending remains blocked rather than downgraded when readiness is missing.

## Operational notes

- Production Relay inventory (2026-12-10): 13 unexpired envelopes, 7 undelivered (5 ciphertext and 2 prekey bundles); oldest undelivered envelope created 2026-12-04 14:45 UTC. No message bodies or user identifiers were read, and no queued envelope was deleted. Retained delivery on reconnect remains the intended recovery path.
- Prekey inventory: 300 valid EC one-time prekeys and 300 valid KEM one-time prekeys; 2 of 3 active devices have valid EC signed prekeys and 2 of 3 have valid KEM last-resort prekeys. One offline device requires local reconnection before it can rotate its own device-held private key material. Server-side key fabrication or forced revocation is not an acceptable recovery.
- Runtime update in Iteration 238: SDK 14.7 `rotatePreKeys()` runs after startup/device proof and after Relay reconnection; `syncToServer()` runs after reconnect. The SDK's `bindSignalProtocolRelayLifecycle` suspends subscriptions in browser background and resumes them in foreground, allowing retained envelopes to replay. CI passed the reconnect/foreground regression test.
- Historical optional peer-verification diagnostics: 19 events across 3 users and 2 scopes, first seen 2026-11-28 and last seen 2026-12-08. There were no such events after 2026-12-08 in the audited table. These events do not establish message-delivery failure; peer verification is separate from the send path.
- Broad `supabase db push` remains disabled pending full schema/function/RLS/policy equivalence review.

## Historical source

`docs/security/E2E_MULTI_DEVICE_AUDIT_2026-12-07.md` and the earlier pre-deployment status are retained as historical snapshots. They must not be used as descriptions of the current production schema or Edge Function versions.
