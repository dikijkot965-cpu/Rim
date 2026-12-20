## Group directory least-privilege correction — 2026-12-18

- Applied `20261218194317_rim_public_group_directory_read_rpc`. The client now reads the catalogue through an authenticated-only SECURITY DEFINER RPC returning a minimal public-group projection and caller membership state.
- No new table grants were added. `authenticated` has no SELECT on `conversations`; the existing `conversation_members` SELECT grant remains protected by its `is_conversation_member(conversation_id)` RLS policy. The catalogue client reads neither table directly. Live checks: anon EXECUTE=false; authenticated EXECUTE=true.
- The RPC enforces non-private/non-secret and non-pending/non-required-E2E scope, requires a valid auth UID, clamps search/page parameters and uses an empty search_path.
- Migration parity: 212/212/212. Broad db push remains disabled pending full schema and policy equivalence checks.

## Group discovery continuation — 2026-12-18

- First public group catalogue slice is now in the RIM client: server-side title/description search, 100-row pagination with deduplication, membership-aware cards, optional signed avatars, open/join actions and entry from the community-creation modal.
- Join mutations continue through the existing authenticated RPC; the new directory repository is read-only. Production RLS and the hardened join RPC exclude secret and pending/required E2E groups.
- Tests are added for repository privacy filtering, membership lookup, avatar signing, escaped rendering, search and asynchronous action behavior. Categories, geography and cross-group networks are not yet implemented.

## Security continuation — public group discovery privacy — 2026-12-18

- Applied production migration `20261218193024_rim_public_group_secret_scope_guard`. Public discovery now excludes secret and pending/required E2E groups in the active `conversations_read_access` policy; member and creator access remains unchanged.
- `rim_group_join_public` independently rejects secret and pending/required E2E groups under row lock, preserves the group-ban check and remains idempotent. Production grants: anon EXECUTE=false; authenticated EXECUTE=true.
- Live data check found zero public secret groups and zero public pending/required E2E groups. This is preventive hardening, not a report of existing exposure.
- Production migration parity: 211 applied / 211 local SQL sources / 211 exact matches. Broad db push remains disabled pending full schema and policy equivalence checks.

## Engineering continuation — 2026-12-18

- Custom bot runtime code now has bounded graceful shutdown and non-overlapping fair pagination. Root verification includes a dedicated Node syntax check for the isolated runtime. This is source-level readiness only; the dedicated host is still not provisioned and queued bot updates remain unprocessed.
- Zlydia E2E scope hardening `20261218153228` and install-scoped statistics `20261218154535` are applied and tracked as executable migrations. Isolated PostgreSQL 17 tests cover E2E/secret exclusion plus the positive installed-group and negative uninstalled-group statistics paths. Broader release acceptance remains open.
- The migration history has advanced to 210 applied versions, latest `20261218154535`. Live catalog verification confirms the active statistics trigger uses both scope and installation guards; API roles cannot invoke it directly. The custom bot runtime host remains unprovisioned.
- An intermediate platform-hardening run failed during the brief source/ledger promotion window. The production ledger, architecture map and executable SQL inventory now agree at 210/210. Full build run 3458 passed on application commit `86e77ca71a55aaacf75ea348c5f8159fc84b40e3`: 1,865/1,865 unit/regression, 6/6 Signal Relay and browser smoke 3/3. Platform hardening 775 and security SQL integration 698 (28/28 steps) passed; Pages deployment 3029 succeeded.

# RIM — Production Readiness Tracker

## Live evidence addendum — 2026-12-18

Verified against the connected production project and current GitHub mainline:

