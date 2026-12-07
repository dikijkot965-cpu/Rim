# RIM E2E multi-device audit — 2026-12-07

## Executive finding

The server-side trusted-device-link foundation exists, but the active browser Signal runtime is still primary-device-only. The relay protocol supports numeric device slots 1–5 and separate mailboxes, while `RimSignalProtocolRuntime.#initialize()` hardcodes device ID 1, looks only for slot 1, and calls `registerDevice(...deviceId: 1)`. Its runtime state is also reset to device ID 1 after initialization.

This is not a cosmetic limitation: a secondary device cannot become an active Signal SDK endpoint through the current runtime. Do not describe RIM E2E as multi-device-ready until the complete trusted-link lifecycle is wired and tested.

## Existing server-side foundation

The already-applied Iteration 167 migration and `rim-e2e-device-link` Edge Function implement useful allocation and one-time redemption controls, but the primary-device authorization guarantee is incomplete:

- A new device requests a secondary slot in the 2–5 range.
- The server allocates an unused slot while holding a per-account advisory transaction lock.
- The already-applied Iteration 167 implementation required any active registered device and verified approval using the account-level `identity.ed25519PublicKey`; it did not prove that device 1 approved the request.
- PR #58 merged the primary-device proof implementation into `main`: it adds a staged forward migration and updated Edge Functions that require an active registered device 1 with a distinct per-device approval key, verify the V2 approval challenge against that key, and re-check the exact key in the SQL approval RPC.
- The browser bundle is deployed from `main`, but the updated `rim-e2e-device-link` / `rim-e2e-relay` Edge Functions and SQL migration have **not** been deployed to Supabase. Production therefore retains the Iteration 167 account-level behavior. The primary-proof feature flag remains off by default.
- The new device redeems an approved request using the link-token hash.
- Redemption is one-time, expiry-bounded, and cannot overwrite an existing device slot.
- Revoked slots are tombstones; a revoked slot is not silently reactivated.
- The device-link request table has RLS enabled and direct client grants revoked; the RPCs are service-role-only and are reached through the Edge Function.

The relay Edge Function returns only active, registered, enabled devices. Mailbox pull and prekey requests are bound to the selected authenticated device.

## Client integration gaps

1. **Primary slot hardcoded, now fail-closed around missing primary.** The active runtime still selects slot 1. It now refuses to implicitly recreate device 1 when the server reports active secondary devices but no primary; account recovery must be an explicit flow.
2. **Client link adapter added; cryptographic orchestration still missing.** `SupabaseE2EDeviceLinkClient` now wraps the separate `rim-e2e-device-link` begin/request/status/approve/register actions, validates server responses and public-key sizes, rejects primary-slot registration, and is registered privately in the composition container. It intentionally accepts already-produced public keys, encrypted envelopes, tokens and signatures; it does not generate, export or store private key material. The SDK-backed creation and verification of those cryptographic artifacts is still not wired.
3. **No runtime device selection contract.** Runtime initialization does not accept a validated linked-device identity or resolve a local device slot from the approved link state.
4. **No end-to-end secondary-device lifecycle tests.** A new regression test now proves that the current runtime does not silently select server slot 2 as a local identity. Relay tests exercise selecting slot 2 in isolation, not a completed trusted-link bootstrap.
5. **Identity-store migration risk.** The repository also contains a legacy UUID-based `rim_e2e_devices` adapter (`E2EDeviceRepository`) using the experimental P-256 identity format. The active Signal SDK relay uses numeric slots and its own identity/prekey RPCs. The two systems must not be conflated or allowed to publish conflicting identities.
6. **Primary approval implementation is merged but not deployed server-side.** PR #58 adds a non-exportable per-device approval key, primary-only enrollment, V2 approval proofs, new-device proof on redemption, and SQL rechecks. The migration is staged and not applied, and the Edge Functions remain at their production versions. Existing accounts with any secondary row and no device-bound primary key must use an explicit recovery path; do not silently let any device claim device 1.
7. **Revocation must be end-to-end.** Server tombstones and mailbox/prekey cleanup exist, but a complete client flow must stop the revoked local runtime, reject stale local sessions, refresh peer device lists, and define how remaining devices re-establish sessions.

## SDK compatibility gate and transport mismatch

The repository pins `@open-e2ee/signal-protocol-sdk` to **14.7.0**. A new CI compatibility check imports the actual locked package and verifies that it exports `createHostedSignalProtocolClient`, `joinHostedSignalProtocolRelayAccount`, `approveHostedSignalProtocolRelayDeviceLink`, `linkHostedSignalProtocolRelayDevice`, `listHostedSignalProtocolRelayDevices`, and `removeHostedSignalProtocolRelayDevice`. That check passed in CI.

