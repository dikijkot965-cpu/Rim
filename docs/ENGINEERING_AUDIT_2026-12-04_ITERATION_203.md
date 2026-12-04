# RIM Engineering Audit — Iteration 203

Date: 2026-12-04
Base version: `4.1.8-iteration.202`

## Finding

The production relay used Postgres Changes directly on `rim_e2e_relay_envelopes`. The table's authenticated SELECT policy was account-scoped, not device-scoped. The application callback filtered `target_device_id`, but that filter ran after Realtime had already delivered the complete row, including ciphertext, to every session authenticated as the same account. A revoked or otherwise untrusted session with a still-valid account JWT could subscribe to that account's envelope stream and observe ciphertext and routing metadata for other device slots.

The Edge Function's `pull` action already validates the exact requesting device as active, registered and enabled. The old Realtime path bypassed that device-level check for event delivery.

## Changes in Iteration 203

1. Realtime now subscribes to `rim_e2e_relay_wakeups`, not the ciphertext envelope table.
2. Wakeup rows contain only an envelope identifier, target account, target device slot and timestamp. They contain no ciphertext, sender identity or message payload.
3. Wakeups trigger an authenticated Edge Function mailbox pull. Only that endpoint returns ciphertext after validating the exact device.
4. A wakeup arriving during a pull marks another pass as required. This closes the race where the wakeup event could arrive after the current pull's database snapshot and otherwise be dropped by request coalescing.
5. Tests cover device filtering, payload isolation, retry, duplicate wakeups and the in-flight race.

## Deployment sequence

The client bundle must be deployed before the SQL migration revokes authenticated SELECT on `rim_e2e_relay_envelopes`. The migration creates the wakeup table, enables RLS, grants authenticated users read access only to their own minimal wakeups, installs insert/cleanup triggers, and adds the table to `supabase_realtime`.

The migration is not applied in this source commit. Until it is applied, the new client expects the wakeup table to exist. E2E remains fail-closed (`protocolReady=false`) and no E2E-required scopes are enabled.

## Residual limitations

- Wakeups still reveal limited account-level device-slot activity metadata to other authenticated sessions on that same account. They do not reveal ciphertext, sender, or message content.
- Device revocation, account JWT revocation/expiry, Android Chrome/WebView testing, and independent protocol review remain separate work.
- No production two-account acceptance or 10,000-device load test is claimed.
- The 54 historical migration source gap remains unresolved; do not run `supabase db push` until migration history is reconciled.