- Production migration ledger: 210 applied migrations, 210 local SQL sources and 210 exact version matches. The latest applied version is `20261218154535_rim_zladen_member_stats_install_scope`; `db_push_allowed=false` remains intentional pending live-schema diff, local replay and function/RLS/policy equivalence checks; no broad schema push was attempted.
- Zlydya: the Russian-first command runtime, automatic reply-parent trigger, plural trigger aliases, onboarding-copy update and group-analytics RPC are applied in production under migrations `20261218083541`, `20261218084124`, `20261218084224`, `20261218085319` and `20261218085334`. The analytics RPC uses `auth.uid()`, permits only the group creator/owner/admin, rejects pending/required E2E and secret groups, and exposes no direct SELECT on its underlying moderation/stat tables to API roles. The E2E scope guard `20261218153228` and installed-group statistics guard `20261218154535` are also applied. Separate profile/owner-navigation SQL remains source-only under `supabase/archive/unapplied/` until isolated validation and explicit deployment.
- RIN: `rim-rin` ACTIVE v17; deployed `index.ts` and `feedback.js` match main byte-for-byte. Shared analysis requires unanimous participant read consent; background capture separately requires unanimous background-read consent. Two-account revocation acceptance is still open.
- E2E server contract: `rim-e2e-device-link` ACTIVE v3 and `rim-e2e-relay` ACTIVE v4, both `verify_jwt=true` and byte-for-byte equal to main. Production contains the primary-device approval-key migration and both approval-key columns. Real two-account/device acceptance, Android WebView storage recovery, revocation propagation and independent cryptographic review remain open.
- Legacy E2E directory privilege lockdown: migration `20261217200146` is applied in production and committed to main. Authenticated clients retain SELECT but no longer have INSERT/UPDATE/DELETE on the legacy device, signed-prekey, one-time-prekey or key-change-event tables; `anon` has no DML, and service-role DML remains intact. This closes a dormant direct-table mutation surface; it does not certify end-to-end cryptographic acceptance.
- Latest full build/verification run `50332383268` (run 3462) passed on application commit `36cc08514868a9b63e48ed4376c6ac30e2d6187b`: 1,865/1,865 unit/regression tests, 6/6 Signal Relay tests, browser smoke (3/3), architecture/syntax checks, Cloudflare build/package, Docker image build and container smoke all passed. Platform hardening run 775 passed; security SQL integration run 698 passed all 28 steps; Pages deployment run 3033 succeeded. Release publishing was skipped. Android physical-device/emulator acceptance remains open.
- Android: APK assembly passed; Android 15 emulator launch remains in progress. No completed emulator smoke result or physical-device acceptance is claimed.
- Music API container success does not establish media rights. Only official playback and provider-authorized downloads are acceptable; protected catalog audio extraction is not approved for production.
- Security inventory recheck (2026-12-18): 191 public `SECURITY DEFINER` functions; 104 are executable by `authenticated`, zero by `anon`; all 191 have explicit `search_path`; 102 of the 104 authenticated-executable functions reference `auth.uid()`; the other two are read-only catalog functions (`rim_bank_list`, `rim_exchange_list_markets`); no dynamic SQL markers were found. This is a static inventory, not proof of correct authorization semantics. The 103 callable functions remain a per-function review queue.
- Table privilege recheck (2026-12-18): 228 tables across `public`, `private` and `rim_private`; 227 have RLS enabled. The only RLS-disabled table is internal `private.rim_e2e_activation_context`; no table privileges are granted to `anon`, `authenticated` or `service_role` on that table. There are 89 RLS-enabled tables without policies, and zero of those have direct `anon`/`authenticated` table privileges. This is consistent with the private-schema / service-RPC access model; it does not replace function-level authorization review.
- Explicit RLS advisory follow-up: Supabase's live table inventory flags `private.rim_e2e_activation_context` because RLS is disabled. A direct catalog ACL check confirms `anon` has no `private` schema USAGE; `anon`, `authenticated` and `service_role` have no table privileges; the only table ACL entry is the PostgreSQL owner. This means the API roles are currently blocked by schema/ACL, but the missing RLS remains a defense-in-depth gap and the platform advisory must not be ignored. Proposed remediation SQL (not executed): `ALTER TABLE private.rim_e2e_activation_context ENABLE ROW LEVEL SECURITY;`. Before applying it, review any privileged function consumers and define the intended access policy; enabling RLS without policies can block required access.
- Supabase advisors (2026-12-18): security — 90 RLS-enabled/no-policy informational findings, 104 authenticated-executable `SECURITY DEFINER` warnings, one `pg_net`-in-public warning and leaked-password protection disabled; performance — 23 unindexed foreign keys and 259 unused-index observations; health — no findings. Do not bulk-revoke function grants or drop unused indexes without semantic and workload review.
- Edge Function source/deployment comparison (2026-12-18), all seven deployed functions with `verify_jwt=false` inspected: `telegram-auth`, `rim-rin`, `rim-account-security` and `rim-mcp` matched `main` byte-for-byte; `rim-bot-api` differed only in local variable naming/formatting and is functionally equivalent. Two material drifts were corrected by controlled production deployments from exact main sources: `telegram-channel-bridge` v15 → v16 (webhook idempotency via `getWebhookInfo`, Telegram `retry_after` handling, network/timeout classification; both `index.ts` and `telegram-media.js` now match main) and `rim-id` v13 → v14 (bounded 32 KiB streaming request parsing plus explicit 413/400 error mapping). Post-deploy `get_edge_function` verification confirmed both are ACTIVE, retain their existing `verify_jwt=false` setting, and match main byte-for-byte. The existing route-level authentication remains in place (RIM JWT, Telegram OIDC/webhook secret, bot token or MCP token as applicable). Public HTTP smoke tests for OIDC/JWKS and real Telegram webhook delivery were not completed; user-facing acceptance remains open.
- Edge Function index-source reconciliation (2026-12-18): all 15 ACTIVE functions were enumerated and their `index.ts` sources compared against current main. `rim-bot-manage` was the remaining material source drift: the deployed and main username validation error message incorrectly described the accepted regex bounds. Main now reports the actual 6–22 character range, and production is ACTIVE v5 with `verify_jwt=true`; post-deploy retrieval confirmed byte-for-byte source parity. This was a response-message correction, not a change to the accepted username pattern. The Telegram Bridge auxiliary `telegram-media.js` file was also separately verified against main after its v16 deployment. The `rim-bot-api` index remains functionally equivalent but not byte-identical due to formatting/local variable names; no deployment was needed.
- Music catalog contract cleanup (2026-12-18): catalog search is intentionally YouTube Music-only; the current API adapter rejects nonzero offsets and returns at most 50 results. The UI no longer advertises an unreachable “show more” action or keeps dead pagination state. Audius playback/download adapter remains available for explicitly supported legacy/provider records; it is not silently used as a fallback when YouTube Music search is unavailable. YouTube Music playback remains through the official embedded player, and RIM does not extract/download protected YouTube audio. The latest completed full verification on ancestor commit `8dc8456f8f80cb9254d649cc2c590df53afddb81` passed; the newer main HEAD `1e67bfbe0af5e17cd71b01380990145e611a3ebd` remains pending its active workflow.
- Supabase Auth leaked-password protection remains disabled. The `pg_net` extension-in-public warning and `net` schema grants require a separate platform configuration review; the Data API exposure of `net` was not verified.
- GitHub reports `main` unprotected. Direct-main development remains the configured workflow; release governance still needs a controlled administrator path and required verification checks.
- Release provenance audit: 33 GitHub Releases were enumerated. Published tag `v4.1.8-iteration.242` resolves to commit `96126dab51161de4f79797b281b0b36f12da59d8` (tree `5085c56f`), while Release metadata names `174bd5de811b95d7349a650bbddaddf9bced3c40` (tree `81b08c38`); the commits differ by 382 commits. The historical tag was not rewritten. Future releases must verify tag SHA, selected source SHA and uploaded artifact checksum before publication.
- Documentation reconciliation: README now records the verified 208/208 production migration ledger and latest version `20261218113046`. The current `main` documentation update is not a release; publisher/deployment success must not be inferred from a documentation commit.

