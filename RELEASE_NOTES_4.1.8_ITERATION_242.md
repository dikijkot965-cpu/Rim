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

## Telegram bot and notification reliability — 2026-12-17

- Production Telegram webhook Edge Function is v8; Telegram OIDC Edge Function is v12. The deployed v8 source hash was checked against the main-branch source.
- Production migration ledger is 188/188. The notification dispatcher now uses a two-minute claim lease, stale-worker recovery, eligibility checks before claim, cleanup on notification disable/unlink, 10-job batches, 8-second Telegram API timeouts and a 25-second pg_net request timeout.
- Notifications remain opt-in and default off. E2E and secret conversations are excluded. The outbox stores message/user references and delivery state only, not plaintext message bodies.
- Channel bridge media support includes photos, video, GIF animation, static/video stickers, TGS file preservation, video notes, audio, voice notes, documents, live photos, polls, locations, venues and contacts. Telegram's Bot API file-download limit remains 20 MB; TGS stickers are downloadable but not animated inline; albums are separate posts.
- The private Telegram DM bot currently relays text only. Private-bot media, edit and delete synchronization are not implemented.
- Production has zero linked bot users, zero channel mappings and zero queued notifications. The latest five cron dispatch calls returned HTTP 200 with sent=0/failed=0; a real linked-account and media round-trip test is still outstanding.
- Main verification: 1,657/1,657 unit/regression tests, 6/6 Signal Relay integration tests, 3/3 Chromium smoke tests, project/syntax checks, Cloudflare build and Pages deployment passed. The separate platform-hardening workflow's earlier failure was on a prior commit with stale migration-summary documentation; it was not rerun.


## Telegram media runtime correction and production deployment — 2026-12-17

- Fixed the channel media downloader's undefined MIME allowlist reference. The helper now exports an explicit MIME policy; unknown or unsupported content types are downgraded to `application/octet-stream`. Added allowlist regression tests and an 8-second timeout to Telegram file downloads.
- Deployed Supabase Edge Function `telegram-channel-bridge` v11 from main commit `9e643fbd0167e82cfb208373c3895be0d975aff1`. Deployed entrypoint and helper were checked byte-for-byte against the repository. Telegram OIDC remains v12; `verify_jwt=false` remains unchanged because the webhook and management routes perform their own authentication.
- Production migration ledger is 190/190. Migration `20261217101500` adds a second fail-closed boundary to Telegram `/last`: rows with non-null `encryption_version` or `encrypted_payload` are excluded regardless of the conversation's E2E metadata. The notification dispatcher is active; the latest five cron calls returned HTTP 200 with `sent=0` and `failed=0`. There are no active bot links or channel mappings yet, so live user delivery has not been tested.
- CI run `50028434355`: 1,661/1,661 unit/regression tests, 6/6 Signal Relay tests, required browser smoke tests, architecture/syntax checks, Cloudflare build and release packaging passed. Platform-hardening run `50028434377` and Pages deployment run `50028433045` passed.
- Private Telegram DM bot remains text-only. Private-chat media, edit and delete synchronization are still outstanding; the separate channel-post bridge has its own media pipeline and 20 MB Telegram Bot API download limit.


## Telegram private image history and v15 production deployment — 2026-12-17

- Deployed Supabase Edge Function `telegram-channel-bridge` v15 from code commit `5b98abec99ca3cab8ba6b93e5cc535ad0780f238`. Bundle SHA-256: `43204e0b0539d2949b4edfd21d0da4547082b27dd892a4c981604abf5aa06e40`. Telegram OIDC remains v12.
- Private Telegram bot supports text and bounded image relay (JPG, PNG, WEBP, GIF up to 5 MiB) in both directions. `/last` includes image/GIF previews; other attachments remain placeholders. Permanent validation failures are acknowledged without retry loops.
- Migrations `20261217123559`, `20261217124904`, and `20261217125005` are applied; production/repository migration parity is 194/194.
- Verification: 1,673/1,673 unit/regression tests, 6/6 Signal Relay tests, 3/3 browser smoke tests, PostgreSQL private-image/history integration, platform hardening, Cloudflare build and Pages deployment passed. Production has zero linked bot users; real linked-account acceptance remains outstanding.
