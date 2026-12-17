## 4.1.8-iteration.242 — 2026-12-17

- Completed the existing Web Push path for accepted E2E messages: the client sends only opaque message/scope references and the Edge Function validates active E2E scope and membership before sending a generic notification.
- Protected-chat notifications never include decrypted message previews, ciphertext, sender profile details or remote avatar URLs.
- Rate-limited opaque E2E notification requests per sender and conversation to prevent forged push wakeups.
- Fixed per-device unsubscribe semantics: removing one browser subscription no longer disables push on other devices; account push is disabled only when no registered endpoint remains.
- Added regression coverage for E2E push routing, generic notification privacy, and multi-device unsubscribe behavior.
- Added `docs/WEB_PUSH.md` with Dashboard/CLI VAPID setup, deployment boundaries and Android acceptance steps.
- Hardened VAPID key validation and key rotation; deduplicated concurrent subscription attempts and modal event handlers.
- Deployed the updated `rim-push` Edge Function to the production RIM Supabase project (version 10); no secrets were changed.
- No production database migration or production secret mutation was performed. `rim-push` version 10 is deployed; push delivery still requires valid VAPID secrets to be present. Secret changes take effect immediately and do not require redeployment.


## Telegram Channel Bridge — 2026-12-17

- Added the owner-scoped Telegram-to-RIM channel bridge with delivery idempotency, atomic post publication and channel-member-scoped media reads.
- The deployed Edge Function is version 5. It mirrors text, captions, photos, videos, animations, static/video stickers, video notes, audio, voice notes, documents and supported paid media. Animated TGS stickers remain downloadable but are not rendered inline; Telegram albums remain separate posts.
- Production migration parity is 183/183. Production currently has zero bridge mappings and zero deliveries; real channel-to-channel media smoke testing remains outstanding until a mapping is configured.
- Follow-up main-source hardening extracts pure media helpers for direct unit testing, prevents generic binary documents from being mislabeled as TGS stickers, and bounds webhook/management request bodies while streaming (1 MiB / 16 KiB).
- The follow-up hardening is committed to main and passed the full build/regression, platform-hardening and Pages workflows. It has NOT been redeployed to the production Edge Function; production remains on deployed version 5 until a separate deployment is authorized.


## 4.1.8-iteration.241 — 2026-12-16

- Fixed conversation activity hydration referencing an undefined `eligibleRows`, which could abort outgoing-message activity refresh and unread projection updates.
- Excluded channel entities from the direct/group conversation activity query while preserving their independent channel feed lifecycle.
- Added regression coverage for mixed ID sets, channel exclusion, activity/unread concurrency and stable assertions independent of activity sort order.
- Separated activity hydration and unread refresh generation tokens so independent refreshes cannot cancel each other; logout invalidates both.
- Isolated outgoing-message projection refresh steps and log failures instead of silently skipping later unread updates.
- Verified the actual runtime Supabase endpoint and RPC signatures against the active messenger project; no endpoint change or database migration was made.
- No Finance/Exchange/Bank source, SQL migration, production data or E2E cryptographic policy was changed.

## 4.1.8-iteration.240 — 2026-12-16

- Retired four superseded manual-only CI build workflows (Iterations 175–178); Iteration 180 remains the authoritative build, browser-smoke, regression, relay and release pipeline.
- Made the modular legacy bridge fail fast when required conversation/message state ports are missing, replacing silent no-op state setters.
- Added regression coverage for required bridge ports and updated the browser smoke fixture to provide the complete bootstrap contract.
- Kept the active 24-script compatibility chain intact; retirement still requires the staged modular migration and browser characterization.
- No Finance/Exchange/Bank code, Supabase migration, production database write or E2E cryptographic policy was changed.

## 2026-12-16 — non-financial architecture cleanup

- Removed four superseded, manual-only iteration build workflows (175–178); the current iteration-180 pipeline remains the authoritative verification and release workflow.
- Hardened the legacy compatibility bridge: modular conversation surfaces now fail at startup when required state getters/setters are absent instead of silently accepting no-op state writes.
- Added regression coverage for all required bridge ports and their state-forwarding behavior.
- Preserved the active legacy bootstrap and ordered classic scripts; retirement remains gated on the documented modular migration and browser smoke checks.

## 2026-12-16 — Telegram-style channel settings

- Rebuilt the channel settings surface as a mobile-first Telegram-like sheet with distinct profile, channel identity, public/private access, linked discussion group, invite creation, role assignment, subscriber moderation and privacy sections.
- Replaced the visibility dropdown with accessible public/private radio choices and updated the composition binding to persist the selected option.
- Kept mutations on existing authenticated application commands and Supabase RPCs; no new fake controls, schema changes or production database writes.
- Added regression coverage for the settings controls and refreshed the stylesheet cache key.

