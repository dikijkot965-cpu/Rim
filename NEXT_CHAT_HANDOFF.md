# Continuation handoff — 2026-12-18

## Changes made after the production audit

- `bot-runtime/server.mjs`: tracked the active polling tick; graceful shutdown now stops new polls, drains HTTP intake for up to 5 seconds, waits up to 10 seconds for the active tick, disposes isolates, and logs when a tick times out. Both signals and authenticated `/admin/stop` use the same idempotent shutdown path.
- `bot-runtime/worker-utils.mjs` and `server.mjs`: pagination no longer merges a short tail page with the first page in the same tick. The cursor resets after a short final page, so the next tick restarts at the beginning without reprocessing the tail.
- `tests/bot-runtime-delivery.test.js`: coverage for cursor boundary behavior, graceful-shutdown wiring and root runtime syntax verification.
- `package.json`: `npm run verify` now includes `npm run check:bot-runtime` (`npm --prefix bot-runtime run check`).
- `bot-runtime/README.md`: documents bounded shutdown and at-least-once recovery behavior.
- GitHub commits include `98d3e573`, `19d6237c`, `fc780613`, `13470357`, `6b382499`, `a744e750`, `df611a6b`, `3bfb0fa3`, `8bfc1c2d`, `d05a9d7f`, `9ec7a45d`, `fe33068c`, `5839dbd7`, `ece34a3c`, `d5499f1a`, `54d0c9d8`, `9f21bae6`, `8ef00061` and later documentation commits. Confirm actual main ancestry before cherry-picking; concurrent Zlydya work also landed on main.
- Production Zlydia scope hardening migration `20261218153228_rim_zladen_e2e_scope_hardening.sql` is applied and tracked in `supabase/migrations`; live PostgreSQL inspection confirmed all 14 dispatcher functions use the E2E/secret scope guard. The separate 1,596-line candidate `20261218152000` remains archived and must not be applied without complete schema replay and semantic review. A second production migration, `20261218154535_rim_zladen_member_stats_install_scope.sql`, now limits activity counters to ordinary groups where the active system bot is a member. Its isolated PostgreSQL 17 positive/negative-path tests passed.
- Production Supabase now has 210 applied migrations; latest `20261218154535_rim_zladen_member_stats_install_scope`. Live catalog checks confirm the statistics trigger has E2E/secret and installation guards, with no stats rows outside installed groups. The custom bot runtime host remains unprovisioned; latest queue snapshot: 1 active bot, 22 pending updates, 0 active claims and 0 running runtime rows.
- Verification is green on application commit `36cc08514868a9b63e48ed4376c6ac30e2d6187b`: full build 3462 passed (1,865/1,865 unit/regression, 6/6 Signal Relay, browser smoke 3/3, architecture/syntax, Cloudflare build/package, Docker image build and container smoke); platform hardening 775 passed; security SQL integration 698 passed 28/28 steps; Pages deployment 3033 succeeded. The Docker smoke test found and drove a fix for the missing `worker-utils.mjs` image copy. Release publishing was skipped because no release tag was requested.

## Next required work

1. Provision and secure the dedicated bot runtime host; keep service-role credentials only on the host, then drain the 22 pending updates while validating leases, idempotency, retries, dead-lettering and restart recovery.
2. Keep the archived `20261218152000` scope-guard candidate and legacy-trigger `20261218170000` migration out of production until their full-schema replay and semantic necessity are established; the active production guards are `20261218153228` and `20261218154535`.
3. Continue release gates: two-account/device E2E, Android emulator/device acceptance, Auth leaked-password protection, backup/restore rehearsal and staging load testing for the 10,000-user target.
4. Continue the semantic review of authenticated-executable SECURITY DEFINER functions and Supabase advisor findings; do not infer authorization safety from grants alone.

# Iteration 249 handoff — 2026-12-18

## Scope

This work is for the native RIM system bot Zlydya and the first-party user-bot runtime inside RIM. It is not Telegram bot development.

## Repository audit

- Repository: `dikijkot965-cpu/Rim`, default branch `main`; write access confirmed.
- 103 remote branches were enumerated across both pages of the branch search.
- 96 pull requests were enumerated, including open and closed states. No open Zlydya-specific PR was found; the visible open PRs concern mobile navigation and finance.
- The most relevant historical Zlydya work is already in main: Russian-first command runtime, onboarding, threaded replies and owner/admin group analytics.
- Historical branch `feat/iteration-176-zladen-feed` is 62 commits ahead but 2,866 commits behind main and is heavily divergent; it is not safe to merge wholesale.
- Group-network implementation in commits `4994dac`, `1458723` and `e1584f9` was reverted by `8dc8456`. The migration remains under `supabase/archive/unapplied/`; do not promote it without re-auditing the schema, command handler, RLS and production migration ledger.
- GitHub Releases API returned 33 releases. The direct full tags collection was not available, so not every tag ref was enumerated. The exact `v4.1.8-iteration.242` tag ref was checked: it points to commit `96126dab51161de4f79797b281b0b36f12da59d8` (tree `5085c56f`), while the Release metadata names `174bd5de811b95d7349a650bbddaddf9bced3c40` (tree `81b08c38`). The commits differ by 382 commits. This is a confirmed historical tag/Release provenance mismatch; do not move or rewrite the published tag. Future release publishing must verify the exact tag SHA, source SHA and artifact checksum.

