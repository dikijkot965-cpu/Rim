# RIM E2E multi-device runtime and production status — 2026-12-08

## Executive finding

The 2026-12-07 multi-device audit is a pre-PR #73 snapshot. Its claims that the active browser runtime is primary-device-only and that the cryptographic transfer coordinator/runtime slot-selection path is missing are no longer accurate for the current `main` source.

The current client source contains a RIM-native trusted-device transfer flow and a secondary-device Signal runtime for server-assigned slots 2–5. This is **implemented in source but not enabled in production**. The production Edge Functions and schema still expose the older V1 account-level approval path, so the feature flag must remain disabled.

## Implemented client path

### Local approval identity

`src/security/e2e/device-link-approval-vault.js` stores a device-local, non-exportable Ed25519 `CryptoKey` in IndexedDB. The public key is bound once to a server slot and cannot be moved to another slot. The primary device enrolls its approval public key using a Signal identity signature; secondary devices prove possession of their own local approval key during redemption.

### Encrypted identity transfer

`device-link-transfer-vault.js` creates receiver-side X25519 and ML-KEM-768 key material. The private receiver material is wrapped under a non-exportable AES-GCM key in IndexedDB and scoped to the account and one-time request address.

`device-link-transfer-crypto.js` combines X25519 and ML-KEM-768 shared secrets, derives an AES-256-GCM key with HKDF-SHA-256, and binds the envelope to the account, server-assigned device slot, request address, expiry and new-device approval public key. The relay receives public receiver keys and an opaque ciphertext envelope, not plaintext Signal identity keys or group master keys.

### Coordinator and runtime

`RimE2EDeviceLinkTransferCoordinator` implements `begin`, primary-device `approve`, and secondary-device `redeem`. Redemption validates the server request state and envelope context, checks the transferred Signal identity key pairs, uses an account/device/request-bound import marker for retry safety, imports ACI/optional PNI identity and available group master keys, and registers the server-assigned slot.

`RimSignalProtocolRuntime` resolves the requested slot from the locally bound approval key or a pre-opened transfer store. For slots 2–5 it requires:
- a local approval key bound to that exact slot;
- an active server-directory record for the same slot;
- an exact match between the local and server approval public keys;
- an already-imported ACI Signal identity in that slot's local store.

The runtime does not silently create a new identity in an occupied secondary slot. It uses a separate account-hash-and-device-slot OPFS database (with IndexedDB fallback only when OPFS is unavailable), selects the same device slot in the relay, and creates the Signal SDK client for that slot.

### User interface

`src/composition/settings-surface.js` wires the E2E-device settings panel with create-request, copy-code, primary approval and secondary redemption actions. The panel and each begin/approve/redeem action are deliberately gated by `__RIM_CONFIG__.e2eDeviceLinkPrimaryProofEnabled`; with the flag off, even direct invocation of the window handlers fails closed before backend or local-vault side effects.

## Tests and verification boundary

Relevant regression suites include:
- `tests/e2e-secondary-device-runtime.test.js`
- `tests/e2e-device-link-transfer-coordinator.test.js`
- `tests/e2e-device-link-transfer-crypto.test.js`
- `tests/e2e-device-link-approval-vault.test.js`
- `tests/e2e-device-link-primary-proof.test.js`
- `tests/supabase-e2e-device-link-client.test.js`
- `tests/e2e-device-link-settings-gate.test.js` — verifies the disabled feature flag blocks direct begin/approve/redeem calls before any server request, runtime initialization or local-store access.

These tests exercise local runtime selection, slot/store isolation, approval-key binding, hybrid-envelope cryptography, transfer-vault account binding, and the coordinator's simulated transfer path. They do **not** substitute for a real two-browser/Android account-to-account acceptance test against the deployed Edge Functions.

