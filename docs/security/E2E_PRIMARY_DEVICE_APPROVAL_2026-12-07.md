# RIM E2E primary-device approval proof — 7 December 2026

## Scope

This change hardens the authorization boundary for the existing trusted-device-link server flow. It does **not** complete Signal identity transfer or make browser multi-device support production-ready.

## Trust model

- Device slot **1** is the only authority allowed to approve a new linked device.
- The primary browser creates a dedicated Ed25519 approval key. Its private key is a non-exportable WebCrypto `CryptoKey` stored in account-scoped IndexedDB. The server receives only the 32-byte public key.
- A first-time enrollment is signed by the account's existing Signal Ed25519 identity key. The server permits that enrollment only when exactly one active, enabled, registered device exists and that row is slot 1. The key is one-time bound and cannot be silently replaced.
- Each new device creates its own device-local approval key before beginning a link. Its public key is bound to the pending request and copied to the allocated device slot only during one-time redemption.
- The primary signs a domain-separated V2 challenge containing the account ID, request address, allocated slot, expiry, one-time token, ciphertext hash, and the new device's approval public key.
- The Edge Function verifies the signature against the public key registered specifically for device 1. The database RPC rechecks the exact public key and primary slot under the account lock before changing the request state.
- The secondary slot's private key is never accepted from the server or serialized by the approval vault. A locally bound secondary key cannot sign primary approvals.

## Concurrency and replay controls

- Account-scoped advisory locks serialize key enrollment, request allocation, approval, and redemption.
- Pending/approved, unexpired requests reserve their allocated device slots. Concurrent begin requests cannot claim the same slot.
- A new device approval key cannot be reused by the primary or another active request.
- Approval and redemption remain one-time state transitions; registration copies the key from the approved request rather than trusting a client-supplied replacement.
- Legacy four-argument begin and five-argument approve RPC overloads are removed by the staged migration. An outdated Edge Function therefore fails closed after migration.

## Rollout constraints

- The migration is staged at `supabase/archive/unapplied/20261207030000_rim_e2e_primary_device_link_proof.sql`. It is **not applied** to production and is not in the applied migration ledger.
- The application feature flag `window.__RIM_FEATURES.e2eDeviceLinkPrimaryProofEnabled` is disabled unless explicitly set to boolean `true`. Do not enable it until the matching migration and Edge Function version are deployed and verified together.
- Existing accounts with multiple active registered devices but no primary approval key cannot self-enroll through this flow. They require a separate recovery ceremony. Do not weaken the single-device enrollment check to make those accounts pass.
- If the local non-exportable key is lost or differs from the server key, runtime initialization fails closed. No automatic key replacement is attempted.
- The approval vault supports device slots 1–5, but only slot 1 can sign link approvals. Full SDK-backed secondary-device join, identity/key transfer, per-device runtime initialization, and revocation recovery remain separate work.

## Validation

The PR adds:
- Ed25519 vault tests for non-exportable keys, IndexedDB persistence, concurrent creation, immutable slot binding, primary-only signing, and Signal SDK 14.7 identity-key signing.
- Runtime tests for one-time enrollment and fail-closed key mismatch.
- Client adapter tests for key enrollment and response validation.
- PostgreSQL integration coverage for one-time enrollment, primary-only approval, key mismatch, slot reservation, key copying on redemption, replay rejection, multi-device enrollment denial, null guards, and RPC ACLs.

No production schema, data, or deployed Edge Function is changed by this PR.