## Production-readiness continuation — 2026-12-18

- Enumerated all 103 remote branches and all 96 pull requests. Compared 12 recent/high-risk branches against current main; they are divergent and hundreds to thousands of commits behind. No whole-branch merge is justified. Enumerated 33 GitHub Releases and cross-checked the latest published tag `v4.1.8-iteration.242`; the complete tags collection was not available.
- PR #93 (`fix/mobile-chat-navigation-20261216`) is 54 commits / 35 files, 851 commits behind current main at the comparison point; its latest build and platform-hardening workflows failed. Do not merge wholesale. Re-audit individual race fixes against current main before any transplant.
- PR #96 (`feat/telegram-settings-rin-access-ux-20261217`) is closed without merge, 22 commits / 9 files and 426 commits behind main at the comparison point. Its CI passed, but the current main already contains the substantive webhook idempotency, `retry_after`, Telegram permission error, `t.me` normalization and settings-shell work. No duplicate transplant was made.
- PR #95 is merged; its channel securities migration remains staged under `supabase/archive/unapplied/` and must not be applied to production without its separate schema/RLS/function review.
- Historical pre-hardening snapshot for this Iteration 249 section (before the two later Zlydia migrations): 208 applied migrations, latest `20261218113046_rim_bot_runtime_delivery_hardening`. This was superseded by the current 210-migration production state recorded at the top of this handoff.
- Latest live security inventory: 191 public SECURITY DEFINER functions; 104 executable by `authenticated`, zero by `anon`; all 191 have explicit `search_path`; 102 of the authenticated-executable functions reference `auth.uid()`, while the remaining two are read-only catalogue functions (`rim_bank_list`, `rim_exchange_list_markets`); no dynamic SQL markers found.
- Current Supabase security advisor: 90 RLS-enabled/no-policy findings (73 `public`, 2 `private`, 15 `rim_private`); direct `anon`/`authenticated` table privileges are absent on those 90 relations. `pg_net` in `public` and disabled leaked-password protection remain open platform warnings.
- Current performance advisor: 23 unindexed foreign keys and 259 unused-index observations. Sampled affected finance/Zlydya tables are empty or tiny; no speculative indexes were added and no index was dropped.
- Production readiness documentation synchronized in commits `de7d1389`, `98334f4c`, `087fb5d3`, `76ac7356` and `986eac39` (README, production tracker, changelog and current status). The README now reflects 208/208 migrations and the current RIN unanimous-consent contract.
- Full build/verification run `50293610830` completed successfully on application-source commit `986eac390abf203edacdc7e7de6b711c64ffb03f`: 1,846/1,846 unit/regression tests, 6/6 Signal Relay tests, required browser smoke (3/3), architecture/project checks (172 mapped modules), syntax checks (630 JS files), inline-script validation and Cloudflare build/package passed. Current main HEAD `9216c7d07d48da0209fafb773c47b9c372679dbb` differs from the tested commit only in `NEXT_CHAT_HANDOFF.md` and `docs/PRODUCTION_READINESS.md`; no application source changed. Latest separately verified platform-hardening/security-SQL runs remain `50287803505` / `50287803449` on ancestor `8dc8456`.
- Release remains NO-GO: real two-account/device E2E and RIN revocation acceptance, Android emulator/physical-device acceptance, Auth leaked-password protection, backup/restore rehearsal and staging load tests remain incomplete. 10,000 concurrent users are not certified.
- Custom user-bot runtime host is not provisioned; production currently has queued updates that are not being processed. Do not represent custom user bots as operational.
- No production migration, deployment, release tag or application-code change was made during this continuation.

## Iteration 249 code changes committed to main

- `1e67bfbe` — `src/application/zladen-bot-service.js`: catch rejected Edge Function requests, validate action/payload shape, make the requested action authoritative, validate avatar upload type/size and clean up new objects after failed profile updates.
- `0c0d5e01` — `tests/zladen-bot-service.test.js`: service regression tests.
- `2fc65f44` — `src/application/zladen-group-console-controller.js`: generation guards for group opens, analytics and command submission.
- `3112b17b` — `tests/zladen-group-console-controller.test.js`: out-of-order open and switched-group command tests.
- `03f1c4dc` — additional stale-analytics regression test.
- `bf72aa49` — require actual bot membership before enabling command-producing controls; catch rejected UI event promises and convert command-send network failures to handled results.
- `f61ea06f` — tests for membership gating and rejected Supabase requests.
- No SQL migrations or production database changes were made.

## Verification status

