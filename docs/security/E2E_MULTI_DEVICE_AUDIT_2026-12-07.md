# RIM E2E multi-device audit — 2026-12-07

## Executive finding

The server-side trusted-device-link foundation exists, but the active browser Signal runtime is still primary-device-only. The relay protocol supports numeric device slots 1–5 and separate mailboxes, while `RimSignalProtocolRuntime.#initialize()` hardcodes device ID 1, looks only for slot 1, and calls `registerDevice(...deviceId: 1)`. Its runtime state is also reset to device ID 1 after initialization.

This is not a cosmetic limitation: a secondary device cannot become an active Signal SDK endpoint through the current runtime. Do not describe RIM E2E as multi-device-ready until the complete trusted-link lifecycle is wired and tested.

## Existing server-side foundation

The already-applied Iteration 167 migration and `rim-e2e-device-link` Edge Function implement a meaningful trust boundary:

- A new device requests a secondary slot in the 2–5 range.
- The server allocates an unused slot while holding a per-account advisory transaction lock.
- Link initiation requires an existing active, enabled, registered device and an account identity.
- The primary device signs an approval challenge bound to the account, new device address, slot, expiry, token, and envelope hash.
- The new device redeems an approved request using the link-token hash.
- Redemption is one-time, expiry-bounded, and cannot overwrite an existing device slot.
- Revoked slots are tombstones; a revoked slot is not silently reactivated.
- The device-link request table has RLS enabled and direct client grants revoked; the RPCs are service-role-only and are reached through the Edge Function.

The relay Edge Function returns only active, registered, enabled devices. Mailbox pull and prekey requests are bound to the selected authenticated device.

## Client integration gaps

1. **Primary slot hardcoded.** The active runtime selects slot 1 regardless of which trusted secondary device is local.
2. **Client link adapter added; cryptographic orchestration still missing.** `SupabaseE2EDeviceLinkClient` now wraps the separate `rim-e2e-device-link` begin/request/status/approve/register actions, validates server responses and public-key sizes, rejects primary-slot registration, and is registered privately in the composition container. It intentionally accepts already-produced public keys, encrypted envelopes, tokens and signatures; it does not generate, export or store private key material. The SDK-backed creation and verification of those cryptographic artifacts is still not wired.
3. **No runtime device selection contract.** Runtime initialization does not accept a validated linked-device identity or resolve a local device slot from the approved link state.
4. **No secondary-device lifecycle tests.** Current runtime tests cover primary registration and primary restore; relay tests exercise selecting slot 2 in isolation, not end-to-end linked-device bootstrap.
5. **Identity-store migration risk.** The repository also contains a legacy UUID-based `rim_e2e_devices` adapter (`E2EDeviceRepository`) using the experimental P-256 identity format. The active Signal SDK relay uses numeric slots and its own identity/prekey RPCs. The two systems must not be conflated or allowed to publish conflicting identities.
6. **Revocation must be end-to-end.** Server tombstones and mailbox/prekey cleanup exist, but a complete client flow must stop the revoked local runtime, reject stale local sessions, refresh peer device lists, and define how remaining devices re-establish sessions.

## SDK compatibility gate

The repository currently pins `@open-e2ee/signal-protocol-sdk` to **14.7.0**. Current OpenE2EE documentation marks the complete device-lifecycle pages as applying to 15.0.0, while the upgrade notes state that managed device-link APIs were introduced in earlier 13.x/14.x releases and that current API names were added in 14.2.0. Before wiring `joinHostedSignalProtocolRelayAccount` / `approveHostedSignalProtocolRelayDeviceLink`, verify their exact exports and callback contracts against the installed 14.7.0 package artifacts. Do not upgrade the SDK as part of this PR: 15.0.0 is a major version change and requires a separate persisted-store, relay-protocol and migration compatibility audit.

## Required implementation sequence

1. Add a dedicated typed client adapter for `rim-e2e-device-link`; validate action inputs/outputs and never expose link tokens or private material in logs.
2. Implement the new-device request flow and primary-device approval UI. Bind approval to the exact challenge returned by the server; do not weaken the server signature verification.
3. Complete redemption on the new device, then provision/import its Signal SDK identity through the SDK's supported device-link mechanism. Do not copy raw private keys through ordinary application storage or logs.
4. Resolve the local registered device ID from the completed trusted-link result; validate it against the authenticated account's active-device list before SDK initialization.
5. Namespace local Signal storage by both account and device slot (or a stable, non-secret local device identifier) and prove account/device isolation. Preserve the current database; do not silently reset it.
6. Subscribe to exactly that device mailbox and bind prekey fetch, upload, ACK, and removal operations to the same slot.
7. Implement revocation handling and peer device-list refresh.
8. Add multi-device integration tests: primary + secondary online, secondary offline then reconnects, simultaneous devices, cross-account isolation, revoked slot, expired/duplicate link redemption, stale local DB, and one-time prekey concurrency.

## Safety / deployment

This audit is read-only. No production data, schema, Edge Function, migration ledger, or deployed runtime was changed. Iteration 167 is already applied; do not reapply its recovered SQL file. Any future server change must be a new forward migration and pass PostgreSQL integration tests before deployment.

## Current status

- Server-side trusted-link foundation: present.
- Authenticated client adapter: implemented and covered by unit tests; available only through the internal composition container.
- SDK-backed cryptographic envelope creation, primary-device signature generation, secondary-device key import, and runtime slot selection: not implemented.
- Active browser runtime still initializes device ID 1.
- Complete end-to-end multi-device lifecycle: not verified; treat as unsupported.
