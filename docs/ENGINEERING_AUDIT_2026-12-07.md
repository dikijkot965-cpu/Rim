# RIM engineering audit — 2026-12-07

## Scope and evidence

Repository: `dikijkot965-cpu/Rim`  
Default branch: `main`  
Audited main HEAD: `30ff7a481c9359bdc352af36ec8942163a1edab7`  
Source commit before generated browser bundle: `f74b9d05042dc1482e2bd6248098fab23ccb58a1`  
Application version: `4.1.8-iteration.210`

This is a read-only engineering audit plus a documentation snapshot. No production database, Storage object, Edge Function, RLS policy, migration ledger, or user data was modified. No application source code was changed in this audit.

Evidence collected:
- Enumerated all 73 currently existing remote branch refs.
- Compared all 72 non-main branch heads against the audited main HEAD using GitHub's commit comparison endpoint.
- Enumerated all 68 repository pull requests; none was open at the audit snapshot. Merged and unmerged closed PRs were distinguished.
- Enumerated all 20 existing Git tags and inspected the 10 most recent GitHub releases; the latest release is `v4.1.8-iteration.210`.
- Enumerated 1,128 commits reachable through the repository's default-branch commit listing (100 per page; final non-empty page contained 28 entries). Recent and relevant merge/feature commits were inspected in detail; this is not a claim that every historical commit diff was manually reviewed.
- Inspected the repository tree (1,413 entries; 135 source modules, 297 test files, 156 tracked SQL migrations, 8 GitHub workflow files).
- Inspected package scripts, README, module map, current-status/handoff documents, E2E scope and message services, selected security migrations, and high-risk branch/PR diffs.
- Inspected the latest main build job and its logs, plus the successful PostgreSQL security integration run for the E2E media guard.

The GitHub connection exposes remote repository state. It does not expose a developer's private/local branches or unpushed working tree. Deleted branch refs cannot be enumerated as current refs; relevant closed PR heads remain visible where GitHub retained them.

## Repository and branch inventory

Main is at `30ff7a481c9359bdc352af36ec8942163a1edab7`. The latest source verification/build ran on `f74b9d05042dc1482e2bd6248098fab23ccb58a1`; the subsequent main commit publishes the generated browser bundle.

All 72 non-main branches were compared with main. The full branch inventory at the snapshot:

```text
audit/e2e-multidevice-runtime-20261207
audit/e2e-multidevice-runtime-clean-20261207
docs/e2e-delivery-ci-snapshot
docs/e2e-release-deploy-snapshot
docs/e2e-sent-sync-ci-snapshot
docs/record-pages-deploy-and-build-retry
docs/refresh-e2e-security-status-20261207
docs/refresh-main-ci-snapshot-20261206
docs/refresh-main-verification-snapshot-20261206
docs/remove-self-referential-archive-hash
engineering/ci-artifact-retention-2026-12-06
feat/iteration-176-zladen-feed
fix/auth-controller-wiring-2026-11-25
fix/auth-entrypoint-load-order-2026-11-25
fix/e2e-direct-invitation-consent
fix/e2e-direct-invitation-consent-mainline
fix/e2e-direct-stable-message-id-contract
fix/e2e-group-create-rpc-wiring-20261206
fix/e2e-group-partial-delivery-warning
fix/e2e-invalid-scope-state-guard-20261207
fix/e2e-invitation-message-update-guard-20261207
fix/e2e-invitation-status-message-guard-20261207
fix/e2e-pending-plaintext-block-20261207
fix/e2e-primary-device-proof-20261207
fix/e2e-scope-repository-binding
fix/e2e-sent-sync-local-history
fix/e2e-sent-sync-local-history-v2
fix/flaky-device-lock-secret-test
fix/iteration-175-auth-feed-zladen
fix/iteration-185-mobile-e2e-feed
fix/iteration-186-chat-input-viewport-music
fix/lazy-load-e2e-app-bundle
fix/login-brand-marker-rim
fix/publish-split-app-chunks
fix/search-result-navigation-iteration-183
fix/telegram-fetch-and-module-readiness
hardening/rpc-null-guards-2026-12-06
import/iteration-125-ready
import/iteration-125
import/iteration-131
import/iteration-174-design-fixed
import/iteration-174
import/rim-iteration-178
iteration-175-auth-feed-zladen
iteration-179-stability
ops/e2e-sdk-bootstrap-20261121
performance/fk-supporting-indexes-20261206
performance/iteration-221-rls-policy-cleanup
performance/rls-redundant-policy-cleanup-20261206
performance/rls-user-achievements-policy-cleanup-20261206
quality/ledger-status-integrity-20261206
quality/rpc-contract-static-audit-20261206
release/iteration-183-final
release/iteration-183-final2
release/iteration-183-final3
security/e2e-activation-null-scope-guard-20261206
security/e2e-group-create-device-readiness-20261206
security/e2e-plaintext-media-guard-20261207
security/e2e-plaintext-media-guard-final-20261207
security/e2e-plaintext-media-guard-hardened-20261207
security/e2e-plaintext-media-guard-mainline-20261207
security/e2e-primary-device-link-proof-20261207
security/e2e-primary-device-link-proof-final-20261207
security/e2e-primary-device-link-proof-finalized-20261207
security/e2e-primary-device-link-proof-reviewed-20261207
security/e2e-primary-device-proof-release-20261207
security/e2e-relay-enabled-scope-guard-20261206
security/feed-internal-table-select-revoke-20261206
security/iteration-218-validation
security/iteration-219-validation
security/iteration-220-seed-rls-regression
security/rpc-null-scope-audit-20261206
```