- Earlier workflow runs for intermediate commits were cancelled when later commits superseded them.
- The latest test-only commit `f61ea06f` did not return a workflow run in the connector at the time of this handoff.
- A platform-hardening workflow observed on intermediate commit `3112b17b` was still running; it is not evidence that the final head passed.
- Do not claim these changes passed CI until a workflow associated with the final main head completes successfully.
- No deployment is claimed.

## Next engineering tasks

1. Confirm GitHub Actions for the final main head and repair any failures.
2. Add a dedicated integration test for group-console analytics response ordering if the current UI test fixture needs adjustment.
3. Audit the non-transactional owner profile update in `supabase/functions/rim-zladen/index.ts`: registry, profile and bot rows are currently updated sequentially. Design a transactional RPC only after checking production schema and migration parity.
4. Revisit group networks/catalog from first principles; do not reuse the reverted migration blindly.
5. Define VIP entitlement semantics separately from merit awards before schema or UI implementation.
6. Continue the RIM custom-bot runtime deployment work; source-level isolation and queue tests do not mean a production runtime host exists.

---

# Iteration 248 handoff — 2026-12-18

## Zlydya production work completed

- Production migration ledger is 208/208 with exact local SQL sources; latest applied version is 20261218113046. Broad `supabase db push` remains disabled.
- Applied migrations: 20261218083541 (Russian-first command runtime, fast paths and reply threading), 20261218084124 and 20261218084224 (plural trigger alias reconciliation), 20261218084848 and 20261218085319 (Russian onboarding/help/menu copy and subcommand aliases), 20261218085334 (admin-only group analytics RPC), 20261218085853 (last Russian purchase-usage string).
- Russian words such as `меню`, `помощь`, `команды`, `бан`, `мут`, `разбан`, `фильтр`, `триггер`, `клан`, `псевдоним` and `правакоманд` route through a shared server normalizer. Legacy slash commands remain compatible.
- Ordinary chat messages now exit command-only handlers before their command-specific table lookups. The moderation/anti-spam control path remains active for ordinary group traffic.
- A central BEFORE INSERT trigger sets reply_to_message_id for supported Zlydya responses. Transactional integration checks passed for menu, filter, trigger, alias and command-permission routes; all test inserts were rolled back.
- Group onboarding now has a dedicated picker, explains owner/admin and E2E restrictions, never grants admin rights automatically, awaits the add RPC result, reopens on failure and opens the management console after success.
- The group console now uses Russian filter commands and includes an asynchronous analytics panel.
- Analytics RPC is SECURITY DEFINER with a pinned search_path, requires auth.uid() to be the group creator/owner/admin, excludes E2E pending/required scopes, and returns member/message counts, 7-day activity, active warnings/mutes/bans, top participants and recent moderation actions. Transactional ACL test passed: owner allowed, ordinary member denied.

## Current repository files

- `src/application/zladen-group-console-controller.js`
- `src/app.js`
- `supabase/migrations/20261218083541_rim_zladen_russian_command_runtime.sql`
- `supabase/migrations/20261218084124_rim_zladen_plural_trigger_alias.sql`
- `supabase/migrations/20261218084224_rim_zladen_plural_trigger_alias.sql`
- `supabase/migrations/20261218084848_rim_zladen_russian_onboarding_copy.sql`
- `supabase/migrations/20261218085319_rim_zladen_russian_onboarding_copy.sql`
- `supabase/migrations/20261218085334_rim_zladen_group_analytics_rpc.sql`
- `supabase/migrations/20261218085853_rim_zladen_localize_buy_usage.sql`
- `tests/zladen-group-picker.test.js`
- `tests/zladen-russian-command-runtime.test.js`
- `tests/zladen-group-analytics.test.js`
- Updated `RIM_MODULE_MAP.json`, `CHANGELOG.md`, `docs/ZLADEN_ARCHITECTURE.md` and `docs/ZLADEN_FEATURE_MATRIX.md`.

## Explicitly not complete

- Group networks and a Zlydya-specific group catalog have no production data model yet.
- VIP entitlement/benefit rules have not been defined; the existing award catalog contains merit awards, not a VIP subscription model.
- Custom bot isolation code (isolated-vm/Docker) exists in the repository, but the runtime host is not deployed; do not claim user bots can run in production.
- Unreviewed game-content migrations remain in `supabase/archive/unapplied/`; they are not production features and must not be promoted without a separate safety/product review.
- Full production readiness of RIM is not implied by this Zlydya work.

## Verification result and next work

- GitHub Actions run 50262488276 passed on tested code commit 3394fe3bd9586b90575318a6606d535038752692: architecture/syntax, required browser smoke, 1,833/1,833 unit/regression tests, 6/6 Signal Relay tests and source package.
- Platform hardening run 50262488293 passed; Pages build/deployment run 50262486941 passed.
- RIM_MODULE_MAP latest_ci now records those results. Commit 3fa3cd5034dd1b11dafa4b1eabeae445cce77b1f is a metadata-only follow-up.
- Global production migration parity is 208/208; latest global version is 20261218113046. The Zlydya-specific migrations end at 20261218085853. A separate E2E activation-context RLS migration was added afterward. Do not use broad `db push`.
- Remaining product work: group networks, a Zlydya group catalog, VIP entitlement rules and deployment of the isolated custom-bot runtime host. These require their own product/security design; they are not represented as completed.