**Release decision: NO-GO.** Do not create a new release tag until the current full regression and Android emulator runs finish successfully, two-account E2E/RIN acceptance is completed, backup/restore is rehearsed, and Auth/media-rights/financial-compliance gates are resolved.

---

Snapshot date: 2026-12-18
Repository: dikijkot965-cpu/Rim
Audited main baseline before this evidence addendum: 14fb9833f44b5000fea8ca1b4967d942bb9db003
Production Supabase project: xxvcsaomkyknudoaixbs (PostgreSQL 17.11)

This is an evidence ledger, not a declaration that RIM is production-ready. A status is only green when its stated evidence exists for the exact current release candidate.

## Release decision

**Current decision: NO-GO for general-availability release.** The app has a substantial working codebase and automated CI, but live user acceptance, recovery validation and some security configuration remain incomplete.

## Verified baseline

| Area | Evidence on 2026-12-17 | Status |
|---|---|---|
| Main build | RIM build and verification run 50122157828 passed on source commit d5873e2f7d0e8d14c0180a75c07032fa40f53472; publisher completed. Main subsequently advanced to 174bd5de811b95d7349a650bbddaddf9bced3c40 | Verified for this snapshot |
| Platform hardening | Workflow 50122157882 passed on d5873e2f7d0e8d14c0180a75c07032fa40f53472 | Verified for this snapshot |
| E2E CI | Latest successful E2E run in the inspected history is on 117a2c92b3e70d272587c20ce48f716ed632bbf4, not the current main HEAD | Re-run required |
| Production migration parity | 196 live migrations; repository migration ledger records 196/196 exact matches | Verified snapshot; recheck candidate |
| Supabase Auth leaked-password protection | Advisor reports disabled | Open security gate |
| SECURITY DEFINER inventory | 103 public functions executable by authenticated; 0 executable by anon; 101 reference auth.uid(); 2 are read-only public catalog functions; 0 dynamic SQL markers; all have an explicit search_path setting | Inventory complete; semantic review remains |
| Supabase advisors | Security warnings: leaked-password protection, authenticated SECURITY DEFINER exposure inventory, pg_net extension in public; performance and health warning queries returned no findings | Open |
| Edge Functions | 15 functions are ACTIVE. Seven have verify_jwt=false and require explicit route-level authentication review | Open |
| Telegram channel bridge | Production function is ACTIVE v15; no linked Telegram users or channel mappings were recorded in the latest repository acceptance notes | Live acceptance required |
| Push | rim-push ACTIVE v11; VAPID secret presence/value was not verified; physical background delivery not certified | Open |
| Android | Emulator workflow exists; physical-device acceptance is not evidenced | Open |
| Load | k6 suites are staging-only; no 10,000-VU run is claimed | Open |
| Backup / restore | No end-to-end restore drill evidence found in the inspected release records | Open |
| Main governance | GitHub reports main unprotected; available GitHub connector can inspect but not change repository protection settings | Open operator action |

