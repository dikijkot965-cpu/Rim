# RIM E2E Live Lab

The live lab is a controlled end-to-end message test for already activated secret direct chats, private groups and private channels. It does not activate a scope, bypass membership checks or fall back to plaintext.

## Durable results

Each live test creates a random run ID and records started, Relay-accepted, recipient-decrypted, or failed events in \`rim_e2e_diagnostics\`. Only the run ID and scope type are stored; synthetic test text, message body, ciphertext, keys, tokens and peer UUIDs are not stored in telemetry.

The receiving lab only treats the exact \`RIM_E2E_LAB_TEST:<run-id>:<scope>\` marker as a successful test. Ordinary incoming E2E messages are ignored by the lab result handler and are not displayed in its test log. The Imperial Panel groups persisted events by run ID.