---

# Iteration 238 handoff — 2026-12-10

- Verified product/source commit: `d64bac980bb9d0d667428d39e9362ab02fb3f12d`; generated browser bundle commit: `fe03da95487870b1c190d09458a5787872a933d6`.
- Release `v4.1.8-iteration.238` published as `RIM_4.1.8_ITERATION_238.zip`; verify it with the accompanying `.sha256` sidecar.
- CI run 48386523601 passed: 1,379/1,379 unit/regression, 6/6 Relay integration, 3/3 Chromium smoke; architecture/syntax, browser/Cloudflare build and package stages passed. Pages deployment 48386516980 succeeded.
- Production migration parity: 170 applied / 170 local executable sources / 170 exact version matches. Do not run broad `supabase db push`.
- Production security snapshot: 166 public SECURITY DEFINER functions, 95 authenticated-executable, zero anon-executable, all pinned search_path; 93 authenticated-executable functions reference auth.uid(). Two catalog readers do not. 67 RLS-enabled tables without policies have zero anon/authenticated table grants. Remaining: 1 duplicate permissive policy group, 119 unindexed FK findings, 156 unused-index findings, 3 supabase_admin public default ACL records, and leaked-password protection disabled.
- Production E2E: 3 active primary devices, 0 secondary devices. One offline device has no currently valid EC signed/KEM last-resort public prekeys; its local private material can only be rotated when that device reconnects. 13 unexpired Relay envelopes, 7 undelivered (5 ciphertext, 2 prekey bundles); do not delete or inspect ciphertext. 19 historical optional peer-verification diagnostics from 2026-11-28 through 2026-12-08, none after Dec 8.
- Iteration 238 added startup/reconnect `rotatePreKeys()`, reconnect `syncToServer()`, SDK foreground/background relay lifecycle binding and bounded maintenance diagnostics. No DB or Edge Function changed. Secondary-device activation remains disabled until real device-link and Android acceptance.
- Next: verify offline-device reconnection and prekey refresh; perform controlled two-account online/offline/reconnect acceptance; complete real Android/browser multi-device acceptance; audit encrypted media paths. Do not fabricate keys server-side, force-revoke the offline device, clear retained envelopes, or enable secondary-device activation without acceptance.
- After E2E acceptance, continue financial servicing: current production has bank product-definition tables but no deposit contracts or loan contracts. Build servicing with transactional ledger entries, idempotent accrual/repayment, and explicit audit before production activation.

---

## Production migration parity re-audit — 2026-12-09

- Verified live Supabase migration history contains 162 entries.
- Corrected the RIN trigger-runtime source version to the production-applied version `20261208182236`; its executable SQL matches the stored production statement after comment/format normalization.
- Corrected bank directory source to preserve the immutable bank-owner role, matching the live `rim_bank_add_member` definition. The loan-rate column is independently NOT NULL.
- Added bank migration `20261209063034` to the production ledger. Ledger and executable migration files are now recorded as 162/162; broad db push remains blocked.
- Live SECURITY DEFINER catalog: 165 total, 95 authenticated-executable, zero anon-executable, all pinned search_path; 5/5 bank tables have RLS and 12/12 bank RPCs are authenticated-only.
- CI must pass after this reconciliation before considering the production ledger repair complete.

# MCP tool argument-contract hardening — 2026-12-09

- The base main source was release `4.1.8-iteration.236`, commit `b96935bab2d97377c917836019d0e66d068c1741`; this backend-only change does not alter the browser release marker.
- Added a shared JSON Schema validator for the MCP `tools/call` boundary. It rejects extra properties, missing required arguments, non-object inputs, type coercion, unsafe integers, out-of-range values and malformed UUIDs.
- Added Node regression tests and expanded the dedicated PostgreSQL 17/Deno workflow path filters.
- Production MCP migration is unchanged. The Edge Function deployment is pending successful CI; do not claim production hardening until the updated `rim-mcp` function is deployed and its ACTIVE version is confirmed.

# Iteration 203 — E2E relay wakeup isolation (2026-12-04)

- Replaced direct Postgres Changes subscription to `rim_e2e_relay_envelopes` with metadata-only wakeups from `rim_e2e_relay_wakeups`.
- Realtime payloads are never passed to the Signal SDK. They only trigger the authenticated Edge Function `pull`, which verifies the requesting device is active, registered and enabled.
- A wakeup arriving while a pull is already in flight sets a pending flag and forces a second pull after the current snapshot completes.
- Added regression coverage for wakeup-only subscription, wrong-device wakeups, delivery retry, duplicate wakeups and the in-flight race.
- The SQL migration must be applied only after the new bundle is deployed; it revokes authenticated SELECT on ciphertext envelopes and creates the wakeup table/triggers.
- E2E remains fail-closed (`protocolReady=false`). No claim of production E2E activation or Android acceptance.