### Branch disposition

**Already represented in mainline; do not cherry-pick blindly**
- PR #28: group creation routed through guarded RPC.
- PR #30: relay limited to E2E-enabled scopes.
- PR #33: client SELECT revoked from internal Feed tables.
- PR #34 and #36: redundant permissive RLS policy cleanup.
- PR #35: require ready devices before secret group activation.
- PR #37: supporting indexes for relay/poll composite foreign keys.
- PR #39: partial group delivery reporting.
- PR #42 and #43: sent-sync local history and stable direct-message IDs.
- PR #48: CI/artifact-retention changes.
- PR #49: RPC NULL guards and security audit.
- PR #58: primary-device approval proof client/server foundation (SQL and Edge deployment still staged).
- PR #59: direct invitation consent behavior.
- PR #66: E2E plaintext media and metadata guard (SQL remains staged).
- PR #67: pending-E2E plaintext send quarantine.
- PR #68: invalid/inconsistent E2E scope metadata fails closed.

**Historical snapshots; not safe merge bases**
- Iteration 125/131/174 imports, Iteration 175/179 snapshots, Iteration 183 release snapshots, and old auth/UI branches have large divergence from main.
- These branches may contain useful historical design or implementation evidence, but their full snapshots must not replace current modules or migrations.

**Needs targeted follow-up, not bulk merge**
- Multi-device audit branches document runtime and SDK integration gaps.
- Sent-sync branches are historical sources for code already represented by merged PR #42; compare individual functions before reusing.
- Performance and security branches that have merged PRs are retained as audit references, not candidates for a second migration application.
- Closed unmerged PRs #4/#5 and old Iteration 175 branches are stale.

No open PR was found in the 68-PR inventory at this snapshot.

## Tags and releases

The repository exposes 20 current tags, from `v4.1.8-iteration.183` through `v4.1.8-iteration.210` (not every iteration has a tag). The 10 most recent GitHub releases were inspected; the latest published release is `v4.1.8-iteration.210`, with ZIP and SHA-256 sidecar assets. The main build workflow has published a newer generated browser bundle, but this audit did not create a new application release version.

## Build and test verification