# Changelog

## 2026-12-16 — Chat delivery and mobile composer performance

- Run send-permission and mandatory E2E scope checks concurrently, preserving fail-closed encryption behavior.
- Paint timeline text before profile enrichment, cache sender profiles, and append new messages without replacing existing DOM.
- Show optimistic outgoing bubbles immediately and reconcile them safely with server/Realtime rows.
- Preserve pending profile and media hydration across incremental timeline renders.
- Coalesce textarea resize and Android visualViewport updates to animation frames; align composer limits at 40–120 px.
- Remove the duplicate inline textarea input handler and add regression coverage for rendering, send preflight and mobile viewport behavior.
- No Supabase migration, production database write or E2E policy relaxation.

## 2026-12-16 — Owner-issued virtual currencies

- Added a staged, not-yet-applied Supabase migration for authenticated owner-created closed-loop currencies, issuer-scoped listing, bounded issuance and authenticated-only RPC grants.
- Added issuer asset accounts and balanced immutable ledger entries for owner issuance, with numeric supply-cap overflow checks and idempotent replay.
- Allowed a currency issuer to list only their own base currency against an already trade-enabled quote asset; retained admin market creation, enabled the platform-issued LUN quote unit, and prohibited RUB/RUB-RIM exchange pairs.
- Added owner currency creation, owned-currency catalogue and @username/UUID issuance workflows inside Exchanges.
- Added PostgreSQL 17 lifecycle integration coverage and application/repository/UI contract tests.


## 2026-12-16 — Finance workspace consolidation

- Reduced the Tools finance catalogue to Finance, Exchanges and Banks; restored the RIN entry as a separate tool.
- Split the wallet into overview, transfers, cash requests, history and reserves views.
- Consolidated currency catalogue, exchange listing, order book and issuance into the Exchanges workspace.
- Split Banks into catalogue, deposit/loan products and management views.
- Moved financial administration into the existing Imperial panel.
- Added responsive sub-navigation and documented the current admin-only currency creation/issuance backend boundary.
- Added regression coverage for the new navigation and workspace structure.


## Post-Iteration 239 maintenance — 2026-12-13

### Reliability and security
- Make the message Outbox auth-state subscription idempotent; unsubscribe stale auth clients before rebinding and make disposal/rebinding safe.
- Validate RIM Studio MCP OAuth authorization redirects against the original redirect origin and path, preserve original query parameters, and require the exact OAuth state before browser navigation.
- Keep RIM Auth startup resilient when restricted browser storage throws from both reads and cleanup attempts.
- Release partially created Realtime typing channels when channel setup throws; clear the reconnecting indicator only when the failed bind still owns the active conversation.
- Contain synchronous and asynchronous typing-broadcast transport failures so they cannot interrupt message composition.

### Tests and verification
- Add Outbox auth-subscription lifecycle regressions, OAuth redirect/storage failure regressions, and Realtime channel setup/broadcast failure regressions.
- Main-branch verification passed 1,480/1,480 unit/regression tests, 6/6 Signal relay integration tests, 3/3 required Chromium smoke tests, architecture and syntax checks, Cloudflare build, protected-output checks, platform hardening, and Pages deployment.
- No financial code, E2E/Signal runtime, RIN runtime, production SQL migration, or Supabase Edge Function was changed by this maintenance batch.

## E2E/Signal hardening — 2026-12-13

### Security and delivery
- Require verification of the exact protected conversation scope before direct, group or private-channel E2E sends; unverified scopes fail closed before Signal transport.
- Add an E2E-only offline text outbox. Pending bodies are AES-GCM encrypted in the account-scoped IndexedDB local-message store; E2E plaintext never enters the generic localStorage outbox.
- Persist scope type and epoch as encrypted local metadata so queued messages can be restored after app restart without relying on an in-memory cache.
- Bind queued delivery to the originating account, E2E-enabled state, stable client message ID and exact scope epoch. A changed account, disabled E2E scope or changed epoch prevents delivery and plaintext fallback.
- Flush the encrypted queue after browser network recovery, auth restoration and Signal Relay reconnection. Expose runtime relay-state notifications so the queue can recover even when the browser remains online.
- Show a pending-delivery state in the E2E timeline.
- Enable the client primary-device proof flag for trusted device linking. Production device-link Edge Function V2 and relay Edge Function V3 are active; primary approval keys are enrolled when a primary runtime initializes. Production inventory still has no active secondary devices, so live device-link acceptance remains outstanding.
- Offline queue scope is currently text in direct chats and private groups. Offline private-channel posts and media/voice attachments are not yet queued.