## Iteration 202 — E2E local identity and prekey concurrency (2026-12-04)

- Fixed a cross-tab race in `RimE2EIdentityVault.getOrCreate`: the IndexedDB unique `userId` key plus `add()` is now the first-writer-wins arbiter. A losing tab reads and returns the persisted winner; it never overwrites it with a different private identity.
- Fixed one-time prekey consumption: read, removal and write now execute in one IndexedDB readwrite transaction. Overlapping transactions are serialized by IndexedDB, so a prekey can be returned only once.
- Fixed IndexedDB open lifecycle: failed/blocked open promises are cleared for retry; late success after `onblocked` closes the connection.
- Added `tests/e2e-identity-vault.test.js` for concurrent identity initialization and single-consumer prekey claims.
- CI passed: 856/856 unit/regression tests, 2/2 relay tests, 2/2 Chromium smoke tests, 413 JS syntax checks; Cloudflare build, public-output audit, ZIP integrity and release publication passed.
- No SQL or production Supabase changes; no Signal message format or relay payload changes.

## Iteration 201 — required browser smoke and manifest integrity (2026-12-03)

- Main build workflow is pinned to Ubuntu 24.04 (Playwright 1.56.1 cannot install Chromium dependencies on the Ubuntu 26.04 runner), installs pinned `@playwright/test@1.56.1` and Chromium, then runs `npm run test:e2e:required` after the Cloudflare build. Missing Playwright or failing smoke tests blocks packaging/release.
- Playwright is installed as CI-only tooling with `--no-save --package-lock=false`; product dependencies and lockfile remain unchanged.
- `scripts/check-project.mjs` now verifies package manifest/lockfile name, version and root dependency consistency and protects the exact Signal SDK 14.7.0 pin.
- Package, lockfile and module-map version metadata are synchronized to `4.1.8-iteration.201`.
- Added `docs/ENGINEERING_AUDIT_2026-12-03_ITERATION_201.md` and release notes.
- First CI attempt found the stale `Iteration 200` HTML marker; updated the marker and asset cache token to Iteration 201.
- The browser smoke then exposed a malformed HTTP(S)/blob URL regex in the inline Feed bootstrap. Fixed its escaping and changed the smoke assertion to report all uncaught page errors with stack traces.
- Added `scripts/check-inline-scripts.mjs` and `npm run check:inline-scripts`; the Node parser now checks inline classic scripts in index.html as part of both verify and release CI.
- Browser stack traces identified repeated voice-button `insertBefore` exceptions in `assets/js/core/rim-core-release.js`. The fallback now avoids duplicating the modular `#rimVoiceBtn` and inserts before the direct composer child containing the nested textarea. The modular VoiceMessageController uses the same safe-anchor rule; regression coverage is in `tests/voice-button-dom-anchor.test.js`. The initial browser-tool install also exposed Ubuntu 26.04 incompatibility, so the build runner is pinned to Ubuntu 24.04.
- No SQL, production Supabase state, Signal protocol, key material or ciphertext format was changed.
- CI result is pending until the Iteration 201 workflow finishes. Do not report browser tests as passed before inspecting that run.
- The 54 historical production-applied SQL versions without executable local sources remain a hard stop for `supabase db push`.
- Known E2E limits remain: voice audio, secret-channel attachments and local Signal-store encryption at rest.
- Browser smoke tests do not constitute real Android acceptance, production two-account E2E or load testing.

## Iteration 200 — feed account-isolation and stale-response hardening (2026-12-03)

- Fixed overlapping feed refreshes: only the newest response for the currently selected account and feed mode may update the shared cache or DOM.
- Feed reads capture the requesting user and stop after asynchronous query groups if the authenticated account changes. This prevents an old account's preference/read response from writing into the new account's local preference namespace.
- Optimistic local posts (remote flag not true) are retained only when their authorId matches the current account. Remote feed rows remain reusable as public read-model cache.
- Added tests/feed-render-race.test.js to protect request epoch, account/mode checks, cache write ordering, and optimistic-post ownership filtering.
- Production source changed in index.html; this is not a test-only patch.
- Verification run 47053551989 (RIM verification) completed SUCCESS. Architecture/syntax/unit tests, Signal relay round trips, and public-output privacy check all passed.
- Build run 47053552072 (RIM build and verification) completed SUCCESS. Dependency install, browser/Cloudflare build, architecture/syntax, full unit/regression suite, Signal relay integration, bundle publishing, source package, release publication, and artifact upload all passed.
- The first artifact was labeled Iteration 199 because version metadata had not yet been bumped. The follow-up build after the version metadata bump should publish Iteration 200.
- No live Android acceptance, two-account production browser test, or load test is claimed. The feed race fix is CI-verified but still needs device acceptance.

