# RIM Engineering Audit — Iteration 202

Date: 2026-12-04  
Target version: `4.1.8-iteration.202`

## Scope

Focused review of `src/security/e2e/identity-vault.js` and its interaction with browser IndexedDB concurrency. This is not a full Signal Protocol or production Supabase security audit.

## Confirmed defects and fixes

1. **Cross-tab identity replacement.** Previously, `getOrCreate` performed a read followed by key generation and an unconditional `put`. Two tabs could both observe an empty vault, generate unrelated identity/private-key sets, and overwrite each other. The tab that returned the losing identity could then publish or use keys that no longer matched the persisted identity. The write now uses the object store's unique `userId` primary key with `add()`. Only one tab can commit; a constraint loser reads and returns the committed winner.
2. **One-time prekey double consumption.** Previously, `consumeOneTimePrekey` read a full identity row in a readonly transaction, mutated a copy, then wrote it in a later readwrite transaction. Two tabs could both read the same key before either write, returning the same private one-time prekey. Lookup, removal and write now happen inside one readwrite transaction. IndexedDB serializes overlapping readwrite transactions for the object store.
3. **Poisoned IndexedDB open promise.** Previously, an `onblocked` event rejected the cached open promise without clearing it; later calls on that vault instance could keep receiving the same rejected promise. The open attempt now clears its cached promise on failure. If a blocked request succeeds later, its late database connection is closed.

## Runtime integration boundary\n\nThe current main application composition in `src/app.js` constructs `RimSignalProtocolRuntime` with the SDK's own OPFS/SQLite store (and its IndexedDB fallback). It does not import `RimE2EIdentityVault` or `E2EDeviceRepository` in that active composition path. The identity-vault changes therefore harden this separately exposed device-vault implementation and its consumers; they must not be interpreted as a fix to the Signal SDK's internal protocol-store concurrency. That active SDK storage path requires its own inspection and browser-level acceptance.\n\n## Regression coverage

- Added `tests/e2e-identity-vault.test.js`.
- Test 1 starts two vault instances against the same IndexedDB origin and checks they converge on one stored device identity.
- Test 2 races two vault instances to consume one one-time prekey and checks exactly one receives it.

## Explicit non-claims

- Tests use a deterministic in-memory IndexedDB test double; they do not replace browser-specific multi-tab acceptance on Chromium/Android.
- No live Supabase two-account test was run as part of this source change.
- This change does not complete encryption-at-rest for the Signal SDK's protocol store.
- No production SQL, RLS, RPC, Storage policy, Edge Function or Supabase configuration was changed.
- No message encryption format, relay payload or Signal SDK dependency was changed.
- The known migration-history reconciliation warning remains a hard stop for `supabase db push`.