## Supabase project identity and scope

Two Supabase projects are connected. The RIM Messenger database used by the current application migrations and production security report is xxvcsaomkyknudoaixbs (196 migrations, 15 active Edge Functions). The separate rmfjdzlybnuxywnqhcaj project contains RIM Studio rendering/MCP tables (17 migrations and 9 listed public tables) and was not modified. No database or project setting was changed during this audit.

## Security function inventory

The 103 authenticated-executable SECURITY DEFINER functions are not 103 confirmed vulnerabilities. The live catalog snapshot found:

- 0 anon-executable functions in this inventory.
- 101 function definitions reference auth.uid().
- 2 catalog-read functions without auth.uid(): rim_bank_list() returns active bank catalog data; rim_exchange_list_markets() returns active/paused market catalog data. Their intended public visibility must remain explicit and covered by tests.
- 0 definitions containing a dynamic EXECUTE marker in the static scan.
- 0 functions without an explicit search_path setting. An empty search path is still an explicit setting; it is safe only when all object references are schema-qualified.

The scan does not prove correct authorization semantics. Review each function's arguments, table scope, row ownership, role checks, return columns, error paths, locking and grants. Do not blanket-revoke EXECUTE: authenticated RLS helper calls and app RPCs may intentionally require it.

Reproduce the inventory with supabase/diagnostics/rim_production_security_function_inventory.sql against a read-only connection.

## Release provenance defect and correction

Verified before this audit's source change:
- Git tag `v4.1.8-iteration.242` resolves to commit `96126dab51161de4f79797b281b0b36f12da59d8`.
- GitHub Release metadata for that tag advertises `target_commitish=174bd5de811b95d7349a650bbddaddf9bced3c40`.
- These are different commits. The Release metadata had been retargeted while the immutable Git ref remained unchanged; this is a confirmed release-provenance mismatch.
- The previous publisher used `gh release upload --clobber` and `gh release edit --target`, allowing existing release assets and metadata to be overwritten.

The release publisher in main now fails closed when either the Release or Git tag already exists, does not use asset clobbering or retarget existing releases, fetches the newly created tag, and compares its resolved commit with the intended published commit. Regression tests cover the immutability contract. The publisher also requires an explicit `[release]` commit marker; ordinary main pushes cannot publish a Release, and `[skip-release]` remains a hard veto. The historical v242 tag and Release are intentionally not rewritten. No new v243 tag or Release is created by this source-only correction; a new release version must be selected and verified separately. The release change is not considered accepted until the current-main build and platform-hardening workflows complete successfully.

## RIN shared-conversation privacy finding and source remediation

### Finding

The production `rim-rin` Edge Function was inspected live at ACTIVE version 16. Its shared-analysis path used the requesting participant's `read_enabled` consent as the gate for reading the conversation transcript, including messages authored by other participants. Background context capture had the same one-participant consent weakness. Secret chats and E2E-encrypted messages were already excluded, but that did not resolve the shared-chat consent gap.

### Source remediation committed to main

- `getSharedConversationConsentStatus` enumerates all non-bot conversation members and their per-user consent records. Exact row counts are checked; incomplete or truncated membership/consent results fail closed.
- On-demand shared analysis requires every human participant to have `read_enabled=true`, and rechecks consent after loading plaintext rows.
- Cached background context is included only when every participant has both read and background-read consent.
- Background capture requires unanimous read and background-read consent, then rechecks after the upsert. If consent changed during capture, the conversation-wide cache is purged.
- Revoking read consent or background-read consent purges every cached copy for that conversation, not just the requesting user's copy.
- The shared-chat listing reports effective all-participant consent state and consent counts rather than reporting only the requesting user's setting.
- Regression coverage is in `tests/rin-shared-consent.test.js` and the updated `tests/rin-shared-chat-on-demand.test.js`.

