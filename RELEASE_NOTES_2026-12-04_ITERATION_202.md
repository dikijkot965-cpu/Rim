# RIM Iteration 202 — E2E identity and prekey concurrency (2026-12-04)

## Changes

- `RimE2EIdentityVault.getOrCreate` now uses IndexedDB's unique `userId` key with `add()` as a cross-tab first-writer-wins guard. If two tabs initialize the same account concurrently, the loser reads and returns the persisted identity instead of overwriting it.
- `consumeOneTimePrekey` now performs lookup, removal and persistence in one `readwrite` transaction. IndexedDB serializes overlapping write transactions, preventing two tabs from consuming the same one-time private prekey.
- Failed or blocked IndexedDB opens no longer leave a rejected promise cached. A connection that opens late after `onblocked` is closed.
- Added regression tests for concurrent identity initialization and single-consumer prekey claims.

## Runtime integration boundary

The active `src/app.js` composition uses `RimSignalProtocolRuntime` and the Signal SDK's OPFS/SQLite store with an IndexedDB fallback. It does not import this separate `RimE2EIdentityVault` / `E2EDeviceRepository` path. These fixes harden that standalone device-vault module; they do not prove the Signal SDK's own protocol store is race-free. That path remains a separate audit item.

## Active Signal storage boundary\n\nThe active runtime enables at-rest encryption for its OPFS SQLite store and uses the SDK's record-cipher IndexedDB fallback. Default browser key custody is same-origin/co-located in IndexedDB; encryption at rest is not an XSS defense or protection against a copy of the complete browser profile. External/device-bound key custody is not implemented.\n\n## Security and compatibility boundaries

- No SQL migration or production Supabase mutation.
- No Signal SDK version, message wire format, ciphertext envelope, relay API or public-key schema change.
- No claim of production two-account acceptance, Android acceptance or complete E2E encryption-at-rest.
- The changes harden local identity persistence; they do not by themselves establish that every runtime path uses this vault or that all E2E protocol states are correctly integrated. Those paths remain in the next audit scope.
