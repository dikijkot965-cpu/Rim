## Community creation TypeScript migration and route hardening — 2027-01-02

- PR #326 merged as `1dc44104e0b1d657caa9fa654d4889bff81b6480`. `src/composition/community-creation-surface.ts` is now the authoritative source; its generated JavaScript runtime is registered and parity-checked.
- Browser, DOM, profile lookup, lifecycle, container, logger, group-command and channel-command boundaries are typed. Existing group/channel creation behavior, E2E-required secret visibility and command ownership are preserved.
- Directory and secret-chat navigation callbacks now handle missing handlers, synchronous throws and rejected promises with diagnostics and user-visible fallback messages.
- CI passed: TypeScript/runtime parity; 2,692/2,692 unit/regression tests; 6/6 Signal Relay tests; browser smoke; Cloudflare asset build; isolated bot-runtime image build/smoke; platform hardening; PostgreSQL 17 message-integrity, SECURITY DEFINER and RLS integration tests.
- No database schema migration, production data mutation or production deployment was performed by this change.

## Chat audience ownership and pinned-message removal — 2027-01-02

- PR #323 moved `chat-audience` global entrypoints to `bindOwnedGlobal` leases. `openChatInfo`, `addGroupMember`, `openPinnedMessages`, `pinMessage`, `unpinMessage` and `__RIM_PINNED_MESSAGES_OWNED` now restore their previous values when the composition lifecycle is disposed.
- The active conversation is obtained from the injected state getter; `window.activeConversation` remains only a compatibility fallback.
- Added a real `unpinMessage` route. The delete is scoped by current user ID, conversation ID and message ID. `PinnedMessagesController` awaits the persistence callback before reopening the modal; older embedders retain the legacy window-hook fallback.
- `chat-audience.ts` and `pinned-messages-controller.ts` are authoritative TypeScript sources; their JavaScript browser-runtime files are generated and parity-checked.
- CI passed: TypeScript/runtime parity; 2,687/2,687 unit/regression tests; 6/6 Signal Relay tests; browser smoke; Cloudflare build; isolated bot-runtime image build/smoke; PostgreSQL 17 migration/security and financial-ledger workflows.
- No database schema migration or production data mutation was performed by this change. The new unpin operation uses the existing `message_pins` table and authenticated client path.

## Message composition TypeScript migration — 2027-01-02

- PR #319 moved message-timeline rendering, conversation navigation and mark-read operations behind explicit composition ports. Legacy window callbacks remain only as bounded compatibility fallbacks.
- PR #321 made `src/composition/message-timeline-surface.ts` the authoritative typed source and registered the generated `.js` runtime pair. The surface exposes typed repository, E2E store, storage, lifecycle, rendering, navigation and read-state boundaries.
- PR #322 migrated `src/composition/message-commands-surface.ts` to the same TypeScript-source/generated-JavaScript model. The dependency boundary now describes message repository, storage, E2E runtime, lifecycle, browser globals, queue/outbox, reply and forwarding integrations.
- Existing send, retry, encryption, persistence and authorization behavior was preserved; this work changes composition ownership and typing rather than message policy.
- CI passed: TypeScript compiler and generated-runtime parity; 2,686/2,686 unit/regression tests; 6/6 Signal Relay integration tests; required browser smoke; Cloudflare asset build; isolated bot-runtime image build/smoke; PostgreSQL 17 migration/security regression workflows.
- No database migration or production data was changed. The PR validation build did not deploy production.

## Message integrity hardening — 2026-12-30

- Message-integrity migration `20261230101843_rim_chat_message_soft_delete_and_immutable_fields` is applied to production and aligned with its exact Supabase migration version; PR #285 is merged.
- Media-send queue and E2E readiness fixes are merged in PRs #283 and #284. CI passed the full regression suite, PostgreSQL 17 message-integrity integration, browser smoke tests, Signal Relay tests, Cloudflare build, and isolated bot-runtime image smoke test.
- Follow-up migration `20261230123407_rim_revoke_public_chat_trigger_function_execute` is applied to production after PR #288 passed CI. Live catalog checks confirm anon and authenticated cannot execute either SECURITY DEFINER trigger function directly, while both database triggers remain attached. Supabase Security Advisor no longer reports anon-executable SECURITY DEFINER functions; 126 authenticated-executable functions remain a separate per-function review queue.
- PR #290 consolidated overlapping admin notification SELECT policies; migration `20261230125741_rim_admin_notification_policy_consolidation` is applied to production. Live catalog now has one authenticated SELECT policy per table and the performance advisor no longer reports either table under `multiple_permissive_policies`.
- Audit-hardening migration `20270101090000_rim_chat_tombstone_constraint_and_media_namespace` is pending; it has not been applied to production. Broad `supabase db push` remains blocked. Do not apply the Telegram bridge, channel analytics or audit-hardening migrations as a batch.
- The implementation includes per-item outbox persistence, typed timeout retry, per-conversation FIFO sends, Realtime tombstones, paginated catch-up, restricted message mutation grants, server timestamps, forwarding provenance validation, server-side throttling, and fail-closed E2E readiness.

## Production migration reconciliation — 2026-12-30

- Live Supabase `schema_migrations`: **227 applied migrations**.
- Repository `supabase/migrations`: **230 versioned SQL sources** (228 applied, 2 explicitly pending).
- Applied-version parity: **228/228**; missing applied sources: **0**; pending local migrations: **2** (Telegram bridge and channel analytics).
- Read-only production checks confirmed `user_settings.theme_preference`, `rim_admin_notification_campaigns`, `rim_admin_notification_deliveries`, and `rim_claim_login_notification_campaigns` exist.
- The theme-preference and admin-campaign migrations are now recorded under their actual applied production versions: `20261219143743` and `20261219143747`.
- Security audit lab migration `20261219191823_rim_security_audit_lab_and_e2e_lab_events` is applied and recorded. It adds a service-role-only read-only PostgreSQL posture RPC, a superadmin-only saved audit history table, and durable E2E live-lab event types.
- First production security posture snapshot saved as `47c11a63-d097-410d-b48b-7992f1208934`: 9 checks, 6 pass, 3 warnings, 0 errors. All 212 public tables have RLS; no anon-executable SECURITY DEFINER functions or unpinned SECURITY DEFINER search paths were found.
- `20261220003600_rim_telegram_channel_bridge_bidirectional.sql` is pending and has not been applied to production; it belongs to the Telegram bridge workstream.
- `20261227183000_rim_channel_daily_analytics_v1.sql` is pending and has not been applied to production; it creates RLS-protected view events and daily aggregates for channel-owner analytics. Historical reactions are not backfilled because the new timestamp cannot reconstruct their original event date.
- `20270101090000_rim_chat_tombstone_constraint_and_media_namespace.sql` is pending and has not been applied to production; it permits deleted-message tombstones through the legacy non-empty constraint and scopes chat-media reads to sender/conversation paths.
- `20261220053400_rim_channel_comment_replies.sql` is applied to production; the reply column, same-post/cycle guard and partial index were verified.
- `20261220091424_rim_zladen_instruction_reply_order.sql` is applied to production: exact «Злыдя инструкция» command, source-message threading and reply timestamp ordering are active.
- `20261220091432_rim_conversation_activity_monotonic.sql` is applied to production: out-of-order queued/imported messages cannot move chat-list activity backwards; stale/null watermarks were backfilled.
- `20261220112534_rim_profile_realtime_publication.sql` is applied to production; the latest live migration is now `20261230125741_rim_admin_notification_policy_consolidation` (228 applied versions total).
- `db_push_allowed=false` remains in force. A broad push is still blocked pending full live-schema diff, local migration replay, and function/RLS/policy equivalence checks.

## Group directory least-privilege correction — 2026-12-18

- Production migration `20261218194317_rim_public_group_directory_read_rpc` adds `rim_group_directory_list`, a SECURITY DEFINER projection that returns only public group ID, title, description, avatar path, creation time and the caller's membership bit.
- The client repository now calls this RPC and does not SELECT from either table. Authenticated has no SELECT on `conversations`; `conversation_members` retains its pre-existing authenticated SELECT grant under RLS policy `Members can view conversation members`, whose predicate is `is_conversation_member(conversation_id)`. That policy was not changed and the catalogue does not query the table directly. No new table grants were added. Live checks confirmed anon EXECUTE=false and authenticated EXECUTE=true.
- The RPC filters private, secret and pending/required E2E groups, requires `auth.uid()`, bounds search length, page size and offset, and pins an empty search_path.
- Production migration parity: 214 applied / 214 local SQL sources / 214 exact matches. `db_push_allowed=false`.

## Group discovery continuation — 2026-12-18

- Added `GroupDirectoryRepository` and `GroupDirectoryController` to RIM. The catalogue searches public groups by title/description, shows signed avatar previews, and distinguishes already-joined groups from joinable groups.
- The creation modal now links to the catalogue. Joining calls the existing `GroupCommandService.joinPublic` → `rim_group_join_public` RPC; no client-side membership insert was added.
- The repository filters private, secret and pending/required E2E rows defensively; production RLS remains authoritative. Tests cover filtering, membership lookup, avatar signing, HTML escaping, search, join/open actions and stale async responses.
- This is the first catalogue slice, not the full community platform: categories, geography, recommendation ranking and cross-group networks remain open.

## Security continuation — public group discovery privacy — 2026-12-18

- Applied production migration `20261218193024_rim_public_group_secret_scope_guard`. The active `conversations_read_access` policy now allows public discovery only for non-private, non-secret groups outside pending/required E2E; existing members and creators retain their access.
- Hardened `rim_group_join_public` with an independent secret/E2E check under row lock; group-ban enforcement and idempotent membership insertion remain intact. Catalog checks confirm anon EXECUTE=false and authenticated EXECUTE=true.
- Production currently has no public secret groups and no public pending/required E2E groups. This was a preventive boundary correction, not evidence of an existing exposed secret group.
- Migration ledger parity: 214/214/214; broad db push remains blocked.

- Custom bot runtime delivery reliability: the isolated runtime now tracks asynchronous `sendMessage` and `setMyCommands` bridge calls and waits for outstanding calls before acknowledging a queue update. Regression tests cover nested bridge calls and rejection propagation. This remains source-level only until the dedicated runtime host is provisioned; production currently has queued updates awaiting that host.
## Engineering continuation — 2026-12-18

- RIM Bot Runtime source hardening on `main`: SIGINT/SIGTERM and authenticated `/admin/stop` now stop new polling, drain HTTP intake, wait up to 10 seconds for the active queue tick (after a 5-second HTTP drain), and dispose isolates. Timed-out updates remain recoverable by the 90-second lease.
- Bot scheduling no longer combines the last and first pages in one poll. A short final page resets the cursor; the next tick starts from the first page. Unit coverage verifies the cursor boundary and duplicate-free rotation.
- Root `npm run verify` now includes `npm run check:bot-runtime`, which syntax-checks `bot-runtime/server.mjs`.
- Zlydia E2E scope hardening migration `20261218153228` and install-scoped statistics migration `20261218154535` are both applied and present in the executable migration set. PostgreSQL 17 integration exercised protected scopes and verified that ordinary-group statistics are collected only when Zlydia is installed.
- Production Supabase migration history now reports 215 applied migrations; latest version is `20261219191823_rim_security_audit_lab_and_e2e_lab_events`. The active `conversations_read_access` policy now excludes secret and pending/required E2E groups from public discovery, while preserving member/creator access. The public-join RPC independently checks the same privacy boundary and group bans. The custom bot runtime host is still not provisioned.
- Final verification on application commit `36cc08514868a9b63e48ed4376c6ac30e2d6187b`: full build run 3462 passed (1,865/1,865 unit/regression, 6/6 Signal Relay, browser smoke 3/3, architecture/syntax checks, Cloudflare build/package, Docker image build and container smoke tests). Platform-hardening run 775 passed; security SQL integration run 698 passed all 28 steps; Pages deployment run 3033 succeeded. Release publishing was skipped, as expected for a non-release commit. The Docker smoke test initially caught a missing `worker-utils.mjs` copy in the runtime image; the Dockerfile was corrected and the rerun passed.

## Security review — 2026-12-18

- Live PostgreSQL catalog (2026-12-18): 192 public SECURITY DEFINER functions; 105 are executable by authenticated, zero by anon; all 192 have explicit search_path; 103 authenticated-executable functions reference auth.uid(); two do not (read-only bank/market catalogue functions); zero contain the scanned dynamic EXECUTE marker. The 105 authenticated-executable functions remain a semantic authorization review queue, not confirmed vulnerabilities. Current inventory: `docs/security/PRODUCTION_SECURITY_FUNCTION_INVENTORY_2026-12-18.md`.
- Supabase advisor reports 90 RLS-enabled relations without policies: 73 in public, 2 in private and 15 in rim_private. Direct privilege checks confirm zero anon/authenticated SELECT, INSERT, UPDATE or DELETE grants on those 90 relations; the earlier 16-relation discrepancy is reconciled. Internal storage-schema tables are a separate platform-managed scope and were not modified.

- The duplicate permissive SELECT policies on `public.rim_e2e_diagnostics` have been consolidated in production migration `20261217122905`; live catalog now shows one self-or-superadmin SELECT policy, and the Supabase performance advisor reports zero multiple-permissive-policy warnings. Leaked-password protection remains disabled; one extension-in-public warning and three Supabase-admin default ACL ownership records remain for supported platform-level remediation.

## Current production state — 2026-12-18

- Zlydya engineering batch on `main`: owner profile editor is exposed from Settings with avatar preview; the Russian-first command runtime, moderation aliases, automatic reply-parent trigger, onboarding copy and group-analytics RPC are deployed under production migrations `20261218083541`, `20261218084124`, `20261218084224`, `20261218085319` and `20261218085334`. The analytics RPC is owner/admin-only and rejects pending/required E2E and secret groups. Separate profile/owner-navigation SQL remains under `supabase/archive/unapplied/` pending isolated validation and explicit deployment.
- Read-only Supabase migration-history verification confirmed production migrations `20261218085319_rim_zladen_russian_onboarding_copy` and `20261218085334_rim_zladen_group_analytics_rpc` are applied. The production ledger and module map were reconciled to 215 applied migrations / 215 local SQL sources / 215 exact matches. `db_push_allowed` remains false pending the separate live-schema replay and equivalence gate.

