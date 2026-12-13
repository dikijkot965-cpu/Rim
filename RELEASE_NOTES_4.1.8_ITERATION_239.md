# RIM 4.1.8 — Iteration 239

Date: 2026-12-11

## Non-E2E reliability hardening

- Fixed Web Push notification clicks when an existing app window cannot navigate. A focus-only window is no longer treated as a successful destination; RIM opens the requested safe same-origin route instead.
- Added a fallback when Service Worker window enumeration fails, preserving the notification destination.
- Retained same-origin validation for notification routes and icons, including validation again at click time.
- Fixed a Realtime lifecycle race: a delayed completion of an old conversation's channel removal can no longer clear the reconnecting state owned by a newer conversation.
- Reset the typing-event throttle when switching conversations so the first typing event in the new chat is not suppressed.
- Added regression tests for focus-only windows, failed window enumeration, conversation-switch throttling, and asynchronous unbind/bind races.

## Release pipeline reliability

- Added `CHANGELOG.md` to the main release workflow's path filters. A changelog-only commit now starts a fresh build instead of allowing an older publisher job to attempt to push generated assets over a newer main commit.
- Added a publisher-side branch-head check. If `main` advances while a build is running, the job refuses to publish a stale browser bundle rather than overwriting or force-updating the branch.
- Bumped the package, lockfile, module map, visible application marker, and cache-busting asset versions together to Iteration 239.

## Scope and verification

- No E2E/Signal implementation, financial subsystem, RIN subsystem, production SQL migration, or Supabase Edge Function was changed.
- The code-only changes were verified by GitHub Actions: 1,434/1,434 unit/regression tests, 6/6 relay integration tests, required browser smoke tests, architecture/syntax checks, and platform-hardening verification passed.
- The Iteration 239 release is published only after its own main-branch verification and packaging workflow succeeds.
- No physical Android device acceptance or 10,000-VU staging capacity run is claimed.


## Post-release maintenance — 2026-12-13

- Fixed duplicate Supabase Auth state subscriptions in the local message Outbox. Rebinding the same client is now idempotent; replacing a client releases the old subscription, and disposal remains safe.
- Hardened the RIM Studio MCP OAuth handoff: the browser now verifies the returned redirect origin, path, original query parameters and OAuth state before navigating. Restricted sessionStorage failures no longer abort RIM Auth startup.
- Hardened Realtime typing setup: partially created channels are removed if subscription setup throws, and synchronous/asynchronous broadcast failures are contained.
- Added regression coverage for all three lifecycle boundaries.
- Bound asynchronous MCP connection management to the originating modal and account. A late create/rotate result is never displayed in a newly opened modal; an undisclosed token is revoked when possible.
- Verification: 1,484/1,484 unit/regression tests, 6/6 Signal relay integration tests, 3/3 required Chromium smoke tests, architecture/syntax checks, Cloudflare build, protected-output checks, platform hardening, and Pages deployment passed.
- Scope boundary: no financial code, E2E/Signal runtime, RIN runtime, production SQL migration, or Supabase Edge Function was changed.


## Post-release E2E/Signal hardening — 2026-12-13

- Require per-scope E2E verification before direct, group and private-channel sends; unverified scopes fail closed.
- Add AES-GCM encrypted IndexedDB offline text queue, encrypted scope metadata, stable client IDs, account binding and scope-epoch checks. E2E plaintext is never written to the generic localStorage outbox.
- Flush queued text after browser network recovery, auth restoration and Signal Relay reconnection; expose relay-state events from the runtime.
- Show pending E2E delivery in the local timeline. Offline queue currently covers direct chats and private groups only; private-channel posts and media/voice attachments are not queued offline.
- E2E workflow passed 350/350 tests, including PQ/Braid two-account relay-adapter, offline-device, realtime recovery, group/private-channel fan-out, secondary-device, scope metadata and outbox recovery tests.
- Full verification passed 1,526/1,526 unit/regression tests, 6/6 relay integration tests, 3/3 Chromium smoke tests, architecture/syntax checks and browser/Cloudflare builds on commit 2a218eab9a49ddb832c1d8e75ebe0b404fe06f0b. Platform hardening and Pages deployment of current main b28820d19282af3d3af4db6beae50809a4bd75c3 passed.
- The release publisher refused stale output after main advanced during the build; the previous release remains published until a fresh main-branch publish run completes.
- No financial code, RIN runtime, production SQL migration or Supabase Edge Function was changed by this E2E client batch. Production live two-account and physical Android acceptance remain outstanding.
