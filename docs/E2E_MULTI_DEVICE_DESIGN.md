# RIM E2E multi-device design and implementation boundary

## Current production verification — 2026-12-18

- `rim-e2e-device-link` is ACTIVE v3 with `verify_jwt=true`; the deployed `index.ts` is byte-for-byte identical to `supabase/functions/rim-e2e-device-link/index.ts` on main.
- `rim-e2e-relay` is ACTIVE v4 with `verify_jwt=true`; the deployed `index.ts` is byte-for-byte identical to `supabase/functions/rim-e2e-relay/index.ts` on main and includes `get_device_directory`.
- Production migrations include `20261122124324` (device-link foundation), `20261122124707` (device-link telemetry) and `20261209101443` (primary-device link proof). `device_link_approval_public_key` exists on both `rim_e2e_relay_devices` and `rim_e2e_device_link_requests`.
- `MessageCommandService.sendText` routes E2E-required scopes through `sendDirect`/`sendGroup`; missing transport/device readiness fails closed and never falls back to plaintext. The first encrypted prekey message no longer requires a live challenge/ACK; peer identity verification remains a separate explicit action.
- `protocolReady` still represents verified peer challenge/ACK, not transport readiness. A registered compatible device with published prekeys can receive an encrypted first message while offline; this does not prove real-world identity.
- The implementation is not yet release-accepted: no two independent real accounts/devices have completed link, send/receive, restart, offline/reconnect and revocation acceptance. Secondary-device history/session-state transfer is not provided; group delivery remains pairwise fan-out; shared Sender Key group sessions and full offline mailbox recovery remain unfinished.

**Status:** server-side deployment and source/schema parity verified; real-device acceptance remains a release gate.

---

**Status: client implementation present; production rollout disabled.**  
**Last reviewed:** 2026-12-09  
**Authoritative production evidence:** [E2E multi-device runtime status](security/E2E_MULTI_DEVICE_RUNTIME_STATUS_2026-12-08.md)

This document supersedes the older primary-device-only implementation description. The client now contains a RIM-native secondary-device transfer coordinator and a slot-aware Signal runtime. That source implementation must not be confused with production availability.

## Implemented in main

- Server-assigned device slots 1–5, with secondary slots restricted to 2–5.
- Per-device, per-account Signal storage namespaces. Device 1 retains its historical database name; secondary devices use distinct local stores.
- A non-exportable, device-local Ed25519 approval key stored in IndexedDB and bound once to a server slot.
- A RIM-native identity-transfer envelope using X25519 + ML-KEM-768, HKDF-SHA-256 and AES-256-GCM. Authenticated context binds the account, slot, request address, expiry and new-device approval public key.
- Receiver private material is wrapped under a non-exportable AES-GCM key before local persistence. The relay receives public receiver keys and opaque ciphertext, not plaintext identity keys or group master keys.
- The transfer coordinator implements request allocation, primary-device approval and secondary-device redemption. It validates transferred identity key pairs and uses an account/device/request-bound import marker.
- Secondary runtime startup refuses a missing or mismatched imported identity, checks the server-bound approval key and waits for device registration/prekey synchronization before incoming delivery.
- Device-local decrypted E2E history search is separate from server-side plaintext search. The current local timeline search uses bounded windows; it is not an unlimited archive search.

## Explicit implementation boundaries

- The transfer does not copy the primary device's historical message database or pairwise session state. A linked device starts its own local history and establishes its own sessions.
- Group delivery remains pairwise Signal fan-out. The transferred group master-key state is preserved locally, but the SDK's shared Sender Key group-session manager is not enabled.
- `protocolReady` remains false until a real peer challenge/ack exchange has been verified. Initialization or a connected relay alone is not proof of E2E readiness.
- Full device inventory, revocation propagation, offline mailbox recovery and real browser/Android two-device acceptance remain release gates.

## Historical production rollout snapshot — superseded 2026-12-18

The connected production project does not yet satisfy the current mainline contract:

- `rim-e2e-device-link` is deployed at version 1; it still implements the older account-identity approval path.
- `rim-e2e-relay` is deployed at version 2 and does not expose the `get_device_directory` action required by current mainline.
- The approval-key columns are absent from `rim_e2e_relay_devices` and `rim_e2e_device_link_requests`.
- The primary approval-key enrollment RPC and the current device-directory contract are absent.
- Production has three active, enabled, registered primary-device rows, zero secondary-device rows and zero pending link requests.
- `e2eDeviceLinkPrimaryProofEnabled` remains false by default.

**Do not enable the client flag or describe multi-device E2E as production-ready.** The matching SQL candidate remains under `supabase/archive/unapplied/20261207030000_rim_e2e_primary_device_link_proof.sql`; it is not an executable production migration. The existing PostgreSQL 17 fixture validates the candidate in isolation, but that is not permission to apply it to production.

## Required release gates

1. Reconcile the archived SQL candidate with the current live schema, migration ledger, RPC signatures, ACLs and existing device rows. Preserve the current primary identity.
2. Review and promote a versioned migration only after the preflight and rollback strategy are accepted. Do not run broad `supabase db push`.
3. Deploy the matching `rim-e2e-device-link` and `rim-e2e-relay` Edge Functions as one coordinated rollout after the schema is ready.
4. Verify primary-key enrollment and a secondary-device request/approval/redemption with a controlled test account.
5. Test two independent browser profiles in both directions: identity import, first SDK sync, prekey publication, encrypted send/receive, restart persistence, duplicate/expired request, account mismatch, interrupted retry and account switching.
6. Test Android Chrome/WebView and browser storage fallback. Confirm the local database and approval key remain isolated by account and device slot.
7. Complete revocation: reject sends, pulls, acknowledgements and prekey claims from the revoked device; refresh peer device sets; close local runtime; document what cannot be remotely wiped while a device is offline.
8. Only after all acceptance tests pass, enable the feature flag for a controlled rollout.

## Search and history invariants

- Server-side search must reject secret/E2E/pending/unknown scopes and must never query plaintext E2E message bodies.
- Secret-chat search runs against decrypted messages already stored on the current device. It must state its bounded local-history coverage honestly.
- History transfer is a separate, opt-in encrypted protocol. It must not be inferred from identity linking and must never send plaintext history or reusable archive keys to Supabase.