- Telegram private bot: `telegram-channel-bridge` v15 is ACTIVE; `telegram-auth` v12. Private-chat image transport (JPG/PNG/WEBP/GIF, max 5 MiB) is implemented in source and its production migration 20261217123559 is applied. Edge Function v15 is deployed and ACTIVE; live linked-user acceptance remains outstanding. Video/audio/arbitrary documents and edit/delete synchronization remain unsupported. the latest five dispatch calls returned HTTP 200 with sent=0/failed=0. Production has zero active bot links and zero channel mappings, so linked-user acceptance remains outstanding.



- Custom user-bot runtime delivery: production migration `20261218113046` is applied. Queue claims are leased, retries are bounded, and dead-lettering occurs after five failed attempts. Read-only production snapshot (2026-12-30): 1 active custom bot, 24 unconsumed message updates, 0 active leases, 0 dead-lettered updates, and 0 runtime-state rows. The dedicated runtime host is not provisioned, so queued updates are not currently being processed; see `docs/BOT_RUNTIME_OPERATIONS.md` for the verified snapshot and recovery procedure.
- Supabase Security Advisor exposed two SECURITY DEFINER trigger functions as callable by anon/authenticated. A follow-up migration revokes direct API EXECUTE while retaining trigger execution; PostgreSQL 17 integration checks both denied RPC grants and successful message-trigger behavior.
- Production migration ledger: 230 applied production migrations; 234 local SQL sources; 230 exact version matches; 4 pending migrations; db push blocked.
- Production migration `20261220112534_rim_profile_realtime_publication` is applied and verified in `supabase_realtime`; only public `profiles` rows are published. The ledger and module map are reconciled.
- Pending local migrations: 5 (`20261220003600` bidirectional Telegram channel bridge; `20261227183000` channel daily analytics; `20270101090000` chat tombstone/media namespace hardening; `20270101110000` server-authoritative presence; `20270101130000` group-member block-consent enforcement). They are not applied to production; each remains subject to isolated replay and production schema-equivalence review.
- Conversation-list startup no longer waits for preview hydration; the repository sorts by persisted activity and the client projection rejects stale timestamp regressions. Isolated PostgreSQL integration coverage now exercises the pending migration set; production remains unchanged until those checks and equivalence review complete.
- Zlydya Russian-first command runtime and reply-parent trigger: production migrations `20261218083541`, `20261218084124` and `20261218084224` are applied; production transaction smoke verified reply-parent attachment for eight safe command-response prefixes. Secret conversations are now explicitly blocked in the group console.
- Latest applied production migration: `20261219191823_rim_security_audit_lab_and_e2e_lab_events`; `db_push_allowed=false`.
- E2E production backend: `rim-e2e-device-link` v3 and `rim-e2e-relay` v4 are ACTIVE with `verify_jwt=true`; both deployed entrypoints match `main` byte-for-byte. The primary-device approval-key migration is applied and the approval-key columns are present. Real two-account/device acceptance remains outstanding.
- Legacy E2E device-directory hardening: production migration `20261217200146` revoked direct INSERT/UPDATE/DELETE from `PUBLIC`, `anon` and `authenticated` on `rim_e2e_devices`, signed/one-time prekeys and key-change events. Authenticated SELECT and service-role DML remain; live privilege checks confirm the intended grants. The active runtime uses the authenticated `rim-e2e-relay` Edge Function and `rim_e2e_relay_*` tables; the legacy direct-write repository is not wired into `src/app.js`.
- Latest full build/verification run `50293610830` passed on application-source commit `986eac390abf203edacdc7e7de6b711c64ffb03f`: 1,846/1,846 unit/regression tests, 6/6 Signal Relay integration tests, required browser smoke (3/3), architecture/project checks (172 mapped modules), syntax checks (630 JS files), inline-script validation and Cloudflare build passed. Current `main` HEAD `9216c7d07d48da0209fafb773c47b9c372679dbb` differs from that tested commit only in two Markdown documentation files. Latest separately verified platform-hardening/security-SQL runs remain `50287803505` / `50287803449` on ancestor `8dc8456`; Android physical-device/emulator acceptance remains unverified.
- Music API container verification is not a content-rights approval. Only official playback and provider-authorized downloads may ship; unauthorized extraction or copying of protected catalog audio is not accepted for production.
- `pg_net` remains installed in `public`; the live `net` schema grants USAGE and EXECUTE on 12 functions to `anon`/`authenticated` via a Supabase-managed event trigger. Data API schema exposure was not verified; grants were not changed.
- RIM's financial ledger currently appears to represent internal virtual assets. Do not present it as a real bank/broker or enable real-money deposits, withdrawals or securities services until qualified legal, regulatory, consumer-protection and age-control review is complete.
- RIN message revisions use production transaction RPC `rim_rin_mutate_message_version`, which serializes edits/restores by locking the owning message row; its EXECUTE grant is restricted to `service_role`.
- `rim-rin` Edge Function is ACTIVE v17; deployed `index.ts` and `feedback.js` match the current `main` source byte-for-byte; shared-chat analysis now requires unanimous read consent and background capture requires unanimous background-read consent.
- RIN shared conversations require every human participant to enable read consent before on-demand analysis. Background capture additionally requires every participant to enable background-read consent; the function rechecks consent after reading/upserting and purges the conversation-wide cache on revocation. Secret and E2E conversations remain excluded.

## Current financial production state — 2026-12-13

- Production target: `xxvcsaomkyknudoaixbs`, PostgreSQL 17.11.
- Migration parity: 183 applied / 183 repository SQL sources / 183 exact matches; `db_push_allowed=false`.
- Financial domain: 28 guarded finance/bank/exchange RPCs; private ledger and banking schema are deployed.
- Live usage remains minimal: 2 currencies, 2 accounts, 0 posted transactions, 0 journal entries, 0 holds, 1 bank, 1 deposit product, no loan products or exchange orders/trades.
- Finance workspaces in Tools are split into Wallet, Currencies, Emission, Banks and Exchanges. A manual deposit/withdrawal request queue is now deployed; it does not process payments automatically. RCB and financial analytics remain explicitly unavailable.
- External payment rails and automatic settlement are not implemented. Manual cash-request review is available; actual transfers remain an administrator-controlled external process. Full card PAN/CVV/PIN storage is prohibited.
- Read-only security audit found 0 critical Supabase advisor findings. The broader warning inventory is documented in `supabase/audits/FINANCIAL_PRODUCTION_AUDIT_2026-12-10.md`.
- Finance FK index candidates are staged only; no production DB changes were made.

## Financial recipient identity — 2026-12-10

- PR #83 was merged into main as commit 96429064e0b5794a01f0c3f58db2c988578154cb.
- A typed @username is normalized and resolved through the authenticated profile repository; the immutable auth UUID is retained through explicit confirmation and passed to the existing transfer RPC.
- Confirmation displays the resolved profile and UUID. Username changes after resolution cannot redirect the submitted transfer. Direct UUID input remains supported; invalid, missing, mismatched or malformed identities fail closed.
- PR validation passed: RIM platform hardening verification, RIM build and verification, and RIM non-E2E security regression. Post-merge platform hardening passed; post-merge full build/verification is still running as of this status update.
- No financial schema, external payment rail, E2E code or RIN code was changed by this PR.

## Financial economy implementation boundary — 2026-12-10

- Production has a closed-loop virtual-currency ledger with append-only double-entry journal entries, idempotent transfers, account holds, internal currency issuance, account-scoped history, currency catalogue and private-currency limit-order execution.
- The wallet UI explicitly identifies its units as internal and states that real payments are not available. There are no deposit or withdrawal request flows, payment-provider integrations, external settlement or reconciliation.
- Bank creation, staff roles and deposit/loan product catalogues exist. Deposit and loan calculators are projections only; there are no persisted customer contracts, scheduled accrual jobs, loan origination, disbursement, repayment or bank-level financial statements.
- The private-currency order book is not the Perm securities exchange. No securities custody/settlement, issuer share registry, bonds, RCB monetary-policy engine, username marketplace, channel dividends or advertising marketplace were found in the implemented finance surface.
- Treat these as implementation gaps, not completed features. No external cash backing or guaranteed RUB/LUNA conversion is implied by internal supply or quotes.

## Platform hardening — 2026-12-10

- Production migration 20261210135537_rim_non_e2e_definer_search_path_hardening applied. Fifteen eligible non-E2E/non-financial/non-RIN SECURITY DEFINER functions now place pg_temp last in search_path; no function body, grants, or authorization behavior changed.
- Production migration 20261210135542_rim_non_e2e_fk_index_coverage applied. Supporting indexes were added for 87 eligible foreign keys. Catalog verification reports zero remaining unindexed foreign keys in the remediation scope; 16 remaining findings belong to explicitly excluded E2E, financial, RIN/MCP, wallet or ledger areas.
- Production catalog verification: 202/202 public tables have RLS enabled; no public SECURITY DEFINER function is executable by anon. The 95 authenticated SECURITY DEFINER linter findings remain under purpose-level review. A live read-only query found 62 non-E2E/non-financial/non-RIN authenticated functions: all 62 have pinned search_path and direct auth.uid() references, and zero contain dynamic EXECUTE. These are review signals, not proof of full authorization correctness; no blanket EXECUTE revocation was applied.
- Added a read-only database capacity/reliability audit query, staging-only k6 PostgREST and Realtime load suites with production project-ref hard blocks, and an Android Chrome emulator smoke workflow.
- Improved reconnect-state accuracy: offline takes precedence over stale reconnecting status, missing navigator.onLine is treated as unknown, Realtime typing-channel status updates the shared connection indicator, and own-presence heartbeats retry when browser connectivity returns.
- 10,000-user load testing has not yet been executed: production project refs are blocked by the harness and the Supabase project has zero development branches. Creating an isolated branch may incur cost and was not authorized. A production snapshot observed 8/60 DB sessions, 1 active query, 0 idle-in-transaction sessions and a 34 MB database; this is not a capacity test. The Android emulator workflow is prepared but has not been dispatched; physical-device acceptance remains outstanding.
- Leaked-password protection remains disabled at the Supabase Auth project setting and requires Dashboard-level activation. Supabase-managed default privileges owned by supabase_admin also remain outside the migration role's authority.
- Final verification passed: platform hardening run 48569206064 completed 1,411/1,411 unit and contract tests; full build run 48569206077 passed Cloudflare/browser builds, 3/3 Chromium smoke tests and 6/6 Relay integration tests. Pages deployment run 48569203506 succeeded.
- Release asset RIM_4.1.8_ITERATION_238.zip was refreshed (9,565,670 bytes; SHA-256 7e57b4740a619b66be53d1468bf301c8cbefd3e9875c0f477c88923a46919c71). The archive includes the latest functional source changes, and Pages deployment succeeded. The existing published tag ref still points to fe03da95487870b1c190d09458a5787872a933d6, while the release target_commitish and current main point to fb472045df3ef8f420ce8cc2647009576677e89f. The tag was not force-moved because rewriting an existing published tag is a separate release-history operation.

## Platform recovery follow-up — 2026-12-10

- Conversation switches now cancel both local typing-idle and peer-presence timers before the old Realtime channel is replaced. This prevents a delayed `typing=false` broadcast from being sent into a different conversation.
- Added a regression test that waits beyond the idle timeout after a channel switch and confirms the new channel receives no stale typing event. Stopping own-presence heartbeats now also cancels a coalesced retry, preventing a queued post-sign-out heartbeat.
- The read-only capacity audit now reports whether each SECURITY DEFINER function has a pinned search_path, directly references `auth.uid()`, contains dynamic EXECUTE, and belongs to the in-scope or excluded domain. Production query: all 62 in-scope authenticated SECURITY DEFINER functions have pinned search_path and auth.uid() references; zero contain dynamic EXECUTE. These are review signals, not automated authorization verdicts.
- Current production connection snapshot: 8/60 sessions, 1 active, 0 idle-in-transaction, 34 MB database. No Supabase development branches exist, so the 10,000-VU test remains blocked pending an isolated staging environment. Creating a branch may incur charges and was not authorized.

## Iteration 238 — Signal prekey maintenance and relay lifecycle — 2026-12-10

- The production read-only audit found 3 registered primary devices and no linked secondary devices. One offline primary device had no currently valid EC signed prekey or KEM last-resort prekey; its local private key material cannot be recreated server-side.
- The relay mailbox contained 13 unexpired envelopes, of which 7 were undelivered (5 ciphertext and 2 prekey bundles). The oldest undelivered envelope was created 2026-12-04 14:45 UTC. No ciphertext was read, deleted or changed.
- 300 EC one-time prekeys and 300 KEM one-time prekeys remain valid. Two of three devices have valid EC signed and KEM last-resort prekeys; two primary devices have not been seen in seven days.
- Added SDK 14.7 `rotatePreKeys()` maintenance after startup and on relay reconnection. Reconnect also runs `syncToServer()` and checks bounded one-time-prekey status.
- Bound browser visibility to the SDK's `bindSignalProtocolRelayLifecycle`: background suspends the subscription; foreground resumes it so retained messages can replay. A safe local fallback is used if the SDK lifecycle module cannot be loaded.
- Added regression coverage for startup rotation, reconnect maintenance, background suspension and foreground recovery.
- CI run 48386523601 passed: 1,379/1,379 unit/regression, 6/6 Relay integration, 3/3 Chromium smoke; architecture/syntax, browser/Cloudflare builds and release packaging passed.
- Pages deployment 48386516980 succeeded. Release `v4.1.8-iteration.238` published as `RIM_4.1.8_ITERATION_238.zip`; the accompanying `.sha256` sidecar is the checksum source of truth.
- One earlier Pages attempt failed on an OIDC token-request timeout; a subsequent default Pages deployment succeeded. No permanent Pages configuration change was required.
- No production database, relay data, key material, E2E activation flag, trust decision or Signal wire format was changed.
- Real Android and production two-account acceptance remain unverified. Secondary-device activation remains disabled.

## Iteration 237 — Signal peer-verification lifecycle hardening — 2026-12-10

- Replaced the async Promise executor in `RimSignalProtocolRuntime.verifyPeerExchange` with an explicitly observed send promise and a single-settlement state machine.
- ACK success, challenge-send failure, ACK timeout and runtime disposal now share idempotent settlement. Every terminal path clears the timeout and removes the matching pending nonce entry.
- Added bounded operational diagnostics: `failurePhase` (`send`, `ack_timeout`, `runtime_cancelled`) and a validated error class name. Raw error messages, message bodies, ciphertext, keys, tokens and nonce values are not added to telemetry.
- Added regression coverage for immediate Signal send rejection, pending-map cleanup and privacy-safe diagnostic fields.
- No Signal wire format, key derivation, trust decision, scope authorization, database schema, production data, Edge Function or secondary-device feature flag was changed.
- Verification status at commit time: pending. Iteration 236 baseline remains 1,377/1,377 unit/regression, 6/6 Relay integration and 3/3 browser smoke tests; these results do not yet cover Iteration 237.

