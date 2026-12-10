# RIM 4.1.8 — Iteration 238

Date: 2026-12-10

## Non-E2E platform hardening

- Web Push notification destinations are constrained to same-origin app paths; protocol-relative and external targets fall back to the app root.
- Notification icons are restricted to same-origin paths, preventing push payloads from causing third-party icon requests.
- Notification click handling revalidates stored navigation data and recovers when an existing app window can no longer be navigated.
- Added isolated service-worker regression tests for unsafe URLs, malformed payloads, remote icons and stale-window recovery.
- Private message search now captures the initiating account and discards late results after an account switch; profile avatar signing runs concurrently.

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
- The non-E2E changes are covered by the repository's full unit/regression test workflow; the final CI result is authoritative.
- Iteration 238 CI run 48386523601 passed: 1,379/1,379 unit/regression, 6/6 Relay integration and 3/3 Chromium smoke tests; architecture/syntax, browser/Cloudflare builds and release packaging passed.
- Pages deployment 48386516980 succeeded.
- Release asset: `RIM_4.1.8_ITERATION_238.zip`. A `.sha256` sidecar is published alongside the ZIP and is the checksum source of truth.
