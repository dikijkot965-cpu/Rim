# RIM 4.1.8 — Iteration 242

## Web Push

- Completed privacy-safe push routing for accepted E2E direct and private-group messages.
- E2E push payloads are generic and contain no message preview, ciphertext, sender profile or remote avatar data.
- The Edge Function verifies that the sender is still a member of an active E2E-required conversation before dispatch.
- Device unsubscribe now removes only the current endpoint and preserves account push while other device subscriptions remain.
- Added regression coverage for E2E notification routing and multi-device unsubscribe.
- Added `docs/WEB_PUSH.md` describing VAPID secret setup, Edge Function deployment and Android acceptance testing.

## Deployment requirements

- Configure `RIM_VAPID_PUBLIC_KEY`, `RIM_VAPID_PRIVATE_KEY` and `RIM_VAPID_SUBJECT` as Supabase Edge Function secrets. Secret updates take effect immediately; redeployment is only needed after source changes.
- The updated `rim-push` Edge Function is deployed to production as version 10.
- Verify that the three VAPID secrets are present in Supabase; secret values were not read or changed.
- The Edge Function validates both key encodings and the contact URI before enabling subscriptions or delivery.
- Rebuild and deploy the public RIM assets through the verified main-branch workflow.
- Complete a physical Android test with RIM closed.

No production database migration or production secret mutation was performed in this iteration.