### Production boundary

The live production Edge Function is ACTIVE v17, and its 59,606-byte entrypoint was verified byte-for-byte identical to `supabase/functions/rim-rin/index.ts` on `main`. The live version enforces unanimous per-participant read consent, separately enforces unanimous background-read consent, rechecks after reads/capture, and purges shared context after revocation. This resolves the earlier source-not-deployed finding; two-account and revocation acceptance tests remain required before release sign-off. The live schema already contains the per-user consent columns; no SQL migration was needed or applied. No user messages were read during this audit.

## RLS and advisor-warning interpretation

- The 89 application-table “RLS enabled, no policy” findings comprise 73 `public`, 15 `rim_private`, and 1 `private` table. All 89 had zero direct table privileges for both `anon` and `authenticated`; they are default-deny, not 89 confirmed exposures.
- No `public` tables were found with RLS disabled.
- The advisor reported 41 unindexed foreign keys and 243 unused indexes. Neither set should be changed in bulk: index candidates need table-size, query-plan and workload review first.
- Three public-schema default-ACL records are owned by `supabase_admin` and include default grants to API roles. Existing objects were not changed. Before future objects are created under that owner, confirm the migration execution role and whether those defaults are intended.
- `pg_net` is installed in `public`; relocation was not attempted because extension dependencies and Supabase-managed behavior require a separate migration review.

## Optional Music API sidecar

- `services/music-api` is a separate optional Python service, not part of the static Cloudflare deployment and not deployed to production.
- YouTube Music search and YouTube inspection return descriptive metadata only. The API does not expose media formats, signed stream URLs, cookies or third-party download endpoints.
- FFmpeg conversion accepts user-supplied audio only and is disabled by default. It has a 25 MiB upload cap, a 64 MiB FFmpeg file-size cap, a 60-second timeout and a two-process semaphore.
- CI now builds the actual service container, checks FFmpeg inside that container and smoke-tests its health endpoint. A green run on the exact current main commit is still required.
- Before any production rollout, add a distributed edge rate limit, an explicit authentication/proxy decision, production CORS allowlisting, HTTPS, monitoring and abuse controls. The current in-process IP limiter is not a distributed rate limiter.
- Before enabling conversion in production, replace the buffered subprocess collection with a strictly bounded streaming output reader; keep conversion disabled until that hardening is complete.

## P0 — release blockers

1. Re-run the full build, required browser smoke, E2E, SQL integration and platform-hardening suites on the exact release candidate commit.
2. Complete semantic review of all 103 authenticated-executable SECURITY DEFINER functions; add targeted tests for ownership, membership, superadmin and cross-account denial paths.
3. Enable Supabase Auth leaked-password protection through supported project Auth settings and verify the advisor clears. The connected tools do not expose this setting for modification.
4. Review the seven verify_jwt=false Edge Functions and document the route-level authentication mechanism for every public route. Keep webhook/OIDC routes custom-authenticated only where that behavior is deliberate.
5. Complete two-account and revocation acceptance for the already deployed RIN v17 unanimous-consent implementation; verify that revoked consent purges shared context.
6. Complete two-account and multi-device E2E acceptance, including device revocation, stale prekeys, offline delivery, replay/idempotency and media boundaries.
6. Fix GitHub repository governance in settings: protect main, require PRs and successful build/E2E/security checks, and disallow force-push/deletion.
7. Publish only a new immutable release tag whose commit and artifacts match the tested candidate.

## P1 — operational and product acceptance

1. Run real linked-account Telegram tests: link/unlink, source channel admin permissions, webhook delivery, duplicate updates, media, retry-after and no duplicate publication.
2. Verify Web Push VAPID configuration and background delivery on physical Android devices.
3. Execute a documented backup restore drill and record RPO/RTO, including the limits of E2E key recovery.
4. Run k6 only against isolated staging. Establish workload and SLOs before scaling; do not stress production or create a billable Supabase branch without cost approval.
5. Validate message ordering, retries, rate limits, large media, offline recovery, account switching and stale asynchronous response rejection in a real browser/device matrix.
6. Add monitoring and alerts for auth failures, Edge Function 5xx/latency, Postgres saturation, Realtime disconnects, Storage failures and notification delivery.
7. Review privacy, account deletion/export, retention and incident-response documentation.
8. Do not deploy the Music API sidecar until authentication/edge rate limits and bounded conversion output are implemented and the exact container has passed CI.