## Iteration 236 verification and release — 2026-12-09

- Source verification: GitHub Actions run 1877 on commit 3f03f6a9670a81cc5637be8a1c31349cff56428c completed successfully.
- Results: browser smoke 3/3; unit/regression suite 1,377/1,377; Signal Relay integration 6/6; build, architecture, syntax and packaging all passed.
- GitHub Pages deployment run 1553 completed successfully on generated-assets commit 399af0192e720c364b3af02a0b16576a5ebfc33c.
- The generated-assets commit changed only assets/js/rim-app.bundle.js. Its blob hash matches the bundle in the release ZIP, so the ZIP content matches current main.
- Release archive: RIM_4.1.8_ITERATION_236.zip, 9,257,263 bytes, 1,166 files. SHA-256: 6e8fdb8cb94c331004c9f9905c665523b81eb2585249eb682630468b7ac3e717.
- MCP PostgreSQL 17 integration, financial-ledger integration and production SQL migration checks passed.
- No RIN/neural-network code was changed.

## Currency catalogue and RUB-RIM — 2026-12-09

- Added an authenticated read-only currency catalogue RPC and wired it into the wallet, transfer, reserve, issuance and bank-product currency selectors.
- Seeded RUB-RIM (Рубль RIM, ₽R) as an internal closed-loop currency. Its supply is zero, transfers are enabled, no maximum supply is configured, and no external redemption or backing is implied.
- Preserved the existing LUN ticker for Римская Луна to avoid breaking historical references. It also currently has zero supply.
- The catalogue displays active currency definitions, supply, maximum supply and enabled operations. Selectors no longer require users to type currency codes manually.
- No 1:1 exchange rate or guaranteed conversion between LUN and RUB-RIM is configured yet. Both currencies currently have trading disabled; a market requires an explicit policy change and real internal liquidity before orders can execute.
- Production migration 20261209184720_rim_currency_catalog_and_rubrim is applied. The currency catalogue RPC and RUB-RIM seed were verified against PostgreSQL.

## Platform bank review — 2026-12-09

- Added an admin-only bank directory RPC. It returns all bank statuses, including pending review, while the public directory continues to return active banks only.
- Authorization is enforced inside a SECURITY DEFINER function using app_user_roles (admin/superadmin); anon execution is revoked, authenticated execution is granted, and direct access to rim_private.banks remains denied.
- Added a bank review workflow in Tools → Finance: platform administrators can approve pending banks, pause active banks, resume paused banks, and return a bank from resolution. Closed banks are not offered a reopen action.
- The existing status-change RPC writes an immutable bank audit event. Product management remains restricted to bank owner/chair/director roles.
- Production migration 20261209184013_rim_bank_admin_directory is applied. Admin RPC grants and private-table access were checked directly.
- A repeated, idempotent application of the MCP scope migration produced a second production ledger version (20261209183741); both identical source files are tracked and the migration ledger is reconciled. No financial or message data was changed by the replay.

## MCP ordinary-message read scope — 2026-12-09

- Added a fifth independent permission, messages:read, to MCP connection creation and the MCP server contract.
- The new rim.conversations.messages tool requires an explicit scope, verifies the token owner's conversation membership, requires is_secret=false and e2e_mode=off, and excludes any message row with encryption_version or encrypted_payload set.
- The tool returns at most 50 recent plain-text messages in chronological order. It does not expose attachments, message sending, transfers, issuance or exchange order placement. Existing metadata-only connections do not gain this permission automatically.
- Added a forward-only migration to expand the MCP scope allow-list from four to five permissions. No existing token scopes or user data are changed.
- Regression tests cover scope validation, strict JSON Schema arguments, membership/privacy guards and the migration contract.
- Production migration is applied and both Edge Functions are active: rim-mcp v3 (verify_jwt=false; custom hashed bearer validation) and rim-mcp-manage v2 (verify_jwt=true). No existing MCP connection receives messages:read automatically; explicit user grant remains required.

## Financial workspace — bank product management — 2026-12-09

- Extended the existing Tools → Finance workspace with authenticated bank-owner/chair/director forms for creating deposit and loan product definitions.
- Product amounts are parsed into integer minor units with BigInt; rates are converted exactly to basis points without floating-point rounding. Invalid decimal precision and rates outside the supported range are rejected before RPC calls.
- Added product publication/pause controls. The PostgreSQL RPC remains authoritative: only permitted bank staff can change status, and a product cannot be activated until its bank is active.
- Public users continue to see only active products; authorized bank staff can see their own draft products. No direct client table writes were introduced.
- Added regression coverage for the workspace controls and exact rate parsing. Full GitHub Actions run 1877 passed, including the complete unit/regression suite.
- Explicit boundary: this is bank-product management, not deposit servicing or loan origination. No deposit contracts, loan applications, loan disbursements, interest accrual jobs, repayment schedules or interbank settlement were added in this change.
- Production Supabase schema and user data were not modified by this UI release.

## Signal SDK device identity correction — 2026-12-09

- Integrated the narrow, reviewed fix from debug/e2e-multidevice-prekey-diagnostics-20261209 rather than merging its stale branch wholesale.
- SDK 14.7.0 now receives the selected device slot as identity.deviceId; the unsupported top-level deviceId option was removed.
- Updated secondary-device, runtime-contract and two-account relay test harnesses to assert the SDK identity contract.
- Verified by full GitHub Actions run 1877: browser smoke, full unit/regression suite and Signal Relay integration all passed. This validates the SDK identity configuration in CI; real Android-device acceptance remains a separate gate.
- No production E2E schema, keys, device inventory, feature flags or relay Edge Functions were changed.

## E2E secret-chat and trusted-device server rollout — 2026-12-09

- Applied `20261209100623_rim_e2e_remove_legacy_direct_invitation_acceptance`: removed the two unused peer-acceptance SECURITY DEFINER RPCs and the empty acceptance table without CASCADE. Both membership rows are created atomically by the secret-direct-chat path; peer acceptance is no longer part of the production schema.
- Applied `20261209101443_rim_e2e_primary_device_link_proof`: deployed device-bound Ed25519 approval-key columns and V2 service_role-only device-link RPCs.
- Deployed `rim-e2e-device-link` V2 and `rim-e2e-relay` V3; both are ACTIVE with verify_jwt=true. The relay V3 includes the self-only device directory required by current mainline runtime.
- Live catalog verification confirms new columns/RPCs exist, old invitation objects are absent, authenticated cannot execute the device-link begin RPC, and service_role can.
- Production device inventory remains 3 primary devices, 0 secondary devices, and 0 pending link requests. The client device-link feature flag remains disabled until real browser/Android two-device acceptance.
- Migration/source ledger reconciled at 166/166. Broad supabase db push remains disabled pending full schema/function/RLS/policy equivalence.
- Current multi-device limitations and test boundaries: `docs/security/E2E_MULTI_DEVICE_RUNTIME_STATUS_2026-12-08.md`.

## Telegram OAuth Edge Function v9 — 2026-12-09

- Deployed telegram-auth version 9; status ACTIVE. Version 8 was superseded after source comparison found the request parser changes were absent from that artifact; version 9 was redeployed from main and verified byte-for-byte. The existing verify_jwt=false setting is unchanged because the endpoint validates Telegram's signed ID token, issuer, audience, expiry, nonce, redirect URI and PKCE exchange itself.
- Added a 16 KiB request-body cap, checks declared Content-Length when present, measures the actual UTF-8 body bytes, rejects malformed JSON and rejects null/array/non-object payloads before field processing.
- No database migration or identity/session data change was made. Regression coverage was added for body-size, JSON-shape and existing OAuth verification invariants.
- A full external Telegram OAuth round-trip was not executed as part of this deployment.

## Account security Edge Function v16 — 2026-12-09

- Deployed rim-account-security version 16 to production. Deployment returned ACTIVE; verify_jwt=false was preserved because the function validates bearer sessions internally and has unauthenticated recovery actions guarded by credential verification and rate limits.
- Deployed index.ts matches the committed GitHub source byte-for-byte (22,513 bytes). The companion recovery word dictionary was included in the deployment.
- Corrected production version 15 drift: whitespace-normalization and base64url regular expressions had been double-escaped in the deployed artifact. The current source uses canonical normalization consistently across legacy/v3 phrase hashing and seed-only enable/login/disable flows.
- Removed 24-word-only endpoint gates where the shared validator already supports both 12-word and 24-word formats. The validator remains responsible for dictionary and checksum validation.
- No account rows, recovery credentials, passwords, sessions, or user data were modified during deployment. Runtime traffic verification remains pending a non-destructive authenticated smoke test.

## Non-E2E RLS policy consolidation — 2026-12-09

- Applied production migration `20261209100558_rim_rls_policy_consolidation_non_e2e` to consolidate 13 non-E2E permissive-policy warning groups into single equivalent visibility predicates or action-specific write policies.
- The migration preserves each previous row-visibility/write predicate, keeps all restrictive `rim_seed_only_session_gate` policies, and does not alter any E2E policy, table, function, or key/relay object.
- Post-deployment catalog verification: zero duplicate permissive policy groups across the 13 target tables; 90 restrictive seed-session gates remain; all 203 public tables still have RLS enabled; 30 replacement policies are present.
- Supabase Performance Advisor multiple-permissive-policy findings decreased from 14 to 1. The sole remaining finding is the E2E diagnostics SELECT policy pair and was intentionally left untouched.
- After retiring the two legacy E2E invitation RPCs, the live catalog contains 163 public SECURITY DEFINER functions; 93 are executable by authenticated, zero by anon, and all 163 pin search_path. Function-by-function authorization review remains open; no broad EXECUTE revocation was attempted. Function-by-function authorization review remains open; no broad EXECUTE revocation was attempted.
- Unindexed foreign-key advisor count remains 120 and unused-index count is 161. These are separate workload/index-selection tasks; no bulk index creation or deletion was performed.
- Broad `supabase db push` remains blocked pending full live-schema diff and migration replay.

## Production migration parity re-audit — 2026-12-09

- Live Supabase migration inventory: 166 applied versions. Repository executable sources: 166. Exact version identifiers: 166/166. The latest applied version is `20261209101443` (`rim_e2e_primary_device_link_proof`).
- Recovered the missing feedback migration source from the production catalog: nine columns, user FK with cascade, rating/reason/excerpt bounds, `(user_id, message_id)` uniqueness, descending creation index, RLS enabled, no direct-client policies, and table privileges limited to `service_role`. The original SQL text was not present in GitHub; the recovered source is explicitly marked and covered by isolated PostgreSQL 17 integration tests.
- Corrected the RIN trigger-runtime source filename to the actual production version `20261208182236_rim_rin_trigger_runtime`. The stored production migration statement and local SQL were compared after removing SQL comments and normalizing formatting; their executable content matches.
- Reconciled the bank-directory source with the applied production definition: `rim_bank_add_member` preserves the immutable `owner` role in its ON CONFLICT update predicate. The loan-rate column is independently NOT NULL at the table level.
- Live security catalog after E2E invitation retirement: 163 SECURITY DEFINER functions; 93 executable by authenticated; zero executable by anon; all 163 have pinned search_path. The 12 bank RPCs are authenticated-only, and all five bank tables have RLS.
- Broad `supabase db push` remains blocked. Migration-history parity is not a substitute for a full schema/function/RLS equivalence review.


## Banking directory v1 — production deployment — 2026-12-09

- Applied production migration `20261209063034_rim_banking_directory_v1` to PostgreSQL 17.11.
- Added private bank registry, bank staff memberships, deposit-product catalogue, loan-product catalogue and append-only bank audit events.
- Banks start in `pending_review`; only platform admin/superadmin may activate, pause, place into resolution or close a bank. Closed banks cannot be reopened.
- Staff roles: owner, chair, director, credit_manager, cashier, analyst and auditor. Product creation and audit access are role-gated in PostgreSQL.
- Deposit and loan product definitions use integer minor units, basis-point rates, bounded terms and explicit product states. Product activation requires an active bank.
- Production catalog verification: 5/5 bank tables have RLS; 12/12 bank RPCs are executable by authenticated; 0/12 by anon; 12/12 SECURITY DEFINER RPCs pin `search_path`.
- This release is a bank directory and product catalogue, not yet deposit/loan servicing: no user funds were moved, no contracts opened, no interest accrued, and no loans issued. No external payment rails were added.
- Browser UI integration and full CI are pending; this backend foundation is not being represented as a complete bank application.

## MCP argument-contract hardening — 2026-12-09

- The MCP endpoint now validates every `tools/call` argument object against the same JSON Schema published by `tools/list`.
- Unknown properties, missing required values, non-object payloads, coerced numeric strings/booleans, unsafe integers, out-of-range values and malformed UUIDs are rejected as `invalid_arguments` before database access.
- The validator is shared by the Deno Edge Function and Node regression tests. PostgreSQL schema, production data, scopes, token lifecycle and the six read-only tools are unchanged.
- Verification is pending the main GitHub Actions run and the dedicated MCP PostgreSQL/Deno workflow. The production Edge Function must be redeployed before this hardening is active.

## RIM MCP v1 — production deployment — 2026-12-09

- Applied production migration `20261209045346_rim_mcp_v1`. The migration creates three RLS-protected control tables and five SECURITY DEFINER helper RPCs restricted to `service_role`.
- Deployed Edge Functions: `rim-mcp` ACTIVE v1 with gateway JWT verification disabled only because the endpoint validates its own high-entropy RIM bearer token; `rim-mcp-manage` ACTIVE v1 with gateway JWT verification enabled and an additional Supabase `auth.getUser` check.
- MCP endpoint: `https://xxvcsaomkyknudoaixbs.supabase.co/functions/v1/rim-mcp`.
- Six read-only tools: own profile, ordinary conversation metadata, own virtual-currency balances, exchange markets, aggregated order book and own exchange orders.
- Per-connection scopes, SHA-256 token hashes, one-time token display, expiry (1–365 days), rotation, revocation, a maximum of ten active connections, 60 requests/minute and per-tool audit without storing arguments.
- Secret conversations and all E2E conversations are excluded. No message bodies, ciphertext, message sending, transfers, issuance or order placement are exposed.
- Production catalog: 3/3 MCP tables have RLS; 5/5 helper RPCs are executable by `service_role`; 0/5 by `authenticated` or `anon`; zero direct API-role table grants. No connection tokens, audit rows or rate buckets were seeded.
- MCP PostgreSQL 17 integration and Deno type-check passed in workflow 48231501868. Main CI passed 1,306/1,306 unit/regression tests, 2/2 Signal Relay tests, 3/3 Chromium smoke tests and release publication.
- Authentication v1 uses RIM-managed scoped bearer tokens, not a full OAuth 2.1 authorization server. OAuth authorization-code/PKCE discovery and consent remain a separate milestone.