### Tests and verification
- E2E workflow: 350/350 passed, including PQ/Braid two-account relay-adapter round-trip, offline-device delivery, realtime recovery, private group/channel fan-out, secondary-device delivery, encrypted offline queue, scope metadata persistence and relay-reconnect flushing.
- Full verification at commit 2a218eab9a49ddb832c1d8e75ebe0b404fe06f0b: 1,526/1,526 tests; 6/6 relay integration tests; 3/3 Chromium smoke tests; architecture/syntax checks and browser/Cloudflare builds passed.
- Platform-hardening verification passed. Pages deployment of current main b28820d19282af3d3af4db6beae50809a4bd75c3 succeeded.
- The release publisher refused stale assets because main advanced during the build. No stale bundle was pushed; a fresh main-branch release run is required.
- No financial code, RIN runtime, production SQL migration or Supabase Edge Function was changed by this E2E client batch.

## 4.1.8-iteration.239 — 2026-12-11

### Security
- Validate Web Push navigation targets against the app origin before storing or opening them; reject protocol-relative, external, malformed and backslash-based URLs.
- Restrict notification icons to same-origin paths to avoid remote tracking requests from push payloads.
- Revalidate notification data at click time and recover from stale app-window navigation failures.
- Bind private message-search results to the account that started the request; discard responses after an account switch.
- Resolve profile avatar URLs concurrently instead of serially blocking the complete search result.
- Harden 15 non-E2E/non-financial/non-RIN SECURITY DEFINER functions against temporary-schema shadowing by putting pg_temp last in search_path.
- Add supporting indexes for 87 eligible foreign keys; leave E2E, banking/finance, RIN/MCP, wallet and ledger scopes unchanged.
- Keep the connection indicator in reconnecting state until Realtime confirms subscription after network recovery; treat unexpected channel closure as a transport failure.
- Bind asynchronous MCP token creation, rotation and management responses to the originating modal and authenticated account; revoke tokens created or rotated after the originating window is closed so undisclosed credentials do not remain active.
- Retry own-presence heartbeat after browser network recovery.
- Coalesce overlapping own-presence heartbeat triggers into one follow-up, make online-listener binding idempotent, and suppress queued retries after disposal.
- Reset the typing-event throttle when changing conversations and prevent a delayed channel-unbind completion from overwriting the connection state of a newer conversation.
- Require distinct staging-account token pools for k6 load profiles (maximum ten VUs per test account), rejecting duplicate tokens so 10,000-VU tests cannot silently become single-account stress tests.
- Add staging-only k6 REST/Realtime load suites and an Android Chrome emulator smoke workflow; neither is represented as a completed 10,000-user or physical-device test.

### Tests
- Add isolated service-worker tests for unsafe URLs, same-origin routing, remote icons, malformed payloads, stale-window recovery, focus-only windows and client-enumeration failure.
- Add Realtime typing tests for conversation-switch throttling and asynchronous unbind/bind races.

## 4.1.8-iteration.236 — 2026-12-09


## 4.1.8-iteration.242 — runtime and security hardening (2026-12-17)

### Runtime correctness
- Bind conversation projection and read-cursor mutations to the authenticated account that started the request; discard stale completions after account changes.
- Give Realtime startup and shutdown a generation token so concurrent account transitions cannot attach an obsolete subscription.
- Rebind read-receipt subscriptions when either the active conversation or authenticated account changes.
- Prevent a single peer cursor from being represented as a universal group/channel read receipt.
- Guard modular conversation opening against stale account/navigation results before post-open effects.
- Restore the mobile composer focus after keyboard or pointer send when the composer previously owned focus.
- Discard stale E2E channel startup results and wait for the selected RIN forwarding target to become active before filling the composer.
- Make Favorites tab loads account- and generation-scoped; closing the overlay restores the mobile conversation list.

### RIN and build integrity
- Acquire the RIN trigger idempotency claim before reading source-message content.
- Reject oversized RIN Edge Function request bodies with HTTP 413 before action dispatch.
- Align package/runtime/module-map iteration markers and validate the primary build cache-key convention.
- Reconcile the production migration ledger against the live Supabase migration inventory (175/175 exact versions); db_push_allowed remains false.

### Verification and known limits
- Added regression coverage for account-switch races, Realtime startup ordering, read-receipt rebinding, mobile focus, navigation cancellation, RIN forwarding, request-size limits and release marker consistency.
- GitHub Actions for the latest main commit are still running at the time of this entry; no claim of full-suite success or deployment is made here.
- Live Supabase lint still reports 101 authenticated-executable SECURITY DEFINER functions (no anon execution in the inspected set), one redundant permissive SELECT-policy pair on E2E diagnostics, and disabled leaked-password protection. These require function-by-function policy review; no blanket grant revocation was applied.