## P2 — engineering maturity

- Finish the remaining classic bootstrap/compatibility migration only behind behavior-preserving tests.
- Add a typed API contract for Edge Function request/response payloads.
- Add dependency/license and secret scanning to the release pipeline.
- Record p50/p95/p99 latency, error rate and saturation thresholds for the critical messaging workloads.
- Keep release notes, BUILD_INFO, package version, lockfile, runtime version, module map, tag and archive synchronized.

## Repository inventory snapshot

- 103 remote branch refs were enumerated; all 102 non-main branch heads were compared with the captured main baseline. GitHub does not expose private local branches or deleted refs as current refs.
- 96 pull requests were enumerated, including closed and unmerged records. Three were open at the snapshot: #96 (Telegram), #93 (mobile navigation), and #88 (banking contracts). Their heads are divergent from current main and are not safe for bulk merge.
- The production-readiness branch was reviewed selectively. Its release-publishing fix and read-only security inventory are useful; its package-version bump and stale release metadata were not copied.
- GitHub reports the `main` branch as unprotected. Branch protection remains an operator-level repository-settings action.

## Change boundaries for this iteration

- No production SQL migration was applied.
- No production Edge Function was deployed.
- No production secret, Auth setting, or user data was changed.
- The only database actions were read-only catalog/advisor/migration inventory queries.
- This document does not certify E2E, physical Android, 10,000-user capacity, backup recovery or GA readiness.


## CI verification snapshot — 2026-12-17

- RIM build and verification: run `50127813640`, commit `8a428c9` — **success**. Browser smoke tests, architecture/syntax checks, full unit/regression suite, Signal relay integration tests, source archive validation and trusted artifact staging all passed.
- RIM platform hardening: run `50127718236`, commit `8cd984c` — **success**. The complete suite reported 1,773 tests passed and 0 failed, including the unanimous RIN consent tests and explicit release opt-in test.
- Music API dependency/container check: run `50127527410`, commit `d1254d1` — **success**. The service container built, FFmpeg was found inside the container, and its health endpoint passed.
- The RIM build's `publish-main` job was **skipped** as intended. No v243 GitHub Release was published; the v243 release/tag lookup returned 404.
- Release markers are aligned at `4.1.8-iteration.243`: package, lockfile, module map, build info, visible HTML marker, runtime logger, `window.RIM` and `rim:ready`.
- RIN production Edge Function is ACTIVE v17 and its deployed entrypoint matches `main`; unanimous shared-chat consent gates are live. Two-account acceptance remains open.


## Live deployment parity revalidation — 2026-12-18

- Supabase now reports 196 applied migrations; the repository contains 196 matching migration sources. The architecture map was updated to 196/196. Broad `supabase db push` remains disabled.
- RIN is ACTIVE v17. Its deployed entrypoint matches `main` byte-for-byte and the unanimous shared-chat consent/revocation controls are live. Two-account acceptance remains a release gate.
- Telegram Channel Bridge is ACTIVE v15. Its media helper matches `main`, but the live entrypoint is older: it lacks the current `getWebhookInfo` idempotency check and structured `retry_after` handling. The newer entrypoint remains source-only pending CI and controlled deployment.
- RIM ID is ACTIVE v13. Its previously untracked deployed source has been restored to `supabase/functions/rim-id/index.ts` on `main`; the repository copy now enforces a 32 KiB streaming request-body limit. The live v13 function has not yet received that change.
- `rim-id-connections` v9 and `rim-auto-lab` v2 were also restored to `main` from their deployed source. A fresh comparison confirms all 15 ACTIVE Supabase function slugs now have corresponding source directories in the repository; this does not imply version parity or deployment.
- A seven-function custom-auth review is recorded in `docs/security/EDGE_FUNCTION_AUTH_REVIEW_2026-12-18.md`. `verify_jwt=false` is intentional for these protocol-specific endpoints only while their application-level authentication remains enforced.
- The Music API per-IP limiter now bounds in-process source-key cardinality at 5,000 and fails closed at capacity. This does not replace distributed edge rate limiting or an authentication/proxy policy; the sidecar remains undeployed and conversion remains disabled.
- The current main build and platform checks have been retriggered after migration-map reconciliation and RIM ID source restoration. Do not mark the candidate green until the latest runs complete successfully.

## Engineering cycle update — 2026-12-18 (main 8694e85)