## RIM MCP v1 — staged implementation — 2026-12-09

- Added stateless MCP JSON-RPC over HTTP POST with `initialize`, `ping`, `tools/list` and `tools/call`.
- Added six read-only tools: own profile, ordinary conversation metadata, own virtual-currency balances, exchange markets, aggregated order book and own exchange orders.
- Access is controlled by per-connection scopes: `identity:read`, `conversations:metadata:read`, `finance:read`, `exchange:read`. There are no message-body, message-send, currency-issuance, transfer or order-placement tools.
- Conversation listing explicitly excludes `is_secret=true` and `e2e_mode!='off'`; no message content or E2E ciphertext is exposed.
- Tokens are random high-entropy bearer credentials. Only SHA-256 hashes are stored; tokens are shown once, expire within 365 days, can be rotated/revoked, and each connection is limited to 10 active tokens.
- MCP calls are rate-limited to 60/minute/connection and tool invocations are audited without storing arguments or message content.
- Database tables are RLS-enabled with no anon/authenticated grants; service-role-only helper RPCs provide account/order data.
- **Deployment gate:** SQL remains in `supabase/staged/mcp-v1.sql`. Edge Functions and schema are not yet deployed. Require the dedicated PostgreSQL 17 workflow and Deno type-check before promotion.
- Authentication v1 uses RIM-managed scoped bearer tokens, not a full OAuth 2.1 authorization server. OAuth authorization-code/PKCE discovery and consent are a separate future milestone.

## Exchange v1 — production deployment — 2026-12-09

- Applied production migration `20261209043314_rim_exchange_v1` to RIM Messenger PostgreSQL 17 after isolated PostgreSQL 17 integration and full main CI passed.
- Created three tables in the non-exposed `rim_private` schema: markets, orders and append-only trades. RLS is enabled on all three.
- Created six authenticated-only RPCs: administrator market creation, market list, aggregated order book, own-order history, atomic limit-order placement/matching and owner-scoped cancellation.
- Live catalog verification: 3/3 exchange tables have RLS; 6/6 RPCs are executable by `authenticated`; 0/6 by `anon`; no direct table SELECT grants to anon/authenticated; all six SECURITY DEFINER RPCs pin `search_path`.
- Matching is serialized by market-row lock and uses price/time priority, resting-order execution price, partial fills, expiry and self-trade prevention. Bid/ask reservations and trade settlement update in the same PostgreSQL transaction.
- Every fill creates a balanced double-entry transaction across both virtual currencies. Trade records are append-only. Price is quote minor units per one whole base unit; quantity is base minor units. Quote notional rounds down; bid reservations round up.
- Production has zero markets, orders, trades or exchange ledger transactions. A superadmin must create active currencies and open a market before trading can begin.
- Only closed-loop RIM virtual currencies are supported. No real-money deposits, withdrawals, custody, payment rails or external securities.

## Financial core v1 — production deployment — 2026-12-09

- Applied production migration `20261209024610_rim_financial_core_v1` to the RIM Messenger PostgreSQL 17 project.
- Historical production migration ledger snapshot: 194 applied production migrations; 194 local SQL sources; 194 exact version matches; db push blocked.
- Created five tables in the non-exposed `rim_private` schema: currencies, accounts, transactions, immutable ledger entries and holds. RLS is enabled on all five.
- Created eight public RPC entry points for currency administration, wallet opening, account snapshots, bounded transaction history, peer transfers, holds and administrator issuance.
- Post-deployment catalog check: 5/5 finance tables have RLS; 8/8 finance RPCs are executable by `authenticated`; 0/8 are executable by `anon`.
- All five tables are empty. No currency, supply, account balance or transaction was seeded. A superadmin must create the initial virtual currency in the Finance workspace before users can open wallets.
- Direct table access is denied to both `anon` and `authenticated` on all five tables; `service_role` retains controlled server access. The security advisor reports 77 authenticated-executable SECURITY DEFINER functions and zero anon-executable functions; all eight finance RPCs pin `search_path` and validate `auth.uid()`.
- The system is closed-loop virtual currency only. It has no deposits, withdrawals, payment-provider integration, custody, external settlement or real-world securities.
- Isolated PostgreSQL 17 integration replay passed before deployment. A production transaction/rollback dry-run passed before applying the migration. The exact migration source and ledger are now reconciled at 161/161.
- Broad `supabase db push` remains disabled; this was a targeted additive migration, not a blanket schema push.

## Tools navigation correction — 2026-12-09

- Removed the oversized finance announcement block from the authenticated app shell; it no longer consumes the primary conversation viewport.
- Added the existing financial workspace as a normal «Финансы» tool tile in «Инструменты». Its existing server-RPC behavior and closed-loop virtual-currency boundary are unchanged.
- Decoupled the financial workspace opener from a page-level announcement DOM button. The composition surface now exposes the same authenticated workspace through the registered `window.rimOpenFinance` action, which the Tools navigation invokes.
- Removed obsolete announcement-only layout styles while retaining the financial workspace and mobile dialog styles.
- This is a navigation/presentation correction, not completion of the banking, payment, exchange, or investment roadmap. No schema, production data, or E2E code is changed.

## Production Supabase security re-audit — 2026-12-08

- Correct production target confirmed: RIM Messenger project `xxvcsaomkyknudoaixbs` (PostgreSQL 17.11). The separate project `rmfjdzlybnuxywnqhcaj` is not the Messenger database; no writes were made to either project during the initial identification check.
- Historical production migration ledger snapshot: 158 applied versions; repository contains 158 executable migration sources with 158 exact version matches; the new music-track guard is a timestamped candidate under `supabase/archive/unapplied/`. Latest applied version remains `20261208182236`.
- Live catalog: 197 public tables, all with RLS enabled. 61 tables have no policies and no `anon`/`authenticated` table grants, so they are default-deny. Do not add blanket policies to these internal tables.
- Live public function inventory: 134 `SECURITY DEFINER` functions; 69 executable by `authenticated`, 0 executable by `anon` or `PUBLIC`. All 69 authenticated-executable functions are owned by `postgres`, have explicit function-level `search_path` settings and reference `auth.uid()`. Five use `row_security=off`; they remain subject to semantic review, not blanket revocation.
- New finding: `supabase_admin` default ACLs in `public` and `graphql_public` still grant future tables, sequences and functions to `anon`/`authenticated`. The table defaults include PostgreSQL 17 `TRUNCATE`, `TRIGGER`, `REFERENCES` and `MAINTAIN`. There are currently zero public objects owned by `supabase_admin`; this is a future-object exposure, not evidence that existing RIM tables are presently open.
- The production SQL executor is `postgres`, not a superuser and not a member of `supabase_admin`. It cannot alter that role's default privileges. A transactional, role-guarded manual remediation script and PostgreSQL 17 integration fixture have been added. The script revokes global default function execution from `PUBLIC`, revokes API-role defaults in `public` and `graphql_public`, and preserves `service_role` defaults.
- Production default ACLs were not changed. The remediation script has not been run. Until an authorized role applies it, create application objects through the existing `postgres`-owned migration workflow, whose defaults are already hardened.
- The audit SQL now reports both exposed schemas, global default function ACLs, and whether the inspection role can administer `supabase_admin`.

## Music-track privacy, Storage and playback boundary — 2026-12-09