## Iteration 196 — first-login and create-flow rebuild (2026-11-30)

- AppBootstrapController single-flights concurrent initialize calls; runtime handles Supabase INITIAL_SESSION.
- One CommunityCreationService and community-creation-surface.js own group/channel creation UI. The floating menu has one community route; legacy newGroupChat and createChannel aliases open the same modal for compatibility.
- The shared form maps public/private/secret to existing GroupCommandService/ChannelCommandService atomic RPCs. Secret = private + p_e2e_enabled=true; existing SQL sets e2e_mode='required' transactionally.
- FeedPostCommandService is the only client-side feed_posts insert owner. Local-only fallback, inline sbCreateFeedPost/media writer, channel cross-post checkbox and to-feed action removed. Draft/cache reads remain.
- No SQL migration added. Do not remove historical cross-post migration or edit applied migration history.
- Full GitHub Actions verification/build must pass before calling this released. No local browser or production two-account E2E is claimed.
- Detailed audit: docs/ENGINEERING_AUDIT_2026-11-30_ITERATION_196.md.

# RIM Iteration 195 — post-release engineering handoff

Date: 2026-11-29  
Package: `4.1.8-iteration.196`  
Branch: `main`  
Iteration 186 merge: `510a55a290106e53cd8c3ed47b8ba10316d7441c`

## Iteration 195 — profile data validation

- Production migration `20261130053932_rim_iteration_195_profile_data_constraints` adds validated database constraints: `bio` is limited to 500 characters and `name_color` must be a six-digit hex color.
- The existing database constraint limits `display_name` to 40 characters; the UI previously allowed 48. Updated client validation and error text to match the actual database contract.
- Invalid colors and overlong display names are rejected before any database write. Added three regression tests across the profile controller and SQL migration.
- Verified both production constraints are validated (`convalidated=true`).

## Iteration 193 — enforce online visibility in PostgreSQL

- Found that `OwnPresenceController` continued updating `profiles.last_seen_at` even after `show_online=false`. The client UI hid the status, but the timestamp remained readable through the authenticated `profiles` SELECT policy.
- Applied migration `20261130053215_rim_iteration_193_presence_privacy_enforcement`: a SECURITY INVOKER trigger clears `last_seen_at` whenever `show_online=false`, including subsequent heartbeat updates.
- Verified with a transactional production smoke test: forcing `show_online=false` and setting `last_seen_at=now()` returned `last_seen_at=NULL`; the transaction was rolled back. Current aggregate check: zero opted-out profiles with a non-null timestamp.

## Iteration 194 — restrict profile column privileges

- Production `public.profiles` granted broad table privileges to `anon` and `authenticated`. RLS constrained rows, but authenticated users could still update protected columns in their own row, including `member_number` and `created_at`.
- Applied migration `20261130053545_rim_iteration_194_profile_column_privileges`: revoked broad grants; retained authenticated SELECT; granted INSERT only on `id, username, display_name`; granted UPDATE only on user-editable profile/presence columns; added an own-row INSERT policy for the profile bootstrap fallback.
- Verified live privileges: authenticated cannot update `id`, `member_number`, or `created_at`, nor insert an explicit `member_number`; it can update `username` and `show_online`. Anonymous SELECT is denied.
- Auth signup's SECURITY DEFINER profile trigger remains unaffected.

## Iteration 192 security hardening — 2026-11-30

- Live RLS review found a permissive-policy OR bypass on `public.user_reports`: legacy `reports_create_own` allowed self-target reports even though `user_reports_insert_own` explicitly forbade them.
- Dropped only the weaker legacy policy with production migration `20261130052235_rim_iteration_192_user_report_self_target_guard`. Verified the effective INSERT policy now requires `reporter_id = auth.uid()` and `reported_user_id IS NULL OR reported_user_id <> auth.uid()`.
- Supabase Advisor multiple-permissive-policy findings decreased from 39 to 38.
- Added a regression test that protects the migration from accidentally dropping the strict policy.
- Latest CI: 835 unit/regression tests passed, 0 failed; 2 relay integration tests passed. Pages deployment and source package succeeded.


## Iteration 191 post-release hardening — 2026-11-30