- Full RIM verification on parent commit `898232f1de3dddf2a897e6a6cae1768c32b15596`, workflow run `50235251211`: **success**. Required browser smoke tests, architecture/syntax checks, full unit/regression suite, Signal relay integration tests and source package staging all completed successfully.
- GitHub Pages build and deployment for that parent commit, run `50235249643`: **success**.
- Android APK assembly on the same parent commit succeeded, but emulator launch job `50235251238` failed in the workflow shell wrapper. The log shows the emulator runner executes script lines as separate shell commands; the multiline `if/then/fi` was split and produced a shell syntax error. This is a CI harness defect, not evidence of an Android application crash. The workflow now uses a single-line fail-fast log check and a non-empty process check. Fix commit: `8694e85f2aa428bcd125c7af3798c19b695710a7`. The rerun is pending; Android launch is not yet certified.
- E2E scope review: the existing CI exercises real OpenE2EE SDK encryption/decryption, PQ/Braid negotiation, the RIM relay adapter contract, offline queue/reconnect, group/private-channel fan-out, multi-device fan-out, device-link cryptography and source-level revocation invariants. The relay-adapter integration tests use a deterministic in-memory backend; they are not a live two-account test against the production Supabase project. Production two-account delivery, actual Android/WebView storage recovery, revocation propagation across active sessions, and independent protocol review remain release gates.
- Read-only production SQL inspection confirms the E2E relay RPCs are `SECURITY DEFINER`, use an explicit `search_path`, and have EXECUTE granted to `service_role` only in the inspected catalog snapshot. The Edge Functions authenticate the caller JWT before using the service-role client and bind owner-only actions to the authenticated user ID. This is a static privilege/flow review, not a penetration test or cryptographic certification.
- No E2E production SQL, secrets, Auth settings, user data or Edge Function deployments were changed in this cycle. No live-user acceptance test was represented as completed.

**Current E2E release status: NO-GO pending live two-account/device acceptance and Android emulator rerun.**

- E2E activation context hardening: `private.rim_e2e_activation_context` now has RLS enabled, no client-role table privileges and no client policies. The only remaining access path is through postgres-owned SECURITY DEFINER functions; isolated PostgreSQL 17 tests verify direct reads are hidden while the definer path remains functional.

- E2E FK hot-path indexes: production migration `20261218091145` covers five previously unindexed foreign keys on E2E diagnostics, key-change events, prekey-fetch limits and scope-key packages. The isolated PostgreSQL 17 test applies the migration twice and verifies every index is valid.

- RIN/Telegram FK indexes: production migration `20261218091613` covers 13 previously unindexed foreign keys across RIN and Telegram integration tables. The isolated PostgreSQL 17 test applies the migration twice and verifies each index is valid.


## Production verification addendum — 2026-12-20 18:09 (+05:00)

This addendum supersedes older migration-count and deployment snapshots above where they conflict.

### Repository and release evidence

- GitHub repository: `dikijkot965-cpu/Rim`; default branch `main`.
- Branch inventory: 105 branch refs (100 on page 1, 5 on page 2); pull-request inventory: 97 PRs including closed and open. Release inventory: 37 published releases and 37 matching tag refs. This is a ref/metadata inventory, not a semantic line-by-line review of every file on every branch.
- Main source HEAD immediately before this documentation reconciliation: `3f69d954663f4858655ca2898f54af3221b8ec7d`; the production-evidence reconciliation itself is committed on `main` as `8dad424725c1185607bcb0d1125fa0f22b60b847`. Release: `v4.1.8-iteration.246`.
- RIM build and verification run 4502 succeeded on application commit `aa6b736120eeefc5a6a2c337777de5b9340b6328` (job `verify-build-package` and `publish-main` both succeeded). Pages build/deployment run `50620381157` succeeded for current `main` HEAD. This proves the configured CI and Pages publication workflows completed; it does not prove Android-device acceptance or every live user journey.
- Open PR #98 (Telegram publication controls) is 47 commits ahead and 39 behind `main`; it is not safe to merge wholesale. Its migration `20261220153000` is not in the live migration ledger. Open PR #93 is 54 commits ahead and 2,095 behind; do not merge the branch wholesale.

### Cloudflare deployment target

