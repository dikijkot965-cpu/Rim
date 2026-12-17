# RIM — Production Readiness Tracker

Snapshot date: 2026-12-17
Repository: dikijkot965-cpu/Rim
Baseline main commit: 18dfff9af95f21b0ca4bdb4f3d25432c9ca4561b
Production Supabase project: xxvcsaomkyknudoaixbs (PostgreSQL 17.11)

This is an evidence ledger, not a declaration that RIM is production-ready. A status is only green when its stated evidence exists for the exact current release candidate.

## Release decision

**Current decision: NO-GO for general-availability release.** The app has a substantial working codebase and automated CI, but live user acceptance, recovery validation and some security configuration remain incomplete.

## Verified baseline

| Area | Evidence on 2026-12-17 | Status |
|---|---|---|
| Main build | RIM build and verification passed on source commit 191449ff8d3222a865729d859c4e4cb16b91aa48; publisher then committed generated browser assets as main 18dfff9af95f21b0ca4bdb4f3d25432c9ca4561b | Partial |
| Platform hardening | Workflow passed on 191449ff8d3222a865729d859c4e4cb16b91aa48 | Partial |
| E2E CI | Latest successful E2E run in the inspected history is on 117a2c92b3e70d272587c20ce48f716ed632bbf4, not the current main HEAD | Re-run required |
| Production migration parity | 194 live migrations; repository security report records 194/194 exact matches | Verified snapshot; recheck candidate |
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

Two Supabase projects are connected. The RIM Messenger database used by the current application migrations and production security report is xxvcsaomkyknudoaixbs (194 migrations, 15 active Edge Functions). The separate rmfjdzlybnuxywnqhcaj project contains RIM Studio rendering/MCP tables (17 migrations and 9 listed public tables) and was not modified. No database or project setting was changed during this audit.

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

The existing v4.1.8-iteration.242 Git tag resolves to commit 96126dab51161de4f79797b281b0b36f12da59d8, while the GitHub Release metadata advertises target 18dfff9af95f21b0ca4bdb4f3d25432c9ca4561b. The current main is 346 commits ahead of the actual tag. This is a real provenance mismatch; Release metadata does not move the underlying Git tag.

The release workflow previously reused an existing tag, clobbered the ZIP/checksum assets, and edited the Release target. Iteration 243 changes the publisher to fail if either a Release or tag already exists, create a new tag only after verified build/package success, and confirm the fetched tag resolves to the exact source commit. The historical v242 tag is intentionally not moved or rewritten.

## P0 — release blockers

1. Re-run the full build, required browser smoke, E2E, SQL integration and platform-hardening suites on the exact release candidate commit.
2. Complete semantic review of all 103 authenticated-executable SECURITY DEFINER functions; add targeted tests for ownership, membership, superadmin and cross-account denial paths.
3. Enable Supabase Auth leaked-password protection through supported project Auth settings and verify the advisor clears. The connected tools do not expose this setting for modification.
4. Review the seven verify_jwt=false Edge Functions and document the route-level authentication mechanism for every public route. Keep webhook/OIDC routes custom-authenticated only where that behavior is deliberate.
5. Complete two-account and multi-device E2E acceptance, including device revocation, stale prekeys, offline delivery, replay/idempotency and media boundaries.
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

## P2 — engineering maturity

- Finish the remaining classic bootstrap/compatibility migration only behind behavior-preserving tests.
- Add a typed API contract for Edge Function request/response payloads.
- Add dependency/license and secret scanning to the release pipeline.
- Record p50/p95/p99 latency, error rate and saturation thresholds for the critical messaging workloads.
- Keep release notes, BUILD_INFO, package version, lockfile, runtime version, module map, tag and archive synchronized.

## Change boundaries for this iteration

- No production SQL migration was applied.
- No production Edge Function was deployed.
- No production secret, Auth setting, or user data was changed.
- The only database actions were read-only catalog/advisor/migration inventory queries.
- This document does not certify E2E, physical Android, 10,000-user capacity, backup recovery or GA readiness.
