# RIM E2E — current code status at Iteration 178

## Production verification addendum — 2026-12-18

- Production `rim-e2e-device-link` v3 and `rim-e2e-relay` v4 are ACTIVE; both use `verify_jwt=true` and match current mainline source byte-for-byte.
- Production schema includes the device-link approval-key columns; migrations `20261122124324`, `20261122124707` and `20261209101443` are applied.
- The current message-send path no longer requires challenge/ACK before the first encrypted prekey message. Challenge/ACK remains an explicit peer-identity verification step; it is not the transport-readiness signal.
- E2E-required scopes still fail closed when device/prekey/relay readiness is missing. There is no plaintext fallback. The automated relay suite uses an in-memory test relay and is not a real two-account acceptance test.
- Remaining release gates: two real accounts and devices; device-link approval/redemption; encrypted send/receive in both directions; offline recipient; account switch; browser restart/local history recovery; Android Chrome/WebView OPFS/IndexedDB; device revocation; independent protocol review.

---

## Connected in code
- `RimSignalProtocolRuntime` uses `@open-e2ee/signal-protocol-sdk@14.7.0` and the RIM-owned `SupabaseSignalProtocolRelay`.
- `src/app.js` creates `E2EScopeRepository` with scope-specific `e2eSignalRuntime.isScopeVerified(scope)`.
- `MessageCommandService.sendText` routes E2E-required direct/group messages to `sendDirect`/`sendGroup`; required scopes do not use plaintext `chat_messages.body`.
- Secret direct chats are marked `e2e_mode='required'`; scope checks require `is_secret=true`.
- Protected scopes require encrypted challenge/ACK and active-device readiness. If readiness is missing, send is blocked; no plaintext fallback exists.
- Incoming ciphertext is decrypted by the SDK and persisted in the account-isolated local E2E store.

## Automated test boundaries
- Unit tests cover SDK adapter, relay contract, envelope flow, challenge/ACK state, scope authorization and fail-closed behavior.
- `npm run test:e2e:relay` uses a test in-memory relay. It does not set production `protocolReady=true`; it is not a live two-account acceptance test.
- CI verifies SDK/browser-store files and builds the Cloudflare bundle.

## Still required
- Two independent real RIM accounts in two real browsers/devices.
- Live primary-device registration, prekey exchange, challenge/ACK, send/receive, browser restart and local-history recovery.
- Offline recipient, duplicate delivery, account switching and Android Chrome/WebView OPFS/IndexedDB testing.
- Independent review of SDK and relay security.

Iteration 178 does not modify E2E protocol, relay, keys, SDK or message path.
