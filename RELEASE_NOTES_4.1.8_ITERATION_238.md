# RIM 4.1.8 — Iteration 238

Date: 2026-12-10

## Signal prekey lifecycle and relay recovery

- Run SDK 14.7 `rotatePreKeys()` after initial device registration proof and after Relay reconnection.
- Run `syncToServer()` after Relay reconnection to resynchronize public prekeys.
- Use the SDK's `bindSignalProtocolRelayLifecycle` to suspend the Relay subscription in the background and resume it on foreground, allowing retained envelopes to replay.
- Add bounded diagnostics for rotation outcomes and one-time-prekey inventory. No raw keys, ciphertext, message bodies or private material are recorded.

## Production findings

- 3 active primary devices; no linked secondary devices.
- One offline device has expired signed EC/KEM last-resort public prekeys. Recovery requires that device to reconnect and rotate its own locally held private material.
- 13 unexpired Relay envelopes; 7 undelivered (5 ciphertext, 2 prekey bundles). No mailbox content was read or modified.

## Security and verification

- No Signal wire format, key derivation, trust decision, plaintext fallback or E2E activation behavior was changed.
- No production database migration or Edge Function changed.
- Iteration 238 CI run 48385241119 passed: 1,379/1,379 unit/regression, 6/6 Relay integration and 3/3 Chromium smoke tests; architecture/syntax, browser/Cloudflare builds and release packaging passed.
- Pages deployment 48386012908 succeeded.
- Release asset: `RIM_4.1.8_ITERATION_238.zip`, 9,535,605 bytes, SHA-256 `64b64af0f51953776efd10750b02d1e394003ffecaf3f45e4b84ed45827e6fc4`.