Main build and verification run [48144112915](https://github.com/dikijkot965-cpu/Rim/actions/runs/48144112915) passed on source commit `c0eaf321d4535bfdb40f0a585df9ea4ab1cfa577`: 1,272/1,272 unit/regression tests, 2/2 Signal Relay integration tests, 3/3 Chromium smoke tests, architecture/syntax checks, dependency and Signal SDK verification, browser and Cloudflare builds, source packaging and release-input staging. Security SQL integration run [48143983769](https://github.com/dikijkot965-cpu/Rim/actions/runs/48143983769) passed all checks, including the exact music-track guard candidate and the strengthened primary-device-proof migration preflight/fixture. Financial ledger integration run [48143983677](https://github.com/dikijkot965-cpu/Rim/actions/runs/48143983677) passed. GitHub Pages deployment run [48144111956](https://github.com/dikijkot965-cpu/Rim/actions/runs/48144111956) succeeded. Generated browser assets were published in commit `71c1ccebbbd0f1c1bc1e68d900277cc5ce1a1574` and refreshed release archive `v4.1.8-iteration.232`. No production migration or Edge Function was changed by those CI runs.

## Production revalidation — read-only

The connected production project is healthy on PostgreSQL 17.11. The current live snapshot confirms:

- 158 applied migrations; latest version `20261208230000` (the separate RIN trigger-runtime migration; E2E approval-key schema is still absent).
- `rim-e2e-device-link`: deployed Edge Function version **1**.
- `rim-e2e-relay`: deployed Edge Function version **2**.
- Neither `public.rim_e2e_relay_devices` nor `public.rim_e2e_device_link_requests` has the device-bound approval-public-key columns required by the V2 primary-device proof contract.
- 3 active, enabled, registered device rows across 3 accounts; all 3 occupy primary slot 1.
- 0 active secondary slots and 0 device-link request rows.

The production `rim-e2e-device-link` Edge Function is V1 and still verifies the account-level Signal identity signature for approvals. The production `rim-e2e-relay` Edge Function is V2 and does not implement the `get_device_directory` action required by the current mainline runtime. The updated mainline functions use the per-device primary approval key and V2 proof contract, but neither has been deployed. Do not deploy either function until the matching schema migration is applied; do not enable the client feature flag until both functions are upgraded and end-to-end acceptance passes. The matching SQL remains staged under `supabase/archive/unapplied/`, outside the executable migration directory.

This E2E audit did not apply or modify any E2E migration, E2E Edge Function, Storage configuration or user data. The current CI runs validate disposable PostgreSQL 17 fixtures only. During the same session, the separate RIN trigger-runtime migration `20261208230000` was applied by the concurrent RIN rollout; it did not add the missing E2E approval-key columns or change the E2E Edge Functions.

## Remaining production gates

1. Review the timestamped primary-device-proof candidate under `supabase/archive/unapplied/`. Its fail-closed preflight now checks the live table/column and legacy RPC/ACL contract; the exact candidate replays successfully in PostgreSQL 17 CI. The live catalog confirms the legacy RPC signatures are still present and the new approval-key columns are absent. Production application remains a separate gated operation.
2. Deploy the reviewed V2 `rim-e2e-device-link` and `rim-e2e-relay` functions and the matching SQL change as one gated rollout. Keep the feature flag off until the complete server contract is present.
3. Exercise controlled single-device enrollment, primary approval, secondary redemption, duplicate/expired requests, crash/retry, account mismatch, occupied/revoked slots and recovery from a missing primary.
4. Perform real two-device acceptance across browser/Android, simultaneous online use, offline/reconnect, restart, prekey replenishment, incoming/outgoing messages and cross-account isolation.
5. Complete revocation handling: stop the revoked local runtime, reject stale local sessions, refresh peer device lists and define the session/key lifecycle on remaining devices. The current settings panel does not yet expose a complete device inventory/revocation workflow.
6. Verify media ciphertext access after membership changes before enabling the separate encrypted-media feature flag.

Message history is not copied by the identity-transfer envelope. The transfer includes Signal identity material and supported group master-key state; local message history remains device-local and must not be described as synchronized. Group delivery remains pairwise Signal fan-out, not native Sender Key group messaging. Unsupported document, poll and channel-media paths remain fail-closed.

## Source of truth

This report supersedes the client-runtime and transport-gap sections of `docs/security/E2E_MULTI_DEVICE_AUDIT_2026-12-07.md`. That file is retained as a historical snapshot of the state before PR #73.
