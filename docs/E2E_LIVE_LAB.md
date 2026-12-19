# RIM E2E Live Lab

The live lab is a controlled end-to-end message test for already activated secret direct chats, private groups and private channels. It does not activate a scope, bypass membership checks or fall back to plaintext.

## Durable results

Each live test creates a random run ID and records started, Relay-accepted, recipient-decrypted, or failed events in `rim_e2e_diagnostics`. For lab events, metadata contains only the run ID and scope type; the conversation UUID is omitted. The diagnostic row still contains the authenticated user UUID for row ownership, numeric device slot, event/status, technical code, latency and protocol. Peer UUIDs, recipient IDs, synthetic test text, message bodies, ciphertext, keys and tokens are not stored.

The receiving lab only treats the exact `RIM_E2E_LAB_TEST:<run-id>:<scope>` marker as a successful test. Ordinary incoming E2E messages are ignored by its result handler and are not displayed in its test log. The Imperial Panel groups persisted events by run ID.

The lab can still confirm transport or recipient decryption when a telemetry insert fails, but it now reports that separately. A Relay-accepted or decrypted message is not described as a durably audited run unless the corresponding diagnostic event was saved.