Latest relevant Actions:
- RIM build and verification: [47846115359](https://github.com/dikijkot965-cpu/Rim/actions/runs/47846115359), success.
- Pages build/deployment: [47846357519](https://github.com/dikijkot965-cpu/Rim/actions/runs/47846357519), success.

The build job completed all of these steps successfully:
- exact locked dependency installation;
- Signal SDK/browser-store verification;
- browser and Cloudflare asset build;
- pinned Playwright installation;
- required browser smoke tests;
- architecture and syntax checks;
- full unit/regression suite;
- Signal relay integration tests;
- source packaging and release-input staging;
- generated browser bundle and downloadable release publishing.

Log-confirmed test results:
- Unit/regression: **1,164 passed, 0 failed, 0 skipped**.
- Signal relay integration: **2 passed, 0 failed, 0 skipped**.
- Required Chromium browser smoke tests: **3 passed, 0 failed**.

The dedicated PostgreSQL security integration workflow [47839837897](https://github.com/dikijkot965-cpu/Rim/actions/runs/47839837897) also passed. It exercised staged trigger SQL, E2E plaintext media/Storage guards, the legacy-pending-message preflight rejection, and primary-device approval invariants in an isolated PostgreSQL test environment. This is integration-fixture evidence, not production migration deployment.

These results do not establish physical Android acceptance, a production two-account E2E session, full secondary-device lifecycle correctness, or a 10,000-user load capacity.

## Database and migration state

- Main contains 156 tracked production migration source files.
- The checked-in production ledger records 156 applied versions, 156 exact version matches, and zero missing local sources.
- `supabase db push` remains blocked pending full live-schema equivalence, migration replay, RLS/policy/trigger/grant and function-contract verification.
- There are 15 SQL files under `supabase/archive/unapplied/`. They are not part of the normal migration directory and must not be deployed as an undifferentiated batch.
- No database mutation was performed in this audit.

The 15 staged files at the snapshot include:
- seed-only vault/hook reconciliation;
- E2E secret-scope reconciliation;
- server-authoritative presence;
- anonymous default-privilege hardening;
- channel invite and spam-event hardening;
- admin analytics rewrite;
- seed-only session cleanup;
- RPC NULL/action validation;
- direct invitation consent guard;
- primary-device approval proof;
- E2E plaintext media guard;
- channel membership identity guard;
- E2E group privacy invariant.

The production ledger is internally reconciled, but this does not prove the live schema is identical to all local definitions.

### Live Supabase read-only revalidation

The connected production project `Императорский Мессенджер` is `ACTIVE_HEALTHY` on PostgreSQL 17.11.0.003. A fresh read-only MCP check during this audit confirmed:
- Production migration history: 156 entries, latest `20261206085934`; comparing the live versions with the checked-in ledger produced **156 exact matches, zero missing sources and zero repository-only versions**.
- No production migration or data mutation was persisted. Both staged E2E SQL files passed a transactional replay against the live schema and were explicitly rolled back before the follow-up catalog verification.
- Active Edge Function `rim-e2e-device-link` is version 1 and still uses the V1 account-identity approval challenge; it has no primary-key enrollment action or V2 device-bound approval proof.
- Active Edge Function `rim-e2e-relay` is version 2 and does not contain the V2 primary-device proof contract.
- Production schema lacks `device_link_approval_public_key` on both `rim_e2e_relay_devices` and `rim_e2e_device_link_requests`; the primary-device proof migration is therefore definitely not applied.
- There are currently 2 active, enabled, registered relay devices; both occupy slot 1, and no account has multiple active registered devices. No secondary slot is currently live. The not-yet-deployed primary-device proof remains a release-blocking authorization requirement before device linking is enabled.
- Current pending E2E group snapshot: 2 private groups, 27 legacy plaintext messages, and 1 plaintext reaction. None of the 27 messages has an encryption version or encrypted payload; each group currently has one member. Merged PR #70 changes the staged preflight to inventory and retain these historical rows while installing quarantine guards; it blocks new plaintext writes and keeps activation blocked until reconciliation. This remains staged and is not deployed production behavior.
- Current secret direct invitation snapshot: 4 required-E2E direct conversations without acceptance rows, and 0 messages in those unaccepted conversations. There are 11 unexpired pair-scoped relay envelopes matching those participants, 5 still undelivered. Keep cancel/decline blocked until the envelopes can be safely reconciled.
- Supabase's table advisor marks `private.rim_e2e_activation_context` as a **critical RLS-disabled finding**. Catalog inspection confirms RLS is off and there are no policies. A separate privilege check found no `anon` schema usage or table privileges, and no `authenticated` table privileges (although `authenticated` has schema USAGE). This reduces direct Data API exposure at this snapshot, but does not remove the defense-in-depth gap. Do not auto-enable RLS: first review every SECURITY DEFINER path and the intended transaction-local access pattern, then add a narrowly scoped policy or keep direct grants revoked.
- Current Supabase advisors: leaked-password protection disabled (1); authenticated-executable SECURITY DEFINER functions (69); multiple permissive policy warnings (14); unindexed foreign keys (96); RLS-enabled tables with no policies (53); unused indexes (136). A direct catalog query counted 126 SECURITY DEFINER functions, all 126 with an explicitly pinned search_path and zero executable by anon. The 69 authenticated-executable functions still require semantic authorization review; sampled superadmin RPCs explicitly check the caller's superadmin role. These findings require targeted review, not bulk revocation.

## P0/P1 security findings and deployment blockers

### 1. E2E plaintext media guard — quarantine implementation merged; production deployment pending

PR #66 is merged. The staged migration `20261207040000_rim_e2e_plaintext_media_guard.sql` adds server-side guards for Storage upload/update, messages, attachments, voice metadata, reactions, polls, channel posts, comments, scheduled posts and wallpapers.

The read-only production snapshot recorded:
- two pending E2E groups with 27 messages;
- 18 messages with plaintext sticker/forward metadata;
- one plaintext message reaction in a pending group.

PR #70 is merged. Its revised staged preflight inventories and retains historical pending messages/reactions while installing quarantine guards; it does not encrypt or rewrite those rows. The guard still rejects invalid plaintext in required scopes and unsupported side-table records, and its activation trigger prevents a pending scope with legacy history from becoming required. PostgreSQL 17 security integration passed (run 47854693207). The full build/regression workflow passed (run 47854693237: 1,164/1,164 tests, 2/2 Signal relay tests, browser smoke, architecture/syntax checks and packaging). Post-merge main verification passed (run 47855225144); Pages deployment passed (run 47855224074), and the existing `v4.1.8-iteration.210` release assets were refreshed. Both staged E2E SQL files were also replayed in an explicit production-schema transaction and rolled back; a follow-up catalog check confirmed 156 migrations remain installed, the two pending groups/27 messages/one reaction remain unchanged, and no staged guard triggers persisted. No production migration has been applied.

### 2. Pending E2E group visibility

A fresh production catalog review found that `rim_group_update_settings()` can change `conversations.is_private` without checking `e2e_mode`. The exposed-schema policy `Public groups are discoverable` makes a group discoverable when that flag becomes false. The separate message SELECT policy still requires conversation membership, and `rim_group_join_public()` explicitly rejects pending/required E2E groups; the active member-add trigger also blocks adding members. Therefore this finding establishes a public-metadata visibility downgrade, **not evidence that chat message bodies are readable by non-members**.

The staged `20261207_e2e_group_privacy_invariant.sql` prevents pending/required groups from being created public or changing visibility/type while E2E remains active. PR #70 merged a PostgreSQL integration fixture for the trigger. The SQL remains staged and is not yet deployed.

### 3. Pending secret direct invitations

PR #59 is merged. Production snapshot:
- four secret direct invitations without acceptance rows and without chat messages (fresh live snapshot; the earlier audit snapshot had three);
- 11 unexpired pair-scoped relay envelopes match the involved participants, five undelivered.

Because those envelopes are pair-scoped and do not identify a conversation, cancellation/decline must not delete a conversation while unexpired envelopes may still belong to it. The direct-invitation migration remains staged. Recheck current state before deployment.

### 4. Primary-device proof and multi-device E2E

PR #58's primary-device approval foundation is merged in main:
- per-device non-exportable Ed25519 approval key;
- primary device 1 enrollment and proof;
- V2 approval challenge bound to account, request, slot, expiry, token, envelope hash and secondary-device public key;
- server-side key recheck and one-time link state.

But the new SQL migration and updated `rim-e2e-device-link` / `rim-e2e-relay` Edge Functions have not been deployed to production. The feature flag remains off.

The active Signal runtime still initializes device ID 1. The Supabase link client is a validated API adapter, not the complete SDK-compatible provisioning/identity-transfer coordinator. Secondary-device local-store selection, account/device namespace isolation, reconnect, revocation and full two-device acceptance remain incomplete.

Do not describe RIM E2E as multi-device-ready. Do not enable the feature flag before deploying both Edge Functions and the migration in the documented order and passing controlled acceptance.

### 4. Other production security follow-ups

The fresh Supabase advisor snapshot reports:
- leaked-password protection disabled;
- 69 authenticated-executable SECURITY DEFINER functions requiring semantic authorization review;
- 14 multiple-permissive-policy warnings;
- 96 unindexed foreign-key warnings;
- 53 RLS-enabled tables without policies (some may be intentionally inaccessible);
- 136 unused-index warnings requiring workload-aware review.

The advisor also flags `private.rim_e2e_activation_context` as critical because RLS is disabled. The current catalog confirms no `anon` schema/table privileges and no `authenticated` table privileges, but the table has no policies and remains a defense-in-depth issue. Do not apply the advisor's one-line RLS remediation blindly: the table is used by activation transaction context, so its legitimate server-side access path must be reviewed first. Six owner-managed anonymous default-ACL entries were recorded in the previous production audit and should be rechecked separately.

## Architecture and product state

The codebase has a layered structure with core, domain, application, infrastructure, composition, security/E2E and legacy compatibility layers. The module map identifies 135 source modules. Legacy code remains in the repository, even though no legacy script tags remain in the HTML entrypoint; retirement still requires feature parity and integration coverage.

Important boundaries:
- E2E direct messages and private groups/channels use Signal SDK 14.7.0 and the RIM relay boundary.
- Group fan-out currently uses pairwise Signal messages; it is not native Sender Key group messaging.
- E2E voice/audio and secret-channel media remain unsupported.
- Local Signal-store encryption is not protection against same-origin XSS or compromise of the browser profile.
- The 10,000-concurrent-user objective is a design target only; no load test establishes that capacity.
- Search does not yet provide local encrypted E2E history search.
- Physical Android testing and production two-account acceptance remain separate release gates.

## Prioritized engineering backlog

### P0 — deployment and data integrity
1. Recheck current pending E2E data and invitation/relay state using read-only production queries.
2. Deploy the merged quarantine/privacy guards only after full schema diff, PostgreSQL replay, policy/grant comparison and a fresh production preflight.
3. Define a reversible, auditable reconciliation procedure for legacy pending-group plaintext metadata before any pending-to-required activation; preserve user data and evidence.
4. Revalidate `private.rim_e2e_activation_context` RLS and all SECURITY DEFINER access paths.

### P1 — E2E correctness
1. Deploy primary-device proof Edge Functions and migration in the documented order, then test a controlled account before enabling the feature flag.
2. Choose one SDK 14.7.0-compatible secondary-device provisioning design; write the versioned wire contract before implementing it.
3. Implement identity transfer without exporting private identity keys to the relay; bind local stores and all mailbox/prekey operations to the validated device slot.
4. Add online/offline, restart/retry, duplicate redemption, cross-account, revocation and device-slot recovery integration tests.
5. Reconcile pending direct invitations and pair-scoped envelopes before deploying invitation cancel/decline migration.
6. Deploy the reviewed quarantine version of the plaintext media guard after its migration replay/schema checks pass; do not require deleting legacy pending history, and keep activation blocked until reconciliation.

### P2 — quality, performance and security
1. Complete the semantic review of authenticated SECURITY DEFINER functions and owner-managed default privileges.
2. Review the 96 historical FK-index warnings against the current catalog; add only indexes supported by query plans and write-cost analysis.
3. Add load tests for conversation lists, Realtime fan-out, relay throughput, group fan-out, storage and RLS hot paths.
4. Add real-device Android acceptance and production two-account acceptance as explicit release gates.
5. Complete E2E audio/media and local encrypted-search design without plaintext fallback.

### P3 — product expansion
Continue feed, voice, media, drafts, folders, polls, scheduling and RIN integration only after P0/P1 correctness and reliability gates are satisfied.

## Audit limitations and next action

This session performed broad repository inventory, full remote-branch comparison, PR/commit metadata review, targeted high-risk source/migration review, and verification-log inspection. It did not execute a local checkout or run npm commands in a local Node environment; test claims above are taken from the actual GitHub Actions job logs. It did not mutate production Supabase.

The next engineering action should be a focused P0/P1 workstream, beginning with read-only revalidation of the E2E legacy-data blockers and production RLS/SECURITY DEFINER findings. Do not deploy staged SQL as part of a documentation or client-only change.


## Addendum — E2E device-link Base64URL canonicalization (2026-12-07)

A review of the primary-device proof flow found that the browser client and `rim-e2e-device-link` Edge Function checked Base64URL alphabet and decoded byte length but did not require canonical encoding. Base64 decoders may ignore unused trailing bits, so different strings can represent identical public-key bytes. Because duplicate approval-key checks compare the stored string, an alternate representation could bypass the intended duplicate-key invariant.

PR #71 fixes this at three boundaries:

1. The browser client validates each protocol Base64URL field by decoding and re-encoding it, and rejects any non-identical result before making a request or signing an approval/redeem challenge.
2. The Edge Function applies the same canonical decoder to addresses, X25519/KEM keys, approval public keys and signatures. The existing SDK identity public-key decoder is deliberately kept separate because that stored value is not guaranteed to use the URL-safe alphabet.
3. The staged SQL migration adds canonical round-trip CHECK constraints for primary and pending secondary approval public keys, so service-role writes cannot persist alternate textual encodings.

The unit regression uses byte-equivalent aliases; the PostgreSQL integration test proves that both primary-device and pending-secondary approval-key columns reject those aliases. PR CI passed with 1,166/1,166 unit/regression tests, 2/2 Signal relay tests, browser smoke tests, architecture/syntax checks and the PostgreSQL security integration workflow. The modified migration also replayed successfully against the current production schema inside a transaction that was rolled back.

Merge: PR #71, commit `7844f4d58f3f587529daadebbce24a5a8a9a1a57`. This is a repository fix only. The primary-device proof migration remains in `supabase/archive/unapplied/`; it has not been deployed, and the feature flag remains disabled. No production data or schema was changed.

## Addendum — RIM-native secondary-device runtime and encrypted media (PR #73)

The implementation branch now contains a RIM-native device-transfer coordinator rather than attempting to call the SDK hosted-provisioning API through the incompatible custom RIM Edge Function. The transfer uses an ephemeral X25519 + ML-KEM-768 envelope, AES-256-GCM authenticated context, primary-device Ed25519 approval, a non-exportable local wrapping key, expiry-bound receiver records, and strict account/device-slot validation. Signal identity key pairs are checked for public/private consistency before import. The SDK remains pinned to 14.7.0; the SDK hosted provisioning protocol is not being impersonated.

The branch also adds:
- device-scoped Signal group-state persistence and transfer of private-group master-key material;
- Signal media payload support in the local encrypted message store;
- AES-256-GCM image and voice encryption before Storage upload, with the content key and descriptor carried only inside Signal messages;
- a dedicated opaque .bin Storage namespace, a member-scoped read policy, and rejection of legacy plaintext media paths in E2E-required scopes;
- local download/decryption UI with authenticated sender/conversation/message binding and in-memory plaintext-buffer wiping.

Group text/media delivery remains pairwise Signal fan-out, not a single Sender Key group ciphertext. Historical chat/media history is not transferred to newly linked devices. Document attachments, polls, private-channel media, and other unsupported payload paths remain fail-closed. The branch does not establish production two-device readiness, Android acceptance, or load capacity.

The four E2E SQL migrations in PR #73 are not applied to production. The primary-device proof feature flag remains off. No production database mutation or Edge Function deployment is included in this branch; deployment requires a separately reviewed migration/Edge rollout and controlled two-device acceptance.

