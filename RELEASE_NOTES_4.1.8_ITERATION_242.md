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

## Telegram Channel Bridge

- Added the owner-scoped Telegram-to-RIM channel bridge with atomic publication, an idempotent delivery ledger and member-scoped Storage reads.
- The deployed Edge Function v5 supports text, captions, photos, videos, GIF/MP4 animations, static and video stickers, video notes, audio, voice notes, documents and supported paid media. TGS stickers are downloadable but not animated inline; albums are mirrored as separate posts.
- Production migration parity is 183/183. No bridge mappings or deliveries exist yet, so a real media smoke test remains outstanding until a source channel is connected.
- Main-source hardening (not yet deployed to the Edge Function) extracts testable media helpers, fixes ambiguous generic-binary extension selection and enforces streaming request-body limits for webhook and management endpoints.
- The main-source hardening passed GitHub Actions build/regression, platform-hardening and Pages deployment workflows. Production Edge Function remains v5; no production secret or database change was made by this hardening.