- Read-only Cloudflare account inventory: **0 Pages projects**, **0 zones**, and **0 Worker custom domains** were returned for the connected account. The account-level `workers.dev` subdomain is `dikijkot965`.
- A static-assets Worker named `rim` exists; its latest active deployment is version **352**, created 2026-12-06, with 100% traffic assigned to that version and `workers.dev` enabled. The Worker has no module entrypoint or bindings in its inspected settings.
- A separate legacy Worker `russian-imperial-messenger-rim` exists at version 1. No Worker named `rim-messenger` exists.
- Repository `wrangler.jsonc` declares `name: rim-messenger`; `npm run deploy:worker` invokes the pinned Wrangler deployment using that config. Running it as-is would target/create `rim-messenger`, not update the existing `rim` Worker. The repository's `docs/CLOUDFLARE_DEPLOYMENT.md` explicitly warns that an existing Worker with a different name must be reconciled before deployment.
- No Cloudflare resource was created, modified, or deployed during this audit. GitHub Pages workflow success is not evidence that a Cloudflare Pages project or custom production hostname is configured. The actual user-facing hostname and intended Worker target must be established before a production deployment.

### Live Supabase production evidence

- The active RIM application project is `xxvcsaomkyknudoaixbs` (`Императорский Мессенджер`). A separate project `rmfjdzlybnuxywnqhcaj` is RIM Studio and must not be confused with the messenger database.
- Read-only live catalog verification at this snapshot: 220 rows in `supabase_migrations.schema_migrations`; latest version `20261220112534`; 213 public tables; all 213 have RLS enabled.
- Repository parity: 221 migration SQL files; 220 applied versions have exact local sources; 0 applied versions are missing a local source; one pending local migration is `20261220003600_rim_telegram_channel_bridge_bidirectional.sql`. The migration ledger `supabase/PRODUCTION_MIGRATION_LEDGER_2026-11-30.json` records this same 220/221 state. Broad `supabase db push` remains prohibited.
- Supabase issue scan returned no critical-severity findings. Warnings include leaked-password protection disabled, `pg_net` in the `public` schema, two multiple-permissive-policy findings on admin notification tables, and 105 authenticated-executable `SECURITY DEFINER` functions. These are review findings, not proof that all 105 functions are vulnerable. The live catalog reports 193 public SECURITY DEFINER functions, 105 executable by `authenticated`, and zero executable by `anon`; all 213 public tables have RLS. Each callable privileged function still requires semantic authorization review.
- No production SQL, policy, Auth configuration, or data was modified during this audit.

### Edge Function source/deployment comparison

All 16 active production Edge Functions were compared file-by-file with their `main` sources. Fourteen functions are byte-for-byte identical, including `rim-rin` (v17, `index.ts` and `feedback.js`), `rim-e2e-device-link` (v3), `rim-e2e-relay` (v4), `rim-account-security` (v17, including `recovery-words.ts`), `telegram-auth` (v12), `rim-zladen` (v5), `rim-push` (v11), `rim-auto-lab` (v4), `rim-id` (v14), `rim-security-lab` (v3), `rim-mcp-manage` (v3), `rim-bot-manage` (v5), `rim-id-connections` (v9), and `rim-mcp` (v4, both deployed files). `rim-bot-api` v3 has only a formatting/local-variable layout difference in the inspected `index.ts`; its request, rate-limit and update-fetch flow is semantically equivalent in the compared lines. `telegram-channel-bridge` v16 has an exact match for `telegram-media.js`, but its deployed `index.ts` does **not** match `main`: the deployed source is 730 lines and lacks the outbound RIM-post publication/delivery path present in the 871-line mainline source. The mainline handler depends on the pending migration `20261220003600` and its claim/finish RPCs. Do not deploy the mainline bridge source until that migration has passed isolated PostgreSQL replay and bridge integration tests, then apply the reviewed migration and deploy the matching function source as one controlled rollout. This is a source comparison, not a live behavioral test of all function endpoints.

### Release blockers still open

1. Apply and verify the pending Telegram bridge migration only after isolated replay and integration validation; then deploy the matching Edge Function source.
2. Review the 105 authenticated-executable SECURITY DEFINER functions individually; do not bulk-revoke grants or change function security mode based only on the advisor warning.
3. Enable leaked-password protection through the supported Supabase Auth configuration after confirming the product's password UX and rollout impact.
4. Resolve the `pg_net` schema advisory and the two multiple-permissive-policy findings through reviewed migrations, not ad-hoc production SQL.
5. Complete real two-account/two-device E2E acceptance, Android WebView storage/recovery and physical-device/emulator acceptance.
6. Run measured capacity tests before claiming the 10,000-concurrent-user target.
7. Revalidate open feature PRs against current `main`; do not merge highly diverged snapshots.

Status: source tree is buildable and the current Pages publication workflow succeeded. This is **not** a production-readiness sign-off for all functionality or operational targets.
