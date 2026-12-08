> Historical implementation snapshot from 2026-12-07. The current client runtime and transfer implementation are documented in [E2E multi-device runtime status](E2E_MULTI_DEVICE_RUNTIME_STATUS_2026-12-08.md); this document's claims about missing transfer/runtime work are superseded.

# RIM E2E primary-device approval proof — 2026-12-07

## Security finding

The Iteration 167 link endpoint allocated a secondary slot under an account lock and used one-time link tokens, but its approval proof was account-bound rather than device-bound. The Edge Function verified the signature against `rim_e2e_relay_identities.identity.ed25519PublicKey`. That key represents the account identity and may be shared with linked devices. The SQL begin RPC also required any active registered device, not specifically device 1.

This did not establish the promised invariant that only the primary device can authorize a new device.

## Implementation merged to main (PR #58)

- Add `device_link_approval_public_key` to the relay device directory and pending link requests.
- Add an explicit primary-key enrollment RPC. Enrollment requires active registered device 1 and exactly one active registered device for the account. The first enrollment is signed by the existing Signal account identity, which is still local to the sole primary device before linking.
- Store the approval private key as a non-exportable Ed25519 CryptoKey in IndexedDB, scoped to the account and local browser. The private key is never serialized into application data; the relay receives only the Ed25519 public key. The non-exportable key still depends on same-origin script integrity: XSS could invoke signing operations even though it cannot export the private key. This does not claim that browser IndexedDB is encrypted at rest.
- Include the new device's own approval public key in its link request. On redemption, the server copies that key to the new device row but leaves `registered=false` until Signal identity/prekey provisioning completes.
- Change approval to verify a signature against device 1's per-device approval public key, not the shared account identity key.
- Bind the approval challenge to the account, request address, target slot, expiry, one-time token, ciphertext hash, and new device approval public key.
- Version the SQL approval RPC signature and drop the legacy account-identity approval signature. Old Edge Function code therefore cannot continue approving through the old RPC after this migration.
- Make local key creation and slot binding atomic across tabs so concurrent starts converge on one key rather than overwriting or moving it.
- Reserve pending/approved unexpired device slots so parallel begin requests cannot allocate the same slot; reject reuse of a primary, registered, or active pending device approval key.
- Return integer Unix-millisecond expiry values and reject seconds-based, expired, or unreasonable deadlines before signing or redeeming.
- Add a feature-gated runtime enrollment/check. The feature is off by default and must only be enabled after the Edge Function and SQL migration are deployed.
- Add unit, static security, runtime enrollment, and PostgreSQL integration tests.

## Existing-account behavior

- An account with exactly one device row (active, registered device 1) can enroll its per-device approval key using the existing Signal account identity proof.
- If any secondary device row exists but no primary device approval key is stored, enrollment is rejected, even if that row is disabled, revoked, or not yet registered. The system must use an explicit recovery process; it must not let an arbitrary linked device claim device 1.
- If the local key is missing or does not match the server's device-1 key, the runtime fails closed instead of silently creating a replacement.

## Deployment sequence

1. Review and deploy the updated `rim-e2e-device-link` Edge Function. Until the SQL migration is applied, the new RPC calls fail closed.
2. Apply `supabase/archive/unapplied/20261207030000_rim_e2e_primary_device_link_proof.sql`.
3. Verify primary-key enrollment and device-link approval in a controlled test account.
4. Only then set `__RIM_CONFIG__.e2eDeviceLinkPrimaryProofEnabled = true` for the intended release.
5. Keep the feature disabled for accounts that require explicit recovery.

The old begin and approval RPC signatures are removed by the migration. Applying the migration before deploying the new Edge Function causes old Edge Function calls to fail closed; it does not preserve the old link flow.

## Explicitly not complete

This closes the primary-approval authorization gap. It does **not** complete the entire multi-device product:
- the encrypted Signal identity-transfer envelope still needs SDK-compatible end-to-end implementation;
- secondary-device runtime initialization and per-device local Signal storage selection are still pending;
- revocation/session re-establishment and full two-device offline/online integration remain future work.

PR #58 merged this implementation into `main`. The generated browser bundle was published with the feature flag disabled. No production database data/schema or Supabase Edge Function was changed. The SQL migration remains a timestamped candidate under `supabase/archive/unapplied/`, outside the executable migration directory. It has not been applied to production. Its fail-closed schema/RPC preflight and PostgreSQL 17 fixture are now verified by security SQL run [48143359275](https://github.com/dikijkot965-cpu/Rim/actions/runs/48143359275).

## Signal SDK 14.7.0 compatibility assessment

The SDK contains managed-Relay APIs for `joinHostedSignalProtocolRelayAccount` and `linkHostedSignalProtocolRelayDevice`, including its own device-authentication proofs and envelope protocol. They are not a drop-in transport for RIM's Supabase Edge Function: the hosted connection resolver accepts only the SDK's compiled managed Relay profiles and their `/signal/v1/connection/<locator>` discovery documents. The optional managed-device-link adapter replaces only the active-side link transport; the new-device join still uses the managed Relay provisioning and redeem endpoints. Pointing these APIs at an arbitrary Supabase Function URL would fail the managed-origin trust check and would not provide the join transport.

RIM therefore keeps its custom Supabase relay boundary and implements the per-device authorization invariant there. The managed SDK flow remains a possible future option only if RIM adopts the complete hosted Relay wire contract or the SDK exposes a supported custom join adapter.
