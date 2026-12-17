# RIM E2E protocol-provider boundary

## Purpose

The RIM application runtime must not depend on a specific cryptographic vendor's package layout, storage constructors, or client initialization flags. The runtime depends on the RIM-owned provider contract in `src/security/e2e/protocol-provider.js`.

## Contract v1

A provider exposes:

- `load()`: load provider-owned implementation modules and resources.
- `openPrimaryStorage(modules, options)`: open the durable encrypted local store.
- `openFallbackStorage(modules, { name })`: open the approved encrypted fallback store.
- `createClient(modules, config)`: return a protocol client implementing the RIM runtime client surface.
- `createGroupStateStore(modules, { storage })`: create the provider-specific group/session state adapter for the supplied encrypted local store.
- `inspectRelayAdapter(relay)`: validate the provider's normalized relay-adapter surface.
- `bindLifecycle(modules, client, appState)`: bind foreground/background lifecycle behavior and return an unsubscribe function, or `null` when unsupported.
- `contractVersion: 1`: explicit compatibility boundary.

The RIM profile identifier is `rim-pq-v1`. The provider maps this stable RIM policy into implementation-specific configuration. The default OpenE2EE adapter currently maps it to mandatory post-quantum and Braid modes.

## Ownership boundaries

- RIM owns conversation authorization, membership, scope epochs, relay authorization, local message timeline, delivery semantics, diagnostics, and user experience.
- The provider owns cryptographic protocol initialization, vendor module imports, protocol-client adaptation, provider-specific durable-store construction, and provider-specific group-state encoding.
- The Supabase relay remains a RIM-owned transport adapter. It stores opaque envelopes and public device/prekey material, never private identity keys or plaintext.
- Device-local identity and ratchet state must remain inside the provider's secure local storage boundary.

## Replacement requirements

A future provider must preserve the RIM protocol-client surface used by the runtime (encrypted send, incoming subscription lifecycle, synchronization, prekey maintenance, stop/close), the encrypted storage contract, and the same fail-closed semantics. It must not silently downgrade the protocol profile or write plaintext into a protected scope.

A provider replacement is a reviewed migration, not a package swap: existing device identities and ratchet databases are provider-format-specific. The migration must either implement a verified import/export path or require a new device enrollment with explicit user-facing recovery guidance. Do not delete the old provider store automatically.

## Current limitations

This boundary removes vendor package imports and vendor-specific initialization/storage flags from `RimE2EProtocolRuntime`. The current default adapter still uses `@open-e2ee/signal-protocol-sdk@14.7.0`; no alternative provider has yet been implemented or independently audited. The SDK's client surface is adapted at the provider boundary, and production compatibility tests remain required before any replacement is selected.
