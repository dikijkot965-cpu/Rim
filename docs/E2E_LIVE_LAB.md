# Authenticated RIM E2E live test

The lab is an opt-in diagnostics surface for testing the deployed Signal SDK + Supabase Edge Function using ordinary signed-in RIM accounts.

## Open it

Append `?rim-e2e-lab=1` to the existing RIM URL. If the URL already has query parameters, append `&rim-e2e-lab=1`. The panel is not shown during normal app use.

## Two-account test

1. Open RIM as account A in one browser/device. Open an existing direct chat with account B before opening the lab; the lab attempts to prefill the conversation and peer IDs.
2. Open the lab and press **Проверить устройства**. This is read-only and uses the active Supabase session.
3. Press **Запустить SDK и подключить Relay**. The button itself is the explicit action that initializes this browser device; no second confirmation dialog appears. This can register device 1 if no E2E device exists and will create the local protocol identity and upload public prekeys. Never clear browser site data after enrollment.
4. Open RIM as account B in a separate browser profile/device. Open the same direct chat and repeat steps 2–3.
5. On A, verify the peer UUID and direct conversation UUID, then press **Отправить E2E-тест**. The lab sends through the Signal prekey/session path without first requiring challenge/ACK. On B, the panel should report that the synthetic test message was received and decrypted.
6. Reverse direction from B to A. This verifies both directions across independent authenticated sessions.
7. The peer challenge/ACK round-trip is an optional additional check. It is not a prerequisite for creating a secret chat or sending its first encrypted message, and it does not by itself prove a person's real-world identity.
8. Press **Остановить локальную сессию** on each side when finished. This stops the protocol client and Realtime subscription only; it does not revoke server device registrations.

## Important safety boundaries

- Do not use the test button with a conversation that is not a real direct chat containing exactly the two selected accounts.
- If the account already has a registered primary E2E device but this browser has no matching local identity, startup deliberately fails. Do not attempt to remove/re-register it; secure device linking/key transfer is a separate unfinished workflow.
- The test payload is sent through the encrypted SDK and relay, but it is not inserted into the ordinary RIM message timeline. This avoids confusing a transport test with production message integration.
- The lab deliberately does not call `verifyScopeExchange` before sending. A recipient can be offline if a compatible device is already registered and has published valid prekeys; a user without a registered device cannot receive an encrypted first message yet.
- `protocolReady` tracks peer peer exchange verification, not whether the first message can be encrypted. A client can be transport-ready and send prekey-encrypted messages while peer challenge/ACK verification remains optional. The lab itself does not change a conversation's `e2e_mode` or insert its synthetic test message into the normal timeline.
- Never paste a password, access token, refresh token, or private key into the lab or into ChatGPT.

## What the result proves

A successful round trip proves that the two browser clients authenticated, registered/loaded their local Signal state, exchanged prekeys through the deployed Edge Function, sent an SDK ciphertext envelope without a prior peer challenge/ACK, received it through Realtime or mailbox recovery, and decrypted the payload on the peer device. It does not yet prove restart recovery, multi-device linking, full RIM timeline integration, attachments, calls, group sender-key operation, or a production-ready recovery flow.