- Production target: Messenger project `xxvcsaomkyknudoaixbs`, PostgreSQL 17.11. The `music-library` bucket is private and `storage.objects` RLS is enabled. The live snapshot contains 4 music tracks, 4 objects in that bucket, and 0 rows in `music_track_access`; no current conversation-scoped shares were found.
- PR #78 merged the staged Storage policy correction as `632465c8ae8e95e19e18a3ed382161f84e86f5a8`. PR #80 merged the client runtime correction as `88b3c36406ba7eea4d8b7c56d7423cb8ffa483d1`.
- The staged migration adds the permissive `music_files_shared_track_read` policy and restrictive secret/E2E scope guard. It also introduces the authenticated `rim_music_shared_tracks_ready()` rollout gate. The client keeps owner-only cloud discovery until this RPC exists and returns true; it then queries visible tracks through RLS.
- Remote playback now downloads the selected object with the current user's JWT immediately before playback. The previous one-hour signed-URL creation path has been removed. Cloud statistics updates are skipped for tracks owned by other users.
- PostgreSQL 17 security SQL integration [run 48227924434](https://github.com/dikijkot965-cpu/Rim/actions/runs/48227924434) passed, including the exact staged migration fixture, secret/E2E read/write denials, direct-user and ordinary-group access, and the readiness RPC privilege/behavior checks.
- Main build [run 48227924482](https://github.com/dikijkot965-cpu/Rim/actions/runs/48227924482) passed 1,290/1,290 unit/regression tests, 2/2 Signal Relay tests, Chromium smoke tests, architecture/syntax checks, browser and Cloudflare builds, and source packaging. GitHub Pages deployment [run 48227923290](https://github.com/dikijkot965-cpu/Rim/actions/runs/48227923290) succeeded.
- Release [v4.1.8-iteration.234](https://github.com/dikijkot965-cpu/Rim/releases/tag/v4.1.8-iteration.234) targets generated-assets commit `179fd0acaf635cedded8c818c40f7690cd614b76`. Archive `RIM_4.1.8_ITERATION_234.zip` is 9,130,315 bytes; GitHub reports SHA-256 `d577115ecf5a52699dbf864c4b9a3741a4df9698318f9eba799292e5be281d4c`; the 94-byte checksum sidecar is published.
- The E2E/secret-scope migration remains under `supabase/archive/unapplied/`; it is not an executable migration and has not been applied to production. Production migration ledger/source parity is now 159/159 after the separate financial-core deployment. Production Storage policies and user data were not changed by this music work.
- Downloading bytes into a browser is not reversible: membership revocation blocks subsequent authorized downloads after the migration is deployed, but cannot recall bytes already delivered or stop a file already playing. End-to-end recipient acceptance still requires applying the candidate in a controlled environment and testing grant, playback, revocation and subsequent download denial with two real accounts.
- Detailed evidence and rollout requirements: [Music-track E2E access guard](security/MUSIC_TRACK_E2E_ACCESS_GUARD_2026-12-08.md).

# RIM current status

## RIN integration and runtime repair — 2026-12-08

- Production inspection found a concrete backend gap: the RIN foundation migration had created the settings, chat, bot, consent and quota tables, but the deployed Edge Function also called seven trigger/worker RPCs that did not exist in production. Consequently, shared-chat trigger processing and the internal Edge-to-Worker token path could not complete reliably.
- Added and applied production migration `20261208182236_rim_rin_trigger_runtime`. It creates the short-lived worker-token registry and trigger-claim ledger, plus the missing RPCs for token issuance/consumption, access checks, claim fencing, guarded context retrieval, completion and failure release. The production ledger is now 158/158; db push remains blocked.
- Internal token RPCs and trigger RPCs are executable by `service_role` only. Worker capabilities are SHA-256-hashed at rest, bound to one user, limited to 240 seconds by the Edge Function caller, and allow only the prepare/complete pair.
- The database access helper rejects secret conversations, every E2E mode other than `off`, missing actor/bot membership, inactive bot identity, and any shared conversation where even one non-RIN participant lacks read, write and trigger consent. The user's own installed direct RIN chat is the sole consent-flow exception.
- Context retrieval revalidates the current claim and unanimous consent before selecting message bodies. It returns at most 20 recent plaintext messages and rejects rows carrying encryption metadata. Completion repeats the access/lease check before inserting a RIN reply. Revocation or lease expiry during generation therefore prevents the reply from being committed.
- The RIM bridge sends only a message ID to the Edge Function; the Edge Function, not the browser, checks the trigger word and reads message text only after server-side consent validation. Ordinary chats require a standalone Unicode-aware `РИН` or `RIN` word mention; the dedicated direct RIN chat responds to each user message.
- Deployed Supabase Edge Function `rim-rin` version 2 (ACTIVE) with corrected Unicode word-boundary matching.
- Repaired the RIM integration in `main`: RIN now opens in a fixed, full-viewport overlay rather than being appended beside the Tools grid; the iframe reference and message listener are established before navigation; session handoff uses the already authenticated RIM Supabase session. The embedded auth gate hides the standalone RIM ID login path and waits for RIM session handoff. Standalone RIN login remains a separate RIM ID flow.
- Fixed the chat-list opener registration race by retrying the wrapper while the application bundle loads. Added a mobile history drawer in RIN. Updated the RIM bridge asset cache key so browsers do not keep the previous bridge.
- Added regression tests for full-screen launch, session handoff, chat opener registration, Unicode trigger matching, consent-before-body-read ordering, E2E ciphertext exclusion, and service-role-only RPC grants.
- Production database migration 158/158 is applied; Supabase Edge Function `rim-rin` version 3 is ACTIVE; Cloudflare Worker `rin-ai` version 12 runs at 100% traffic with RIN 0.2.3. RIN CI passed (run 48133310531), RIM full build/verification passed (run 48133687246), and the latest GitHub Pages deployment passed (run 48133685907).
- A rollback-only production SQL integration test passed for unanimous consent, no claim without consent, revocation blocking context and completion, encrypted-message exclusion, exactly-once reply insertion, and scoped two-use Worker tokens. All temporary writes were rolled back; follow-up counts confirmed zero residual test conversations, messages, jobs or tokens.
- Public Worker health reports RIN 0.2.3 and the standalone PKCE start endpoint returns the correct RIM Pages callback. Embedded HTML is server-rendered with the RIM ID button hidden and `no-store` headers; CI tests verify that response and parse the complete browser script.
- A real authenticated Android/RIM account acceptance and final session handoff under the user's account have not been performed in this engineering session. Do not treat source, database, endpoint or CI checks as proof of that final user-session acceptance.
- RIN's existing browser/server chat storage and personalization remain separate from RIM message history. RIN does not ingest conversations automatically: only a user-enabled ordinary chat can trigger it, and shared chats require unanimous participant consent. Secret/E2E conversations remain excluded.
- Architecture decision: [ADR-0002 — server-authoritative RIN trigger processing](adr/ADR-0002-rin-trigger-processing.md).

## Financial economy foundation — 2026-12-08

- Added exact integer minor-unit arithmetic, balanced double-entry journal construction, account normal-side balance calculation, spendable-balance checks, hold lifecycle rules, capped issuer-only currency issuance and exact FX quote calculations as pure domain modules.
- Financial UI amount input now converts major-unit decimals using each account's `fraction_digits` and formats balances with BigInt-safe grouping; it no longer sends decimal strings into minor-unit RPC parameters or converts large balances through JavaScript `Number`.
- Added regression coverage for decimal parsing, BigInt arithmetic, half-even rational rounding, per-currency balancing, transfer fees and JSON-safe serialization.
- Added the financial architecture baseline and ADR-0001. The economy is initially closed-loop and virtual; no real-money funding, cash-out, payment rails or real securities are implemented.
- Existing Zladen points wallet/ledger remains separate and unchanged.
- RIN/model orchestration is excluded from this workstream.
- Added a bounded, read-only `rim_finance_my_transactions` RPC to the staged SQL baseline. It derives signed per-currency activity only from ledger entries attached to the authenticated user's own accounts and clamps the requested page size to 1–100.
- Wired the history through the Supabase repository and application service into the wallet workspace; the UI displays the latest 50 operations with date, type, status and signed amount.
- Added service/repository tests, a Tools navigation interaction test and a static SQL contract suite covering RLS, account scoping, grants, bounded history, double-entry and issuance constraints.
- Added a dedicated PostgreSQL 17 GitHub Actions workflow. The staged migration and ledger integration fixture passed on an isolated disposable database, including sender/recipient history isolation and bounded-history assertions. This does not constitute a production deployment or live-Supabase schema comparison.
- No production Supabase schema or user data was changed. The staged financial SQL remains unapplied; persistent financial tables/RPCs still require isolated PostgreSQL replay, live-schema comparison, security review and migration approval before deployment.
- Last fully successful main build: commit `4ac2c9fa`, run `48081529469` — 1,222/1,222 unit/regression tests, 2/2 Signal Relay integration tests, 3/3 Chromium smoke tests, project check across 144 modules, syntax check across 507 JavaScript files, and release publication all passed. A later RIN-only test commit `4ac9daf` triggered a cancelled build before full verification.

## E2E runtime and encrypted media implementation — merged to main

PR #73 was squash-merged into `main` as commit `1d79fd2d3c776c3ac50dc5a5f682a7d425507e2d`. Main CI passed 1,192/1,192 unit/regression tests and 2/2 Signal Relay integration tests; the Pages deployment completed successfully.

The merged implementation extends RIM-native secondary-device transfer and authenticated AES-256-GCM encryption for images and voice recordings. Media keys and descriptors travel inside Signal-encrypted messages; Storage contains opaque ciphertext under the dedicated E2E object namespace. Direct and group text use Signal. Group delivery remains pairwise fan-out, not native Sender Key group messaging. The local group-state adapter preserves the SDK v14.7 metadata contract, but the SDK group-session manager remains disabled until RIM's relay implements the complete `groupServer` capability.

The implementation also adds account/device-bound transfer-vault checks, expiry cleanup, strict media descriptor/path validation, and member-scoped reads for encrypted Storage objects. SQL migration snapshots remain under `supabase/archive/unapplied/`; they are not part of the deployable migration set and have not been applied to production. The production schema is unchanged. Both `e2eDeviceLinkPrimaryProofEnabled` and `e2eEncryptedMediaStorageEnabled` remain false by default: secondary-device linking and E2E media uploads stay blocked until their matching SQL/Edge Function protections are deployed and verified.

Remaining production gates: reconcile and review the staged SQL against the production migration ledger; deploy SQL and matching Edge Functions in order; complete real two-device Android/browser acceptance across restart, offline/reconnect and revocation; verify media access after membership changes; and perform a production two-account acceptance. Historical message/media history is not transferred, old plaintext history is not retroactively encrypted, and unsupported document/poll/channel-media paths remain fail-closed.

## Latest engineering update — 2026-12-07

- Audited main HEAD: `30ff7a481c9359bdc352af36ec8942163a1edab7`; source verification commit: `f74b9d05042dc1482e2bd6248098fab23ccb58a1`. Application release remains `4.1.8-iteration.210`.
- Main build and verification run [47846115359](https://github.com/dikijkot965-cpu/Rim/actions/runs/47846115359) passed: 1,164/1,164 unit/regression tests, 2/2 Signal relay tests, 3/3 Chromium browser smoke tests, 480 JavaScript files syntax-checked, 135 mapped source modules and 24 legacy scripts checked. Pages deployment [47846357519](https://github.com/dikijkot965-cpu/Rim/actions/runs/47846357519) succeeded.
- Remote repository inventory: 73 branches (72 compared with main), 68 pull requests at the audit snapshot (none open before audit PR #69), 1,128 commits in default-branch history, 20 tags, and 10 latest releases inspected. Latest release tag: `v4.1.8-iteration.210`. Detailed branch dispositions and evidence: [Engineering audit 2026-12-07](ENGINEERING_AUDIT_2026-12-07.md).
- Production Supabase revalidation: 156 migrations installed; exact match against the repository ledger (156/156, zero missing or extra versions). Latest production migration is `20261206085934`. Both staged E2E SQL files also replayed successfully inside an explicit transaction against the live schema and were rolled back; a follow-up catalog check confirmed no staged triggers or data changes persisted. `supabase db push` remains blocked pending a separate reviewed deployment.
- Current E2E pending-group snapshot: 2 private groups, 27 legacy plaintext messages and 1 plaintext reaction. None has an encryption version or encrypted payload; each group currently has one member. The merged quarantine migration preserves these rows, blocks new plaintext writes and keeps activation blocked until reconciliation; it does not encrypt the old history.
- Current secret-direct invitation snapshot: 4 required-E2E conversations without acceptance rows, 0 messages in those conversations, and 11 unexpired pair-scoped relay envelopes (5 undelivered). Cancellation/decline must remain blocked until the envelopes are safely reconciled.
- Primary-device proof and RIM-native secondary-device transfer/runtime are implemented in main (PR #73 and its follow-up hardening). The client can select slots 2–5 only after local non-exportable approval-key binding, a matching active server-directory entry, and imported Signal identity; per-device local stores are account/slot isolated. This supersedes the older primary-device-only audit statement. Production remains disabled: live `rim-e2e-device-link` is v1 and `rim-e2e-relay` is v2; the production schema has no per-device approval-key columns; the live catalog has 3 active registered primary devices across 3 accounts, 0 secondary slots and 0 link requests. The feature flag remains off. Real Android/browser two-device acceptance and a complete device-revocation lifecycle are still outstanding.
- Updated source/production evidence: [E2E multi-device runtime status — 2026-12-08](security/E2E_MULTI_DEVICE_RUNTIME_STATUS_2026-12-08.md). The older `security/E2E_MULTI_DEVICE_AUDIT_2026-12-07.md` is a historical pre-PR #73 snapshot.
- Supabase security advisor currently reports leaked-password protection disabled, 69 authenticated-executable SECURITY DEFINER functions, 14 multiple-permissive-policy warnings, 96 unindexed foreign keys, 53 RLS-enabled tables without policies and 136 unused indexes. These require semantic/query-plan review rather than bulk automated changes.
- Critical RLS finding: `private.rim_e2e_activation_context` has RLS disabled and no policies. A direct catalog check found no anon schema usage/table grants and no authenticated table grants (authenticated does have schema USAGE). This is still a defense-in-depth gap; do not blindly enable RLS without reviewing the transaction-context access path and defining the intended policy.
- Fifteen staged SQL files remain under `supabase/archive/unapplied/`. They are not production migrations and must not be applied as a batch. The PostgreSQL security integration workflow [47839837897](https://github.com/dikijkot965-cpu/Rim/actions/runs/47839837897) passed in isolated CI; this does not mean those migrations were deployed.
- Live group-privacy check: `rim_group_update_settings()` can currently toggle `is_private` on pending/required E2E groups; public-group discovery exposes metadata, while message RLS still requires membership and the public-join RPC rejects pending/required scopes. The merged staged database privacy invariant blocks the visibility downgrade; it is not yet deployed.
- PR #70 (`security/e2e-pending-history-quarantine-20261207`) merged as `25cee918bdb0e1a60613b6f352c1d9caa84b4e09`. PostgreSQL 17 security SQL integration passed (run 47854693207); full build/regression checks passed (run 47854693237: 1,164/1,164 tests, 2/2 Signal relay tests, Playwright smoke, architecture/syntax checks and packaging). Post-merge main verification passed (run 47855225144); Pages deployment passed (run 47855224074). Release `v4.1.8-iteration.210` was refreshed with `RIM_4.1.8_ITERATION_210.zip` and its SHA-256 sidecar. The SQL remains under `supabase/archive/unapplied/` and has not been applied to production.
- PR #69 added the audit report and refreshed `RIM_MODULE_MAP.json` verification metadata. PR #70 added the E2E quarantine and privacy invariant tests. No production DDL, row data, Edge Function or Storage configuration was changed.

## Current release baseline

- Current source baseline: 4.1.8 — Iteration 232 (post-release security hardening). Source verification commit `c0eaf321d4535bfdb40f0a585df9ea4ab1cfa577`; generated browser bundle publication commit `71c1ccebbbd0f1c1bc1e68d900277cc5ce1a1574`. Main verification [48144112915](https://github.com/dikijkot965-cpu/Rim/actions/runs/48144112915) passed: 1,272/1,272 unit/regression tests, 2/2 Signal Relay integration tests, 3/3 Chromium smoke tests, architecture/syntax checks, browser and Cloudflare builds, SDK verification and source packaging. Security SQL integration [48143983769](https://github.com/dikijkot965-cpu/Rim/actions/runs/48143983769) passed, including music privacy and primary-device-proof migration fixtures; financial ledger integration [48143983677](https://github.com/dikijkot965-cpu/Rim/actions/runs/48143983677) passed. GitHub Pages deployment [48144111956](https://github.com/dikijkot965-cpu/Rim/actions/runs/48144111956) succeeded. Release `v4.1.8-iteration.232` targets generated commit `71c1ccebbbd0f1c1bc1e68d900277cc5ce1a1574`; refreshed source archive size 9,114,898 bytes with SHA-256 sidecar. No new version tag was created.
- PR #39 (2026-12-06): partial E2E group delivery is explicitly reported with accepted/failed recipient counts; the local message is marked partial and the sender is warned against blind resend. Regression coverage confirms zero plaintext inserts.
- PR #42: Signal sent-sync transcripts are decoded into the original RIM payload on linked devices; only sync content authenticated as the active local account is accepted. Stable logical IDs make per-member group fan-out copies converge on one local history row.
- PR #43: direct E2E sends now return the same stable logical ID used by local history; the original Signal transport ID is retained separately for diagnostics.
- Latest PR CI: 1,039/1,039 unit/regression tests, 2/2 Signal relay integration tests and 2/2 browser smoke tests passed. This is PR-head verification; post-merge main rebuild/deployment has not yet been verified.
- E2E group architecture: RIM currently fans out one pairwise Signal message per group member; SDK 14.7.0 reconciles each recipient's active device set. RIM's managed Sender Key group API is not yet wired to its Supabase group authority. This is encrypted pairwise fan-out, not native Sender Key group messaging.
- Production database guard `private.rim_guard_encrypted_message_write()` rejects `chat_messages` writes to `e2e_mode='required'` conversations unless the row has the expected encrypted payload/version and an empty plaintext body.
- Historical production migration ledger snapshot: 158 applied production migrations; 158 local SQL sources; 158 exact version matches; db push blocked.
- Iteration 216: production migration `20261205062828_rim_iteration_216_group_role_mutation_serialization` also serializes member-role changes with ownership and membership mutations, locks the target row, and rejects null/unsupported roles.
- Iteration 215: production migration `20261205062548_rim_iteration_215_group_membership_serialization` serializes owner transfer, member removal and self-leave by locking the parent group before rechecking current authority and target membership. This closes a TOCTOU race between concurrent ownership transfers and membership removal.
- Iterations 213–214: production migrations now reject membership deletion from E2E-required private groups and private channels until an atomic device-aware key-rotation workflow is implemented. Guards are database-level `BEFORE DELETE` triggers, so they cover RPCs and indirect membership-sync paths.
- Iteration 212: production migration `20261205055739_rim_iteration_212_anon_grant_revoke` applied. Current catalog verification: `anon` has 0 table grant rows and 0 sequence usage grants in `public` (previously 532 grant rows / 23 sequence grants). Authenticated and service-role grants were left unchanged.
- Six owner-managed `anon` default-ACL records remain across tables, sequences and function EXECUTE defaults for `postgres` and `supabase_admin`. The migration executor lacks permission to alter these owner-managed defaults; the attempted transaction rolled back and existing-object revocation was applied separately. Future default privileges remain unresolved.
- Iteration 211: production migration `20261205055458_rim_iteration_211_production_rpc_hardening` applied successfully. Six RPC definitions were replaced; live catalog verification confirms SECURITY DEFINER and pinned empty search_path remain intact. Migration ledger reconciled: 128 applied versions / 128 local SQL files.
- Iteration 210: staged SQL hardens `rim_channel_join_invite()` (idempotent, serialized usage counter, active-ban guard), `rim_group_join_invite()` and `rim_group_add_member()` (Zladen ban and E2E pending/required guards), and `app_record_spam_event()` (4 KiB metadata bound plus serialized 60/minute per-user rate limit). A production single-pass rewrite of `rim_admin_analytics_timeseries()` also preserves its response contract while aggregating each source table once. The RPC definitions were promoted into the Iteration 211 production migration; the Iteration 210 archive files remain as historical proposal snapshots.
- Iteration 209: production read-only catalog inspection found anonymous grants on 76 public tables and 23 sequences, while all 188 public tables have RLS and no anon/public policies were found. Iteration 212 removed current anon table/sequence grants. Default ACL changes for postgres/supabase_admin were not applied because the migration executor lacks owner privileges. Regression tests cover the production RPC migration.
- Iteration 208: DisposableScope cleanup fix and regression tests passed CI (944/944 unit/regression, 2/2 Signal relay, 2/2 Playwright smoke); Cloudflare Workers and Pages deployments succeeded.
- Presence heartbeat hardening is implemented in application code and as a staged, unapplied SQL change under `supabase/archive/unapplied/`, but the migration has NOT been applied to production.
- OwnPresenceController uses `rim_touch_own_presence()` when installed; the RPC derives the account from `auth.uid()` and writes the database timestamp.
- Until production receives the migration, only missing-function errors trigger a temporary compatibility heartbeat; all other RPC errors fail without fallback. Remove this fallback after migration rollout.
- Voice and own-presence auth-state listeners are now lifecycle-bound and unsubscribe during disposal; pending voice-button refresh timers are cancelled.
- Seven application/composition auth-state listeners now unsubscribe with the root lifecycle.
- Zladen group picker uses delegated DOM actions; group IDs are no longer interpolated into inline JavaScript.
- Block-list modal click delegation is single-bound and removed during settings-surface disposal.
- Profile modal listeners are rebound safely and released during disposal; temporary avatar preview object URLs are revoked, and disposed controllers reject new open/save actions.
- Legacy message action and forward-target dialogs use escaped data attributes and a lifecycle-bound delegated event handler instead of inline JavaScript.
- Direct client UPDATE permission for `profiles.last_seen_at` is revoked by the new pending migration.
- Iteration 211 performed a narrowly scoped production schema migration. Keep `db push` disabled until full live-schema diff, replay, grants, trigger and RLS equivalence checks pass.
- Read-only Supabase audit (2026-12-06): 156 applied migration versions with exact source parity; leaked-password protection remains disabled; 69 authenticated-executable SECURITY DEFINER functions; 14 multiple-permissive-policy warnings; 96 unindexed foreign-key warnings. Zero anon-executable SECURITY DEFINER functions, zero missing pinned search_path values, 88 restrictive seed-only policies, and zero client-role grants on 53 RLS-enabled tables without policies. Detailed historical audit: `docs/SUPABASE_READ_ONLY_AUDIT_2026-12-05.md`; current RPC review: `docs/security/RPC_AUDIT_2026-12-06.md`.
- Iteration 206 completed CI verification: 928/928 unit/regression tests, 2/2 Signal relay integration tests, syntax/architecture checks, Cloudflare build and browser smoke checks.
- Iteration 207 verification passed: 942/942 unit/regression tests, 2/2 Signal relay integration tests, 133 mapped source modules and 428 JavaScript files syntax-checked.
- Build workflow passed pinned Playwright browser smoke tests, Cloudflare build, generated bundle publication, ZIP packaging and GitHub release. Pages deployment also passed.

## RIM current status — Iteration 206 (2026-12-04)

- Profile, member-card, and imperial-feature modals use delegated DOM actions instead of inline JavaScript handlers. Registration numbers are escaped before rendering.
- Message action-sheet message IDs are escaped before insertion into every `data-message-id` attribute; message rows and media slots are located by dataset comparison rather than dynamic CSS selectors.
- Member display-name avatar glyphs are escaped before insertion into the modal template.
- Profile, member-card, imperial, notification settings, block-list, report, admin, forward, and pinned-message controls use delegated DOM actions instead of inline JavaScript.
- Message rows and media placeholders are found through fixed selectors and exact dataset comparisons, not dynamic CSS selector interpolation.
- Regression coverage includes hostile IDs, display names, registration numbers, action dispatch, and CSS-selector injection cases.
- Latest completed verification: 928/928 unit/regression tests and 2/2 Signal relay integration tests passed; build/package workflow passed, including Cloudflare output and browser smoke checks.
- No SQL migration, production Supabase mutation, Signal SDK update, or E2E wire-protocol change.
- See [RELEASE_NOTES_2026-12-04_ITERATION_206.md](../RELEASE_NOTES_2026-12-04_ITERATION_206.md).

## RIM current status — Iteration 205 (2026-12-04)

- Registration requests are bounded by a timeout; rejected requests and post-creation bootstrap failures are reported distinctly.
- Recovery phrase and one-time recovery-code fields are cleared after successful redemption.
- Sign-out clears the legacy current-user bridge as well as window.currentUser.
- Telegram provider-denied callbacks consume pending PKCE state and verifier data.
- The local E2E identity vault validates required key material and cryptographically verifies stored signed prekeys before reuse.
- Runtime logger, public API, ready-event and visible build versions are checked against package metadata.
- Bootstrap failure notices are rendered as text nodes with DOM-created controls; error text is no longer interpolated into innerHTML.
- No production SQL or Signal wire-protocol change is included.
- See [RELEASE_NOTES_2026-12-04_ITERATION_205.md](../RELEASE_NOTES_2026-12-04_ITERATION_205.md).

## Previous RIM status — Iteration 204 (2026-12-04)

- Release iteration is derived from package metadata in the release workflow; missing or ambiguous release notes block publication.
- Source ZIP packaging excludes local Cloudflare secrets and Wrangler/Worker state, then audits the finished archive before release publication.
- Feed composer cancellation preserves draft text/topic and removes stale local-file placeholders; attachment count is enforced at selection time.
- Group/channel command services preserve successful server mutations when optional UI refresh callbacks fail; refresh failures are logged separately.
- E2E local identity vault rejects incomplete or internally inconsistent stored identity/prekey records rather than silently reusing them.
- Email registration now has a bounded network timeout, catches rejected requests, distinguishes account creation from app-bootstrap failure, and preserves the email-confirmation status.
- No production SQL, authentication protocol, Signal message format, or E2E cryptographic behavior changed in this iteration.
- See [RELEASE_NOTES_2026-12-04_ITERATION_204.md](../RELEASE_NOTES_2026-12-04_ITERATION_204.md).

## RIM current status — Iteration 203 (2026-12-04)

- Signal relay subscriptions now receive metadata-only wakeups instead of ciphertext rows.
- Every ciphertext delivery is retrieved through the authenticated Edge Function, which validates the exact active/registered/enabled device slot.
- Wakeups arriving during a mailbox pull trigger a follow-up pull, closing the snapshot race.
- Unit regression coverage includes wakeup filtering, retry, duplicate suppression and in-flight wakeup handling.
- Production SQL migration is pending application after the new client bundle deploys; E2E remains fail-closed and is not activated.
- The current implementation is not yet a 10k-device scale acceptance; realtime load tests and device-specific metadata isolation remain required.

# RIM current status — Iteration 202 (2026-12-04)

- E2E identity vault uses cross-tab first-writer-wins persistence; simultaneous account initialization cannot replace another tab's identity.
- One-time prekey claim is a single IndexedDB readwrite transaction, so overlapping consumers cannot both receive the same private prekey.
- IndexedDB open failures recover cleanly after blocked/error events; late blocked connections are closed.
- Added two concurrency regression tests. GitHub Actions passed: 856/856 unit and regression tests, 2/2 required Chromium smoke tests; 413 JavaScript files passed syntax checking and 132 mapped modules passed architecture checks.
- Cloudflare build, public-output boundary audit, ZIP integrity and GitHub release publication passed. Release: `v4.1.8-iteration.202`.
- No SQL migration, production Supabase mutation, Signal SDK update or wire-format change.

# RIM current status — Iteration 201 (2026-12-03)

## Iteration 201 — CI and package integrity

- Main build workflow now installs pinned Playwright/Chromium and runs the checked-in browser smoke tests in required mode.
- Package manifest, lockfile root metadata and direct dependency declarations are checked for consistency.
- Signal Protocol SDK remains pinned to 14.7.0.
- Version metadata is synchronized to 4.1.8-iteration.201.
- No SQL or production configuration changes were made.
- Verification status: pending the GitHub Actions run for this commit. Do not infer success before checking its jobs.
- Browser smoke is not Android-device acceptance or live two-account production E2E.

## Unresolved critical work

- Historical production migration ledger snapshot: 156 applied production migrations; 156 local SQL sources; 156 exact version matches; db push blocked.
- E2E relay scope guard: production migration `20261206072828_rim_e2e_relay_enabled_scope_guard` restricts prekey fetches, relay envelopes, and peer identity/device lookup to secret direct chats or private groups/channels in `pending`/`required` E2E mode. Relay inserts serialize with scope activation and member-removal locks. SQL was compiled against the production schema in a rolled-back transaction before application; the live catalog confirms the migration is applied.
- E2E activation RPC: migration `20261206074102_rim_e2e_activation_null_scope_type_guard` now rejects a NULL scope type with SQLSTATE `22023`; a rollback-safe authenticated-context test confirmed the corrected behavior.
- Signal SDK local storage uses at-rest encryption in both configured backends: OPFS SQLite with `encryptionAtRest: true`, and the IndexedDB fallback's record cipher. The encryption key is held in same-origin IndexedDB/co-located storage, so this is not protection against same-origin XSS or a copy of the complete browser profile. Separate device-bound/external key custody is not implemented or claimed.
- Voice audio and secret-channel media are not fully E2E protected; current fail-closed restrictions must remain.
- No 10,000-user capacity claim is established; staged load testing is outstanding.
- Production Supabase policies, SECURITY DEFINER functions, Storage and privileged RPCs still require a complete current-state review.

## Historical status snapshots

## Iteration 196 — startup and creation-flow rebuild

- Concurrent auth-state and explicit sign-in calls share one AppBootstrapController promise; INITIAL_SESSION enters the same initialization path.
- Group/channel creation is one UI surface and one application command contract. Public/private/secret modes map to existing atomic RPCs; secret maps to private + E2E required.
- Removed separate group/channel creation UI, prompt-based ComposeChatService.newGroup and obsolete legacy create handlers.
- FeedPostCommandService is the sole feed_posts insert owner. Removed local-only fallback, inline insert/media writer and channel-to-home-feed cross-post UI/write path.
- No SQL migration is included. Historical cross-post SQL remains immutable migration history.
- Detailed audit: docs/ENGINEERING_AUDIT_2026-11-30_ITERATION_196.md.

# RIM current status — Iteration 195 post-release hardening (2026-11-30)

Date: 2026-11-30. Current package: `4.1.8-iteration.196`; this handoff records post-release fixes committed to `main`.

## Iteration 191 changes

- Feed older-page queries now sign media URLs consistently with the initial page.
- Pagination has an explicit server-backed cursor separate from local E2E history; stale responses are rejected by channel ID, request epoch, and state identity.
- Added regression tests for signed media URLs on older pages and channel-switch pagination races.
- Project checks now validate unique SQL migration versions and all SQL fixture paths referenced by tests.
- Applied production migration `20261130050850_rim_iteration_191_rls_initplan_optimization`. Three policies now evaluate `(select auth.uid())`; the Supabase Advisor `auth_rls_initplan` warnings fell from 3 to 0.
- Supabase production migration history: 127 applied versions. Repository has 73 executable migration files; all 73 match production versions exactly, with no duplicate or unregistered local versions. Fifty-four applied historical migrations still have no local SQL source. Four ambiguous snapshots were moved to `supabase/archive/unmapped/`; two non-deployable snapshots remain under `supabase/archive/unapplied/`. **Do not run `supabase db push` until the 54 missing historical SQL sources are recovered and schema equivalence is verified.**
- Security Advisor: 53 RLS-enabled no-policy tables (checked as internal/deny-by-default), 67 authenticated-callable SECURITY DEFINER functions (preliminary actor-guard scan found no obvious omissions), and leaked-password protection disabled.
- Performance Advisor: 97 unindexed foreign keys, 143 unused indexes, 39 multiple-permissive-policy findings. Only the three InitPlan findings were changed; other items require workload-aware review.
- Final CI: 840 unit/regression tests passed, 0 failed; 2 relay integration tests passed. SDK 14.7.0, browser stores, architecture, syntax, Cloudflare build, and public-output boundary checks passed.
- Playwright/browser E2E was skipped because `@playwright/test` is absent from the runner. No real Android or production two-account E2E acceptance is claimed.
- GitHub Pages deployment and source packaging succeeded. Main generated-bundle commit: `250925c047b156a3f8362c9bde26c4ebf0f1cead`.

## Iteration 195 — profile data validation

- Applied production migration `20261130053932_rim_iteration_195_profile_data_constraints`.
- Database constraints now enforce `bio <= 500` characters and six-digit hex `name_color`; both constraints are validated.
- Updated `ProfileController` to enforce the existing database `display_name <= 40` limit instead of allowing 48.
- Invalid color and overlong display-name input are rejected before database writes.

## Iteration 193 — presence privacy

- Production migration `20261130053215_rim_iteration_193_presence_privacy_enforcement` installs a SECURITY INVOKER trigger that clears `profiles.last_seen_at` whenever `show_online=false`.
- Transactional smoke test confirmed a forced heartbeat update is rewritten to NULL and rolled back. Current production aggregate: zero opted-out profiles with a non-null last-seen timestamp.

## Iteration 194 — profile column privileges

- Production migration `20261130053545_rim_iteration_194_profile_column_privileges` removes broad `anon`/`authenticated` table grants on `profiles`.
- Authenticated retains SELECT, can INSERT only `id, username, display_name`, and can UPDATE only user-editable columns. A new own-row INSERT policy supports the existing profile bootstrap fallback.
- Verified `authenticated` cannot update `id`, `member_number`, or `created_at`, and cannot explicitly insert `member_number`. `anon` SELECT is denied.

## Iteration 192 security fix

- Production `public.user_reports` had two permissive INSERT policies. The legacy `reports_create_own` ORed with the stricter `user_reports_insert_own`, bypassing the self-report target restriction.
- Dropped the legacy policy through migration `20261130052235_rim_iteration_192_user_report_self_target_guard`.
- Verified the remaining INSERT policy requires the reporter to equal `auth.uid()` and forbids `reported_user_id = auth.uid()`.
- Supabase Advisor multiple-permissive-policy findings decreased from 39 to 38.
- Added `tests/user-reports-rls-migration.test.js`.

## Earlier post-release fixes

- Feed attachment rollback deletes only metadata for storage paths created by the current failed upload; previous attachments are preserved.
- Feed cleanup checks both thrown exceptions and returned Supabase/Storage errors.
- Recovery-code login synchronizes `window.currentUser` and the legacy lexical runtime through `__RIM_SET_CURRENT_USER`.
- CI consumes the committed lockfile without regenerating it.

## Historical Iteration 187 baseline

Date: 2026-11-29. The codebase retains the modular architecture introduced from iteration.97 onward; archived legacy scripts are not loaded as standalone script tags. Main branch contains Iteration 186 and Iteration 187. Iteration 186 was merged as `510a55a290106e53cd8c3ed47b8ba10316d7441c`; its GitHub Actions verification, source packaging, and GitHub Pages deployment completed successfully. Iteration 187 core/build changes are committed directly to `main`; see the latest GitHub Actions run before treating its checks as complete.

## Iteration 187 — core and build reliability

- **EventBus async failure isolation:** subscribers still execute synchronously and do not block publishers. If a subscriber returns a Promise/thenable, its rejection is observed and sent to the configured error reporter rather than becoming an unhandled rejection.
- **Once listener re-entrancy:** one-shot listeners are removed before callback invocation, so recursive/re-entrant emit cannot invoke them twice.
- **Subscription cleanup:** unsubscribe is idempotent; stale unsubscribe callbacks cannot delete a newer bucket for the same event; `clear(type)` and `dispose()` remove AbortSignal listeners.
- **Fail-closed production build:** missing esbuild is a hard build error. The build no longer silently treats a source-only fallback or stale generated bundle as an acceptable production artifact.
- **Explicit browser-test semantics:** Playwright absence is logged as SKIP by the optional runner; `npm run test:e2e:required` fails if Playwright is missing.
- **Repository pagination:** conversation, channel membership and owned-channel lists are loaded in bounded pages with deterministic ordering instead of a single capped response.

## Iteration 186 — UI reliability

- Chat composer text is cleared only after a different conversation successfully commits.
- Create menu and feed composer/publish actions use document-level capture-phase delegation.
- Mobile viewport controller tracks `visualViewport.height` and `offsetTop`, and disposes listeners/CSS variables.
- Local audio files are written to IndexedDB before cloud synchronization; persistent storage is requested where available and upload progress is shown.
- These changes are in main. The automated tests do not replace acceptance on the user's actual Android device.

## Verification boundaries

- Iteration 186: GitHub Actions verification passed; unit/regression suite 777/777; relay adapter tests 2/2; Cloudflare build and Pages deployment passed.
- Iteration 187: GitHub Actions passed; unit/regression suite 783/783; relay adapter tests 2/2; Signal SDK/browser-store checks, architecture/syntax checks, Cloudflare build and ZIP integrity passed. GitHub Pages deployment completed successfully.
- In-memory relay tests do **not** prove live Supabase two-account delivery.
- A Playwright SKIP is not a browser E2E pass.
- A successful Pages deployment does not prove all real-device UI interactions.

## Data, migrations and security

- Iteration 186/187 add no SQL migrations and no Edge Function changes.
- No Signal SDK version, key material, relay protocol, protected-scope policy or ciphertext path was changed.
- Music files are stored locally before cloud upload. Browser persistent storage remains best-effort and does not survive deliberate clearing of site data or origin changes.
- The production build must fail if the required bundler is absent. Do not copy stale generated assets as a substitute for a fresh build.

## Known work still open

1. **Create post/group/channel:** user reports that the buttons do nothing. Delegated handlers were added in Iteration 186, but the complete Android click → handler → form → command → Supabase RPC → returned ID → refresh/open path still needs reproduction and confirmation. Do not claim final closure without the user confirming successful creation.
2. **Profile birth date visibility:** inspect profile read projections and privacy settings before changing RLS or exposing data.
3. **Search:** verify public-group discovery against real RLS; add signed avatar URLs and per-account query history with navigation.
4. **LiteWriter:** improve section/chapter navigation without redesigning or replacing the existing editor.
5. **Offline:** cache previously opened non-E2E history for read-only access. Keep E2E ciphertext/device-local state separate; do not queue protected plaintext.
6. **Music:** add playlists, repeat/next queue behavior, then evaluate background playback separately.
7. **Voice messages:** finish recording, upload, playback-speed controls, transcription and delivery-state handling.
8. **QAuth + R2:** design RIM OAuth 2.1/OIDC with PKCE, scoped tokens, refresh rotation and revocation; keep R2 credentials in Cloudflare Worker Secrets.
9. **Architecture:** continue decomposing large application controllers, remove stale global entrypoints only after call-site and regression analysis, and keep the module map/version/test counts synchronized.

## Platform constraints

- Local music can play offline while its audio file remains in browser storage.
- A web app may continue audio while backgrounded depending on browser/OS support, but a service worker cannot guarantee continuous playback after the browser process is force-closed.
- Offline chat access is feasible for already-cached history; sending requires a safe queue policy and explicit treatment of E2E scopes.
- QAuth is an authorization server; it is not a storage provider. R2 is a separate object-storage backend.

## Next engineering priorities

1. Finish automated and real-device acceptance for Iteration 186 create/menu, composer and viewport paths.
2. Run full Iteration 187 Actions and package the exact main commit.
3. Audit EventBus call sites for async subscriber assumptions.
4. Extend bounded, deterministic pagination to message history and channel-feed reads; current iteration covers conversation and channel membership lists.
5. Split the feed controller into query/publish/interactions without changing its external contract.
6. Improve typed contracts and tests around Supabase repositories and RPC boundaries.
- Feed internal-table hardening: production migration `20261206083958_rim_feed_internal_table_select_revoke` removes authenticated SELECT grants from `rim_feed_moderation_queue` and `rim_feed_ranking_config`; `service_role` access remains intact. Live catalog verification passed.

- RLS cleanup: migrations `20261206084325`, `20261206084413`, and `20261206084432` remove 18 redundant permissive policies while retaining restrictive seed-only gates and distinct visibility rules. Supabase duplicate-permissive-policy warnings fell from 35 to 14.
- RLS closed-table verification: all 53 tables with RLS enabled and no policies have zero SELECT/INSERT/UPDATE/DELETE grants to `anon` or `authenticated`; service-role access remains service-scoped.

- E2E secret group creation: migration `20261206085142_rim_e2e_group_creation_device_readiness_guard` rejects activation unless every initial member has an active, enabled, registered `OPEN-E2EE-SP1` device. Compatible device rows are locked during activation; ordinary groups are unchanged.
- RLS follow-up: removed a redundant `user_achievements_read` SELECT policy already subsumed by `user_achievements_read_all`; admin write policy and restrictive seed gate remain. The linter warning remains because the admin `FOR ALL` policy also covers SELECT.
- Auth security follow-up: Supabase reports leaked-password protection disabled; this is a dashboard Auth setting and was not changed through the available database connector. Review and enable in Auth password security settings.

- FK index hardening: migration `20261206085934_rim_fk_supporting_indexes_high_value` adds full indexes for E2E relay sender/target device composite FKs and feed poll option/poll FK. Supabase unindexed-FK warnings fell from 97 to 96; the additional relay indexes also cover cascade lookups that the advisor did not flag.

## Additional database and branch audit

- A new read-only SQL diagnostic `supabase/diagnostics/rim_unindexed_fk_audit.sql` inventories uncovered foreign keys by table size and scan counters. It does not create indexes; each proposal still requires workload and query-plan review.
- The 69 authenticated-executable public SECURITY DEFINER functions all referenced `auth.uid()` and had a pinned search_path in the live catalog check. This does not replace function-by-function authorization review.
- The private E2E activation-context table remains RLS-disabled, with no direct SELECT grants for anon/authenticated. Its access path is through owner-controlled SECURITY DEFINER functions. This is still a defense-in-depth issue and is not silently changed in production.
- Older Telegram, E2E scope, group-creation, security and quality branches were inspected. The identified code/tests are already present on main or are older/weaker than main; old migration snapshots were not merged.


## E2E device-link canonical encoding — 2026-12-07

- PR #71 merged as `7844f4d58f3f587529daadebbce24a5a8a9a1a57`.
- Browser client and authenticated Edge Function now reject non-canonical Base64URL encodings by decode/re-encode comparison. The SDK identity-key decoder remains separate to preserve its existing representation.
- The staged primary-device proof migration adds canonical-encoding CHECK constraints to primary-device and pending secondary-device approval public keys.
- Regression tests cover alternate strings that decode to identical bytes, including the stored primary and pending secondary approval keys.
- PR CI passed: 1,166/1,166 unit/regression tests, 2/2 Signal relay tests, browser smoke, architecture/syntax checks and PostgreSQL security integration.
- The updated primary-device proof migration was replayed against the live PostgreSQL 17 schema in an explicit transaction and rolled back. No production schema, rows, Edge Functions or migration ledger were changed; the migration remains staged and the feature flag remains off.

## Financial domain expansion — 2026-12-08

- Added bounded overdraft semantics to financial accounts. An overdraft now requires an explicit positive minor-unit limit; spending cannot exceed that limit. The previous boolean-only flag allowed an unbounded negative balance.
- Added pure deposit-product validation and deterministic simple/daily interest accrual using BigInt minor units and half-even rounding.
- Added loan-product validation, annuity and equal-principal repayment schedules, UTC month-end date clamping, and explicit repayment allocation order (fees → penalties → interest → principal). Unapplied overpayment is returned, never silently discarded.
- Added a deterministic limit-order matcher with price-time priority, partial fills, resting-order execution price, expiry filtering, duplicate/order-side/market/currency checks, future-order rejection, and self-trade prevention.
- The pure domain matcher remains a deterministic reference implementation. The later production PostgreSQL RPC `rim_exchange_place_limit_order` now reserves internal balances, matches price-time orders, supports partial fills, posts double-entry virtual-currency settlement and persists order/trade state atomically. This is a closed-loop currency exchange, not a securities custody/settlement system.
- Scope remains a closed-loop virtual economy. No external deposits, withdrawals, real payment provider, or production database changes were introduced.
- Local focused verification: Node.js v22.16.0, 21/21 tests passed across the new banking, order-book and overdraft test files. GitHub Actions PR run #1565 passed: 1246/1246 full unit/regression tests, 2/2 Signal Relay integration tests, browser and Cloudflare builds, architecture/syntax checks, browser smoke tests and source packaging. Deployment was skipped because this is a PR.


## Financial core implementation — 2026-12-08 (superseded by production rollout 2026-12-09/10)

- PR #76 merged into main as `0c6dc461`; deterministic banking products, capped overdraft and limit-order matching are part of main.
- The RPC-only financial application service and Supabase repository adapter use fail-closed user checks and exact decimal-string amount serialization.
- The staged ledger proposal was promoted into executable production migrations: `20261209024610_rim_financial_core_v1`, `20261209043314_rim_exchange_v1`, `20261209063034_rim_banking_directory_v1`, `20261209184013_rim_bank_admin_directory`, and `20261209184720_rim_currency_catalog_and_rubrim`.
- Correct production target is `xxvcsaomkyknudoaixbs`; `rmfjdzlybnuxywnqhcaj` is the separate Studio/render-queue project. Production is PostgreSQL 17.11.
- Live inventory and repository ledger now report 172 applied/source migrations with 172 exact version matches. `db_push_allowed` remains false pending full schema diff, local migration replay, and function/RLS/policy equivalence checks.
- The financial schema, 28 RPCs, private tables, two currencies, two accounts and one active bank are present in production. Current live balances/journals remain empty; see `supabase/audits/FINANCIAL_PRODUCTION_AUDIT_2026-12-10.md`.
- No external cash rails or real-money deposits/withdrawals are implemented.


## Iteration 231 release verification — 2026-12-08

- Main commit `93b2ce04e08f0f132775c9770b083ef372d61764` passed GitHub Actions run `48117040582`: 1,257/1,257 unit/regression tests, 2/2 Signal Relay integration tests, browser smoke, architecture/syntax checks, browser and Cloudflare builds, source packaging and release publication.
- The build marker is advanced to `4.1.8-iteration.231` consistently across package metadata, lockfile, runtime, HTML asset cache keys, `BUILD_INFO.txt` and module map.
- Financial SQL remains staged outside executable migrations pending isolated PostgreSQL 17 replay and security review. No production financial DDL or data changes were applied.


## Iteration 232 — financial workspace UI (historical snapshot; backend rollout superseded the old status)
- Added authenticated-app entry point and interactive wallet workspace.
- Wired account reads, wallet opening, user-to-user virtual-unit transfers, 24-hour balance holds, and admin-only currency creation to the RPC-backed application service.
- The panel reports backend/RPC availability rather than simulating success.
- Amount entry converts major-unit decimals using each account's `fraction_digits`; displayed balances use BigInt-safe minor-unit formatting. `tests/financial-surface-money.test.js` covers precision beyond `Number.MAX_SAFE_INTEGER`.
- The old statement that production had zero finance RPCs/tables is obsolete. Production now has 28 financial, exchange and bank RPCs, plus the private ledger/currency/exchange/bank tables. The historical staging snapshot is retained only for provenance; canonical source is the corresponding file under `supabase/migrations/`.
- No real-money payments, external deposits/withdrawals or external settlement are available.


## Finance workspaces navigation — 2026-12-10

- Split the existing finance overlay into independent Wallet, Currencies, Banks and Exchanges workspaces without changing their underlying RPC services or database contracts.
- Added direct Tools entry points for those four existing workspaces. RCB and financial analytics are shown as unavailable, non-interactive entries rather than fake actions.
- Removed the RIN entry from Tools; RIN remains outside this RIM finance delivery scope.
- This is a UI navigation and separation change only. It does not claim that external payments, customer deposit/loan contracts, securities trading, RCB or financial analytics are implemented.


## Finance workspace navigation hardening — 2026-12-10

- Corrected the wallet/currency pane DOM boundary so the second currency pane (owner/admin controls) is a sibling, not a hidden descendant of the wallet pane.
- Added a strict allow-list for programmatic pane selection before constructing selectors.
- Added regression contracts for pane hierarchy and pane allow-listing.
- No database or financial journal data changed.

## Finance — owner-issued currency implementation (2026-12-16)

- Client/service/repository support and PostgreSQL 17 integration tests have been added for owner-created internal currencies, owner-only issuance, and owner-authorized exchange listing.
- SQL remains staged at `supabase/archive/unapplied/20261216110000_rim_user_owned_currencies_v1.sql`; it is not applied to production.
- Read-only live migration comparison: 174/174 production versions match the repository ledger; latest live migration is `20261213075856`. The new owner-currency migration is not applied.
- Production owner controls are disabled until the staged migration is reviewed and applied. Do not run `db push`: the ledger keeps it blocked pending a complete schema/function/RLS equivalence review.


## Current non-financial engineering status — 2026-12-17

- Main includes account-scoped conversation projections, generation-guarded Realtime lifecycle, account-aware read receipts, stale-navigation cancellation, mobile composer focus restoration, channel E2E epoch checks, Favorites lifecycle guards, and safer RIN forwarding.
- RIN automatic triggers are restricted to the installed personal direct conversation. The trigger claim is acquired before source-message content is read. Edge requests are capped at 1 MiB and oversized requests return HTTP 413.
- Live RIM Supabase project xxvcsaomkyknudoaixbs reports 179 migration versions; the repository contains 179 migration files and the production ledger records 179 exact matches. The separate Studio project is not the RIM database.
- rim_rin_message_versions has RLS enabled and grants only to service_role and the database owner; no anon or authenticated table grants were observed.
- Security lint reports 101 authenticated-executable SECURITY DEFINER functions; the inspected functions deny anon execution and use authenticated identity checks. Admin RPCs inspected explicitly require superadmin. Do not revoke grants wholesale because some functions are used by RLS policies and application RPC contracts.
- Remaining live warnings: leaked-password protection is disabled; rim_e2e_diagnostics has two permissive SELECT policies that can be consolidated in a reviewed migration.
- Production db push remains blocked pending full live-schema diff, migration replay and function/RLS/policy equivalence checks. Two additive RIN migrations were applied and reconciled; no broad db push was run.
- Financial code, financial migrations and banking behavior were excluded from this maintenance work.


## Telegram Channel Bridge — 2026-12-17
- Added owner-scoped Telegram-to-RIM channel bridge schema, delivery ledger and atomic publication RPCs. Production migrations `20261217042858`, `20261217043002`, `20261217043542` and `20261217084745` are applied and reconciled; total production migration parity is now 187/187. Broad `db push` remains blocked.
- Supabase Edge Function `telegram-channel-bridge` is ACTIVE, version 7; `telegram-auth` is ACTIVE, version 12. The channel bridge health endpoint previously returned `ok=true` and `telegram_token_configured=true`; the bot token value is never returned. The unified webhook now accepts both private `message` updates and channel post updates.
- Webhook processing now mirrors text/captions, photos, videos, MP4/GIF animations, static WebP stickers, WebM video stickers, video notes, audio, voice notes, documents, and accessible paid-media files. Polls, locations, venues, contacts and dice posts receive text representations.
- Media files are downloaded with a 20 MB per-file bound, stored in the private `chat-files` bucket, and recorded in `channel_posts.media_items`. RIM signs media URLs and renders image, video, audio and document/download controls. The legacy `image_path` field remains populated for the first image.
- Static WebP stickers and WebM video stickers render inline; MP4 animations loop. Animated TGS stickers are preserved as downloadable files with their emoji label but are not animated inline because the current RIM client has no TGS/Lottie renderer.
- Telegram album items are still mirrored as separate RIM posts; media-group IDs are retained in the delivery ledger. Files above the hosted Bot API 20 MB download limit fail delivery and cause Telegram to retry; larger-file support requires a local Bot API server or another authorized media transport.
- Management actions verify Telegram bot administrator status and RIM channel ownership; E2E-enabled destination channels are rejected. Storage reads are scoped to media paths referenced by posts in channels the requesting member can view.
- The owner-facing channel-settings UI supports adding a public Telegram username or numeric channel ID, listing mappings, pausing/resuming and deleting them. Production currently has zero bridge mappings and zero deliveries, so an end-to-end media smoke test has not yet been possible. Activation requires adding the bot as administrator in a source channel and creating the mapping to a RIM destination.
- Telegram channel/private bot hardening is deployed in Supabase Edge Function v8 (source commit b5d11334). The exported MIME lookup removes the undefined fallback reference; webhook and management request bodies remain capped at 1 MiB/16 KiB, Telegram API calls have an 8-second timeout, notification dispatch uses batches of 10 concurrent jobs, and /stop clears pending notifications. `telegram-auth` remains v12. Production migration 188/188 adds a two-minute claim lease, stale-worker recovery, eligibility checks before claim, cleanup when notifications are disabled, and a 25-second pg_net timeout. The cron job's latest five requests returned HTTP 200 with sent=0/failed=0. No bot links, channel mappings or deliveries exist yet; live user/media smoke tests remain outstanding.


## Telegram user bot and account linking — 2026-12-17
- Telegram OAuth now supports an authenticated **link** mode. A user must already be signed in to the intended RIM account; the Edge Function validates that RIM access token with Supabase Auth, verifies Telegram OIDC signature/issuer/audience/nonce/PKCE, then attaches the Telegram subject to that exact existing `auth.users.id`. It refuses to attach a Telegram identity already bound to another RIM account.
- Unlinked Telegram sign-in no longer provisions a second RIM account. The user must first enter the existing RIM account, link Telegram from Settings, then future Telegram sign-ins resolve to that same account. Existing separately created accounts are not automatically merged; a merge would require proof of control of both accounts.
- Settings now includes **Telegram: account linking and bot**. It displays the current link state, fetches the bot username, configures the shared Telegram webhook, provides the bot deep link, and exposes an opt-in notification switch after the user sends `/start` to the bot.
- The private bot flow is active in Edge Function version 7: `/start` links the private Telegram chat to the already-linked RIM identity; `/chats` lists available non-secret, non-E2E conversations; `/use N` selects one; ordinary text is inserted into the canonical RIM `chat_messages` table as the linked user; `/stop` disables the bot link. Telegram update IDs are used in `client_message_id` for idempotent retries.
- RIM-to-Telegram notifications are opt-in. A database trigger writes only message/user references to a private outbox; `pg_cron` calls the Edge Function once per minute via `pg_net`; the worker reads the canonical message and sends it to the linked private Telegram chat. Failed deliveries retry with bounded exponential backoff. The dispatch secret is stored in Supabase Vault; the endpoint checks it server-side.
- E2E and secret conversations are excluded from both bot chat selection and notification dispatch. The Telegram bot currently relays text only; photos, documents, voice messages and other private-chat attachments are not yet relayed through this user-bot path. The existing channel bridge retains its separate media support.
- Storage model: RIM messages remain canonical in `chat_messages`; the notification outbox stores IDs/status only, not a second body. Telegram itself retains its own copy of messages delivered to the bot chat. Telegram-originated text is stored once in RIM. This is cross-service delivery, not a second RIM message row.
- Live database now has 187 migration versions and the repository has 187 migration files aligned to the production ledger. The latest hardening migration also filters `is_secret=false` inside the notification claim query, so the final worker read has a second secret-chat boundary check. `pg_net` is enabled; the one-minute dispatch cron job is active. The last three cron calls returned HTTP 200 after dispatch authorization was installed; earlier 401 responses were from the pre-authorization-fix test window.
- Production currently has zero Telegram user links and zero notification outbox rows. No real user-to-user bot message has been sent yet. The user must open Settings → Telegram, link their Telegram identity, open the bot link and send `/start`, then choose a conversation with `/chats` and `/use 1`. The webhook is configured when the settings panel requests bot information.
- Known limitation: the current bot acknowledges sent text but does not yet mirror edits/deletions or attachments between private Telegram and RIM. Channel-post mirroring remains separate.

## Telegram user bot — 2026-12-17

- Telegram OIDC can link an identity only to an already authenticated RIM account; unlinked Telegram identities are not auto-provisioned and existing accounts are never silently merged.
- Private bot commands support `/start`, `/stop`, `/chats`, `/use N`, `/last [N]`, `/notify_on` and `/notify_off`; it lists eligible non-E2E/non-secret conversations and relays text into canonical RIM messages. Private-bot media, edit and delete synchronization remain unimplemented; channel-post media mirroring is a separate bridge.
- RIM-to-Telegram notifications are opt-in and default off. The outbox stores message/user references and delivery state, not message bodies. E2E and secret conversations are excluded.
- Production migration 20261217093124 adds a two-minute claim lease, stale-worker recovery, eligibility checks before claiming, cleanup when notifications are disabled, and a 25-second pg_net dispatch timeout. Migration 20261217101500 adds message-level encrypted-history exclusion for `/last`. Production migration parity is 190/190; db push remains blocked.
- Source commit 9e643fbd includes the MIME allowlist runtime fix and bounded Telegram file downloads. Production Edge Function v11 is deployed and its source hash is verified. There are currently zero linked bot users and zero queued notifications; live user delivery has not been tested.

## Telegram private image transport — 2026-12-17

- Source implementation adds inbound Telegram photo/image-document relay (JPEG/PNG/WEBP/GIF, 5 MiB maximum), bounded downloads, image magic-byte validation and per-user/per-conversation storage paths.
- A service-role-only RPC checks the active Telegram link, selected conversation membership, non-secret/non-E2E scope, update-specific storage path and uploaded object before inserting a canonical RIM image message. The Telegram update ID is used as the idempotency key.
- RIM-to-Telegram notifications now use a separate media-aware claim RPC and short-lived signed URLs; GIFs are delivered as animations. The outbox remains metadata-only.
- Migrations 20261217123559, 20261217124904 and 20261217125005 are applied to production and reconciled with all 194 local migration sources. Edge Function v15 is deployed and ACTIVE; automated verification passed. A real linked-user round trip remains unverified until a linked Android account completes the smoke test.

## Telegram private image bridge deployment — 2026-12-17

- Supabase Edge Function `telegram-channel-bridge` v12 is ACTIVE with the private image relay enabled. Deployment bundle SHA-256: `764234af0a38ba54e39a8a3bd766799dffd6524321a6b5d1cf88e80a35255ab1`.
- Production migration `20261217123559` is applied; migration ledger and repository are aligned at 194/194.
- Verification on main commit `642981a6669aa6ec78507874e9ceff99d4382115`: 1,672/1,672 unit/regression tests, 6/6 Signal Relay integration tests, 3/3 browser smoke tests, PostgreSQL Telegram private-image integration, platform hardening and Pages deployment all passed.
- Production currently has zero active bot links and zero pending notifications. Deployment is verified, but a real Telegram-to-RIM and RIM-to-Telegram user round trip still requires an account to be linked and `/start` to be completed.

## Telegram `/last` image history — 2026-12-17

- Production migrations `20261217124904` and `20261217125005` add a service-role-only history RPC that returns image paths while retaining attachment/sticker placeholders.
- The private bot source now uses signed URLs to render image/GIF messages directly in `/last`, preserving chronological order and filtering message-level E2E and secret conversations.
- Edge Function v15 is ACTIVE with two-way image sending and image-aware `/last`; automated verification passed. A real linked-user round trip remains outstanding.

## Telegram bot v15 deployment — 2026-12-17

- `telegram-channel-bridge` v15 is ACTIVE. Bundle SHA-256: `43204e0b0539d2949b4edfd21d0da4547082b27dd892a4c981604abf5aa06e40`.
- v15 includes private photo/image-document relay in both directions, image/GIF previews in `/last`, and acknowledgement of permanent image validation failures without webhook retry loops. Signed URLs expire after 120 seconds; other attachment types remain placeholders in history.
- Migrations `20261217123559`, `20261217124904`, and `20261217125005` are applied. Production/repository migration parity is 194/194.
- SQL integration verifies photo idempotency, history filtering, attachment placeholders and service-role-only grants. Production has zero active bot links; linked-user delivery remains unverified.

- Latest v15 source verification on main code commit `5b98abec99ca3cab8ba6b93e5cc535ad0780f238`: 1,673/1,673 unit/regression tests, 6/6 Signal Relay tests, browser smoke tests passed, PostgreSQL Telegram private-image integration passed, platform hardening passed and Pages deployment passed.
- Deployment recheck: Supabase reports `telegram-channel-bridge` v15 ACTIVE. Its deployed `index.ts` and `telegram-media.js` match the current `main` files byte-for-byte. Bundle SHA-256: `43204e0b0539d2949b4edfd21d0da4547082b27dd892a4c981604abf5aa06e40`.
- Current deployment verification: Supabase Edge Function `telegram-channel-bridge` v15 ACTIVE; deployed bundle SHA-256 `43204e0b0539d2949b4edfd21d0da4547082b27dd892a4c981604abf5aa06e40`, source commit `5b98abec99ca3cab8ba6b93e5cc535ad0780f238`. Production migration ledger is 194/194. CI passed 1,673/1,673 unit/regression tests, 6/6 Signal Relay tests, 3/3 browser smoke tests, PostgreSQL Telegram private-image/history integration, platform hardening and Pages deployment. No production bot users are linked, so a real account-linked round trip remains unverified.

- E2E activation context hardening: migration `20261218090742` enables RLS on `private.rim_e2e_activation_context`, revokes direct client-role privileges and preserves only trusted SECURITY DEFINER access. Isolated PostgreSQL integration passed.

- E2E FK hot-path indexes: migration `20261218091145` adds covering indexes for diagnostics conversation, key-change device/user, prekey target-user and scope-package sender-device foreign keys. Isolated PostgreSQL integration passed.

- RIN/Telegram FK indexes: migration `20261218091613` adds indexes for owner/actor/conversation/user references across RIN and Telegram integration tables. Isolated PostgreSQL integration passed.


- Channel administration audit: production table `channel_admin_action_log` deployed with append-only grants and channel-manager RLS; manager-only audit tab and action recording added in the application. This records client-confirmed actions and is not represented as a tamper-proof trigger-based audit.


## RIM Market production activation — 2026-12-27

- Applied production migrations: `20261227062836_rim_market_catalogue_v1`, `20261227062842_rim_market_escrow_v1`, `20261227062847_rim_market_completion_v1`, `20261227062849_rim_market_shipment_tracking_v1`, `20261227063022_rim_market_fk_indexes_v1`.
- Production verification: all six marketplace tables have RLS enabled; authenticated and anon roles have no direct table grants; Market RPCs are executable by authenticated and not anon; age-restricted products are excluded from public catalogue and checkout.
- Added 12 supporting indexes for marketplace foreign keys after the production performance advisor identified unindexed references. The Market schema contains no seeded seller, product, order or review data.
- The remaining local-only migration is the Telegram channel bridge `20261220003600`; `supabase db push` remains blocked.

- Cloudflare Workers Builds configuration is aligned with the repository: build `npm run build:cloudflare`, deploy `npm run deploy:wrangler`, production branch `main`, and the Wrangler target is the existing Worker `rim`. Preview deployment and live browser smoke are the remaining frontend activation checks.

- Cloudflare Workers Builds is configured to run `npm run build:cloudflare` and `npm run deploy:wrangler` against the existing Worker `rim`. Both production and manual preview builds currently return `skipped` because the repository connection has no GitHub App grant (`grant_id: null`). The Worker was last deployed on 2026-12-06. Reconnect Cloudflare's GitHub App to `dikijkot965-cpu/Rim` in Workers & Pages → rim → Settings → Builds; no production frontend deployment is claimed until the new build succeeds.


## Admin notification RLS policy consolidation — 2026-12-30

- PR #290 merged after Full project verification and the dedicated PostgreSQL 17 RLS integration job passed. Migration `20261230125741` is applied to production.
- Campaign access uses one SELECT predicate (active/started campaigns OR `manage_roles`) plus separate superadmin-only INSERT, UPDATE and DELETE policies. The former `FOR ALL` policy was split so active-campaign readers cannot inherit write access.
- Delivery reads use one predicate (own delivery OR `manage_roles`); the existing own-row INSERT boundary is preserved.
- Live `pg_policies` verification confirms one authenticated SELECT policy on each table. Supabase performance issues no longer report these tables under `multiple_permissive_policies`. Production migration parity is 228 applied / 230 local / 228 exact / 2 pending; `db_push_allowed=false`.
