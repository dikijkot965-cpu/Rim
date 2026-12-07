# E2E multi-device integration contract audit

Date: 2026-12-07  
Base: `main` at `4ce4df63408cda48de126ed40f9ecbfa87a0f4de`  
Status: audit evidence; no runtime or production changes  
SDK pin: `@open-e2ee/signal-protocol-sdk@14.7.0`

## Executive result

RIM has a custom, authenticated device-link workflow that allocates secondary slots and records approval/redeem proofs. It does **not yet connect that workflow to a second, independently initialized Signal SDK client**. The browser runtime still creates device 1 only. The current Edge Function's linked-device registration action records device metadata and the RIM approval-key binding; that action does not accept or import the SDK account identity, SDK registration ID, or the linked device's Signal prekey inventory.

Therefore, a successful RIM device-link registration response must not be interpreted as a usable Signal device. The UI must not advertise multi-device E2E readiness until the protocol identity and delivery lifecycle are connected end to end.

## Repository evidence

### 1. Runtime identity is fixed to the primary slot

In `src/security/e2e/signal-protocol-runtime.js`:

- The runtime initializes `this.deviceId = 1`.
- `#initialize()` selects local `deviceId = 1`, registers slot 1 only when no primary exists, calls `relay.setCurrentDevice(userId, 1)`, and constructs the SDK client with that ID.
- The final runtime state is also assigned `this.deviceId = 1`.
- The local protocol database name is derived from the account ID hash only: `rim-signal-<account-hash>.db`. No device-slot component is included in this name.

This is correct for the current primary-only runtime, but it is not a multi-device storage/identity selector. A secondary slot cannot safely be enabled by changing a literal: SDK identity, registration ID, sessions, prekeys, and relay state must all belong to that exact `(userId, deviceId)` pair.

### 2. RIM device-link is a separate protocol

In `src/security/e2e/supabase-e2e-device-link-client.js`, the custom client supports:

- primary approval-key lookup and enrollment;
- secondary slot request creation;
- request/status retrieval;
- primary-device approval signatures;
- new-device redemption signatures and registration.

The browser client validates slot IDs 2–5 and binds the local non-exportable approval key after successful redemption. These operations authenticate the RIM device-link request; they do not, by themselves, create a Signal SDK device.

### 3. The Edge Function does not register a complete Signal device

In `supabase/functions/rim-e2e-device-link/index.ts`, the `register` action validates the approved request and new-device proof, then calls `rim_e2e_relay_register_linked_device` with:

- the authenticated account ID;
- the requested device slot;
- device type;
- optional encrypted device name;
- link-token hash;
- new-device approval public key.

It does not receive a Signal identity import, SDK registration ID, device-authentication key, or signed/one-time prekey set. Those are separate protocol responsibilities and must not be inferred from the RIM approval key.

### 4. Device directory and cryptographic registration are separate

`src/infrastructure/supabase/e2e-device-repository.js` publishes public identity and prekey material for the current identity-vault device. It uses a separate `rim_e2e_devices` / prekey schema from the relay-device-link registry. The integration must explicitly reconcile the two registries and their slot ownership; independent successful writes are not proof that the same device identity was registered in both.

## Compatibility boundary

The project pins SDK 14.7.0. The current OpenE2EE online reference pages retrieved during this audit describe SDK 15.0.x, so their current API names and option shapes are **not** accepted as evidence that those exact APIs exist in the pinned 14.7.0 package.

The official SDK documentation is still useful for the stable architectural boundary:

- the application owns authenticated account policy, local storage, and delivery infrastructure;
- a device is a distinct protocol participant;
- linked devices require account-identity continuity plus device-specific registration/prekeys;
- an empty store must not be treated as an already-linked account identity;
- the SDK's hosted provisioning protocol and a custom self-hosted adapter are distinct integration choices.

Before implementation, inspect the exact 14.7.0 package declarations/source and tests. Do not copy an API signature from 15.0.x into RIM without verifying it against the pinned package.

## Required integration design

A safe RIM-native flow must define and test all of these transitions:

1. **Allocate** — server atomically allocates one unused slot 2–5 to the authenticated account and binds it to a pending link request.
2. **Approve** — primary device authenticates the request, verifies the target slot and expiry, and approves an encrypted identity-transfer envelope. The relay must never receive plaintext identity secrets.
3. **Import** — the joining device verifies the envelope and account identity before constructing a Signal SDK client. The import format must use public SDK storage interfaces or a documented SDK transfer API, not private database tables or guessed serialized formats.
4. **Register** — the joining device publishes its own device-authentication material, registration ID, and required prekeys under the server-allocated slot. The backend verifies ownership and prevents a caller from selecting another account's slot.
5. **Activate** — the runtime opens storage scoped to the exact account and device slot, creates the SDK client with that identity, and verifies relay subscription plus a real encrypted round trip.
6. **Recover/retry** — interrupted import and lost HTTP responses are idempotent. The same request cannot allocate a second slot or publish conflicting identity material.
7. **Revoke** — removing a device blocks future delivery and prekey claims, clears server-side device state, and causes peers to refresh their recipient-device set. Local deletion is separately handled on the device.
8. **Observe** — diagnostics distinguish pending, approved, imported, registered, active, revoked, and failed states without logging secrets or plaintext.

## Non-negotiable invariants

- Never create a fresh SDK identity under an already allocated linked slot before importing the account identity.
- Never reuse a device slot across two local stores.
- Never share one device-local database between primary and secondary device IDs.
- Never publish private keys, plaintext history, or unencrypted group master keys to Supabase.
- Never mark a linked device active merely because the device-link Edge Function returned success.
- Never deploy staged SQL or change production Edge Functions as part of an unreviewed client-only patch.
- Preserve the current primary device and its local identity throughout link, failure, retry, and revoke operations.

## Acceptance tests required before enabling multi-device

- Primary device + fresh secondary browser: approve, import, register, restart, and exchange encrypted messages in both directions.
- Two secondary devices linked concurrently: receive distinct server slots and distinct storage namespaces.
- Link request expires, is cancelled, or is replayed: no orphaned active device and no slot collision.
- Server commits registration but response is lost: retry returns the same device identity/slot.
- Corrupted or wrong-account envelope: import is rejected before SDK client construction.
- Primary device is revoked or unavailable: no silent fallback to a newly generated identity.
- Device removal: removed slot receives no new envelopes and peers stop targeting it.
- Existing single-device account: all current DM/group tests remain green and primary identity/fingerprint remain unchanged.
- Browser storage fallback: OPFS and IndexedDB use the same account+device isolation guarantees.

## Implementation gate

The next code change should be a narrow, separately reviewed implementation of the **pinned 14.7.0 storage/identity transfer contract**, with tests, before any runtime slot selector is introduced. If 14.7.0 does not expose a supported import/transfer surface suitable for RIM's custom relay, the next implementation must instead extend the RIM transport/provisioning protocol; it must not manipulate SDK-private storage records.

No production schema, production data, Edge Function deployment, feature flag, or active device registration was changed during this audit.