- Feed pagination now signs media URLs for older pages, keeps the database cursor separate from merged local E2E history, and scopes pending loads to the exact channel/request epoch.
- Switching channels releases the old pagination lock immediately; a late response from the previous channel cannot append posts, reactions, votes, or profile data to the new feed.
- Added regression coverage for older-page signed media and stale pagination during channel switches.
- `check-project.mjs` now validates unique 14-digit migration versions and resolves every SQL fixture path referenced by tests before the test runner starts.
- Production RLS policies on `profile_private_details` and two `conversations` policies now wrap `auth.uid()` in `(select auth.uid())`. Supabase Advisor InitPlan warnings decreased from 3 to 0.
- Production migration `20261130050850_rim_iteration_191_rls_initplan_optimization` was applied and verified.
- Compared production's 127-migration ledger with the repository: 73 local migration files, all 73 exact version matches, and 54 applied historical versions without local SQL source. Duplicate and unregistered local migration versions are both zero. Four ambiguous SQL snapshots were moved out of the executable migration directory into `supabase/archive/unmapped/`; two non-deployable snapshots remain in `supabase/archive/unapplied/`. **Do not run `supabase db push` until the 54 missing historical SQL sources are recovered and schema equivalence is verified.**
- Security/performance Advisor findings still requiring triage: 67 authenticated-callable SECURITY DEFINER functions (preliminary actor-guard scan found no obvious omissions), 53 RLS-enabled tables with no policies (internal/deny-by-default), leaked-password protection disabled, 97 unindexed foreign keys, 143 currently unused indexes, and 39 multiple-permissive-policy cases.
- Final GitHub Actions verification: 834 unit/regression tests passed, 0 failed; 2 relay integration tests passed; SDK/browser-store checks, architecture, syntax, Cloudflare build, and public-output boundary checks passed. Playwright/browser E2E was skipped because the runner lacks `@playwright/test`; this is not a browser-test pass.
- GitHub Pages deployment and full source packaging succeeded. Main verified commit: `968908a6806519a5276216e4a5bebfa3e45fc613`.
- Updated archive SHA-256: `55a3b78fc16de30e6f924d1d34be8b74f046dc6d50214f01ebd65f84f5caf41b`.

## What changed in Iteration 189

1. Voice message flow: stop, preview, send and cancel are separate. A recording is pinned to the account/chat active at start.
9. Post-release hardening: local AES-GCM content-key creation uses IndexedDB add() so tabs cannot overwrite one another's key; voice uploads require an explicit E2E scope result and fail closed when policy cannot be checked.
10. Local E2E database-open failures now clear the failed connection/key promises; a blocked request that later succeeds closes its late connection instead of leaking an untracked handle.
11. Added a blocked-open regression test that confirms late connections are closed and the store can retry successfully.
2. Group/channel creation: stable modal-root submit delegation; secret modes create private scopes with `e2e_mode=required` in one RPC transaction.
3. Iteration 190 migration preserves the previous group/channel RPC signatures for cached clients.
4. Feed publication moved to `src/application/feed-post-command-service.js` and `src/composition/feed-surface.js`; the existing composer button delegates to the new service.
5. Direct-chat peer avatar/title opens profile. Profile retains separate secret-chat action.
6. Signal transport readiness is separate from identity verification; active registered devices can use prekey-encrypted relay mailbox delivery while recipients are offline.
7. App shell waits for profile/conversation hydration; old compatibility shell no longer flashes before the modular read models. Removed delayed duplicate binding and 1.5s channel-chip polling.
8. Supabase migrations `20261129182110`, `20261129183535`, and `20261130050850` are applied to project `xxvcsaomkyknudoaixbs`.

## Verification status

- 840 unit/regression tests passed; 0 failed.
- 2 Signal relay integration tests passed; 0 failed.
- Build, syntax, architecture and Pages deployment passed.
- Current release version in package files: `4.1.8-iteration.189`.

## Remaining work / important limits

- Voice audio still is not Signal-encrypted; the current code blocks voice sends in E2E-required chats rather than downgrading to plaintext.
- Secret-channel media is not yet supported by the E2E fan-out path.
- Every participant must register a compatible Signal device before encrypted delivery; missing devices fail closed.
- Peer identity verification is separate from transport encryption.
- Local Signal message-store encryption at rest remains incomplete.
- QAuth and Cloudflare R2 are not implemented yet.
- Do not claim that all E2E requirements are complete until the local-store at-rest protection and audio/media paths are addressed.

## What changed in Iteration 187

1. `src/core/event-bus.js`
   - Maintains synchronous dispatch and never awaits subscribers.
   - Observes Promise/thenable rejections and routes them to the configured error reporter.
   - Removes once-listeners before invocation to protect against re-entrant emit.
   - Makes unsubscribe idempotent and prevents an old unsubscribe closure from deleting a newly created listener bucket.
   - `clear(type)` and `dispose()` detach AbortSignal listeners.

2. `tests/core-hardening.test.js`
   - Adds coverage for asynchronous subscriber rejection.
   - Adds re-entrant once-listener coverage.
   - Adds stale unsubscribe / bucket recreation coverage.

3. `scripts/build-cloudflare.mjs`
   - A missing locked esbuild dependency is now a hard error.
   - The build no longer silently succeeds with a source-only fallback or old generated browser bundle.

4. `scripts/run-e2e.mjs` and `package.json`
   - Optional local invocation reports an explicit SKIP if Playwright is absent.
   - `npm run test:e2e:required` / `--required` turns missing Playwright into a hard failure.
   - Do not describe a SKIP as a successful browser test.

5. `tests/cloudflare-build.test.js`
   - Adds a static regression test for fail-closed bundling.