The APIs are not interchangeable:

- `joinHostedSignalProtocolRelayAccount` is the SDK's two-device join flow. It requires an empty local store, opens the SDK provisioning channel, and calls `hosted.onLinkCode`; the join options do not expose the same custom `hosted.adapter` hook as the one-process link API.
- `approveHostedSignalProtocolRelayDeviceLink` runs on the primary SDK client and waits for the new device to redeem the link.
- `linkHostedSignalProtocolRelayDevice` is a one-process link. Its target store must already contain the same account ACI identity as the primary store. Its `hosted.adapter.linkDevice()` receives public identity, registration/prekey material, and two SDK-owned challenge signers; it receives no private keys.
- The existing RIM Edge Function's `begin/request/status/approve/register` contract is a separate protocol. The new `SupabaseE2EDeviceLinkClient` is a validated wrapper for those actions, not an implementation of the SDK's `HostedSignalProtocolRelayManagedDeviceLinkAdapter` and not a complete two-device SDK join transport.

Therefore the client adapter is useful groundwork but must not be presented as a working link flow. A safe completion requires choosing one of two designs: implement the full versioned SDK provisioning transport (including its provisioning channel) on RIM infrastructure, or implement a separately reviewed secure identity-transfer path and a custom one-process `linkDevice` adapter. Simply passing the current Edge Function into the SDK link API would be protocol-incompatible.

The SDK 14 custom adapter signs device challenges with a protocol-version argument; SDK 15 removes that argument and changes the proof label. Do not upgrade the SDK as part of this PR. A 15.0.0 upgrade requires a separate persisted-store, relay-protocol, proof-verification, and migration compatibility audit.

## Required implementation sequence

1. Deploy the already-merged primary-device authorization implementation in the safe order: deploy both updated Edge Functions, apply the staged migration, verify a controlled single-device account and a multi-device recovery case, then enable the feature flag only for the intended release.
2. Select the transport design above and write an explicit wire-contract mapping between SDK 14.7.0 and RIM's Edge Function/SQL. Do not mix the two protocols.
3. Implement and test the cryptographic provisioning/identity-transfer mechanism. Private identity keys must remain inside device-local SDK stores; the relay may receive only the SDK-authorized public material, proofs, and ciphertext envelope.
4. Implement the primary-device confirmation flow and new-device account confirmation. Reject mismatched accounts before registration.
5. Persist a durable, resumable link state and one-time operation identifiers; prove crash/retry behavior and ensure a partially completed link cannot claim another device's slot.
6. Resolve the device ID only from the completed server-authorized link result; validate it against the authenticated account's active-device list before constructing the Signal SDK client.
7. Namespace local Signal storage by account and device slot (or a stable, non-secret local device identifier), and prove account/device isolation. Preserve existing databases; do not silently reset them.
8. Subscribe to exactly that device mailbox and bind prekey fetch, upload, ACK, removal, and device-list refresh to the same slot.
9. Implement revocation handling, peer device-list refresh, and session/key lifecycle behavior.
10. Add integration tests: primary + secondary online, secondary offline/reconnect, simultaneous devices, cross-account isolation, revoked slot, expired/duplicate link redemption, stale local DB, and one-time prekey concurrency.

## Safety / deployment

PR #58's implementation is merged into `main`; the generated browser bundle has been published. The updated Supabase Edge Functions and the new primary-proof SQL migration have not been deployed. No production database rows, schema, Edge Function, or migration ledger were changed by this work. Iteration 167 is already applied; do not reapply its recovered SQL file. The new primary-proof migration remains staged under `supabase/archive/unapplied/`.

## Current status

- Server-side slot allocation and one-time redemption: present.
- Server-side primary-only approval proof: implemented in `main`, but not yet deployed to production; production still uses the older account-level signature until the staged migration and both Edge Functions are deployed.
- Authenticated RIM Edge Function client adapter: implemented, unit-tested, and available lazily through the internal composition container; it is not yet connected to an SDK-compatible link coordinator.
- Locked SDK 14.7.0 managed multi-device exports: verified in CI.
- SDK-compatible provisioning transport or secure identity-transfer path: not implemented.
- SDK-backed cryptographic envelope creation, primary-device signature generation, secondary-device identity import, and runtime slot selection: not implemented.
- Active browser runtime still initializes device ID 1 and refuses implicit primary recreation when only secondary devices remain.
- Mainline verification after PR #58 and PR #59: 1,144/1,144 unit/regression tests, 2/2 Signal relay tests, browser smoke, architecture/syntax checks, build and packaging passed; PostgreSQL 17 primary-device and direct-invitation integration suites passed. The browser bundle was published. Complete end-to-end multi-device lifecycle: not verified; treat as unsupported.