6. `src/infrastructure/supabase/conversation-repository.js`
   - `listForUser` paginates conversation memberships, channel memberships and owned channels in bounded pages.
   - Each paged query uses a stable order key to reduce duplicates/skips when membership rows change during loading.
   - Added tests for multi-page membership lists and query failure handling.

## Iteration 186 already in main

- Composer draft isolation on conversation switch.
- Delegated create-menu and feed compose/publish event handling.
- Android visualViewport height/offset tracking and cleanup.
- IndexedDB-first local music import, persistent-storage request and status feedback.
- GitHub Actions build and GitHub Pages deployment completed successfully for merge commit `510a55a290106e53cd8c3ed47b8ba10316d7441c`.

## Verification rules

- Iteration 187 GitHub Actions: 783/783 unit/regression tests passed; relay adapter tests 2/2; architecture/syntax checks, SDK import/browser-store checks, Cloudflare build and ZIP integrity passed.
- GitHub Pages deployment completed successfully for the generated-bundle commit.
- Check the latest Actions run for the final commit, not an earlier commit from the same iteration.
- Unit tests and build checks are distinct from Android device acceptance.
- In-memory relay tests do not prove production Supabase delivery between two real accounts.
- Playwright SKIP means no browser E2E ran.
- Cloudflare build must produce a fresh bundle; missing esbuild must not be bypassed.

## Remaining high-priority work

1. Trace the create-post/group/channel action path on Android from click through Supabase RPC and UI refresh. User's central complaint is a button that does not react; do not make unrelated visual tweaks until the event path is proven.
2. Confirm composer isolation and keyboard behavior on Android.
3. Inspect date-of-birth read visibility and RLS.
4. Add public-group discovery, avatars, search history and navigation to user/channel/group.
5. Extend bounded deterministic pagination to message history and channel-feed reads; conversation and channel membership lists are already paginated.
5. Add LiteWriter chapter/section navigation while preserving the existing editor.
6. Add cached offline chat read-only support; preserve E2E security boundaries.
7. Add music playlists, repeat/next queue and then background playback.
8. Finish voice-message upload/delivery, playback speed and transcription.
9. Design QAuth as RIM OAuth 2.1/OIDC with PKCE, scopes, rotating refresh tokens, revocation and audit. Cloudflare R2 is a separate storage adapter; credentials stay in Worker secrets.
10. Continue architecture work: paginated repository reads, feed-controller decomposition, explicit typed RPC contracts, reduced global coupling.

## Important implementation constraints

- No changes to Signal SDK 14.7.0, key material, relay protocol or E2E scope policy in Iteration 187.
- No SQL migrations or Edge Function changes in Iteration 187.
- Do not replace root `package-lock.json` with the temporary bootstrap lockfile.
- If local npm access fails with EAI_AGAIN, use the existing GitHub Actions SDK bootstrap artifact; do not retry registry downloads indefinitely.
- Do not claim local IndexedDB survives deliberate browser data deletion or app removal.
- A service worker cannot guarantee continuous audio after the browser process is terminated.


## Iteration — 2026-12-18: custom bot runtime delivery hardening

- Added `20261218113046_rim_bot_runtime_delivery_hardening.sql`: durable update attempts, availability time, lease owner/expiry, bounded error text and dead-letter timestamp.
- Added service-role-only `rim_bot_claim_updates` and `rim_bot_finish_update` RPCs. Claiming uses `FOR UPDATE SKIP LOCKED`; retries use exponential backoff and dead-letter after five failures.
- Hardened `rim_bot_send_message` and `private.rim_capture_bot_message` so bots cannot send into or receive captured message payloads from E2E pending/required or secret conversations.
- Reworked `bot-runtime/server.mjs`: fair keyset rotation, unique instance identity, per-bot runtime lease, queue claim/ack, payload and source size limits, command validation, per-bot error isolation, stale-isolate cleanup and graceful shutdown.
- Added `bot-runtime/worker-utils.mjs`, `bot-runtime/.env.example`, unit tests and PostgreSQL integration tests.
- The custom runtime host remains undeployed. Do not claim user-authored bots are running in production until a dedicated host is provisioned and health/queue recovery are verified.


## Verification — 2026-12-18

- Main commit: `8dc8456f8f80cb9254d649cc2c590df53afddb81`.
- CI: 1,838/1,838 unit/regression tests, 6/6 Signal Relay integration tests, required browser smoke, architecture/syntax and Cloudflare build passed. Platform hardening, security SQL integration and Pages deployment passed on the same commit.
- Production migration parity: 208/208; latest version `20261218113046`. Broad `db push` remains disabled.
- Production reply-parent transaction smoke: eight safe command-response prefixes correctly attach to their source messages; test rows were rolled back.
- Custom bot runtime production snapshot: one active bot, 19 pending updates, zero running runtime rows and zero dead-lettered updates. The dedicated runtime host is not deployed; the queue will not drain until it is provisioned.
- Cross-group network automation was not retained in this cycle. Work remained focused on runtime reliability, privacy boundaries, reply threading and verification.
