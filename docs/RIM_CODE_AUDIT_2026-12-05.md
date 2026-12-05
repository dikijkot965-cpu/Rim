# RIM code audit — 2026-12-05

## Scope and evidence

Repository: `dikijkot965-cpu/Rim`, branch `main`.

Reviewed the current package manifest and lockfile, Cloudflare build script, project/syntax/inline-script checks, HTML entrypoint, module map, core HTML escaping helpers, E2E runner, production migration ledger, Iteration 216 SQL migration and its regression test, latest commit metadata, and the GitHub Actions results for the latest inspected commit.

Latest inspected application source release: `4.1.8-iteration.210`. The database migration stream has advanced through Iteration 216. These are separate version tracks; they must not be conflated.

Latest inspected commit before this audit: `8e02bdd719058c882dc28213478387f066614725`. Its verification and build workflows completed successfully. The recorded baseline is 981 Node regression tests, 2 Signal relay integration tests, and 2 browser smoke tests. A passing CI run is not equivalent to real Android-device acceptance or production two-account E2E acceptance.

## Executive assessment

RIM has a meaningful modularization foundation and a relatively strong automated verification pipeline for a project of this size. The application is not a clean-sheet modular application yet: the legacy HTML/JavaScript compatibility surface remains large, and some architecture documentation had drifted from the reconciled production migration ledger.

The immediate changes in this audit correct the documentation drift and make future migration-ledger drift fail the project check. They do not claim that the entire messenger has been rewritten, that all security findings are closed, or that the production database is safe to migrate automatically.

## Strengths

1. **Layered application structure.** The source tree separates core primitives, domain models, application services/controllers, Supabase infrastructure, feature modules, composition surfaces, security/E2E code, and a compatibility bridge.
2. **Explicit dependency boundaries.** `scripts/check-project.mjs` checks selected layer-import restrictions and verifies the source module map against the actual `src/` tree.
3. **Reproducible dependency intent.** The package manifest and lockfile are checked for root package/version/dependency drift. The Signal Protocol SDK is pinned to 14.7.0.
4. **Build discipline.** The Cloudflare build uses esbuild, ESM splitting, minification, a pinned Wrangler version, and explicit handling for the Signal SQLite worker/WASM assets.
5. **Regression coverage.** The repository has a serial Node test command, syntax checks across source/scripts/tests/assets, inline classic-script parsing, required Playwright CI execution, and a separate Signal relay test command.
6. **Concurrency hardening.** Iteration 216 takes a parent conversation row lock before checking group-manager authority and serializes role mutation against ownership operations that use the same parent lock. The RPC validates role inputs and refuses to mutate the owner role.
7. **HTML escaping primitives.** `src/core/html.js` provides centralized HTML and attribute escaping helpers.
8. **Database migration recovery.** The 2026-12-05 ledger records 133 applied production versions, 133 local executable migration sources, 133 exact matches, and zero missing historical SQL sources.

## Findings and weaknesses

### P1 — Outstanding default-privilege ACL review

The current build notes report six owner-managed default ACL records that remain unresolved, covering default table, sequence, and function privileges. Current-object grants and RLS checks do not automatically settle what privileges future objects receive when created by those owners.

**Risk:** a future migration may create an object with broader default privileges than intended.

**Required work:** inspect the six exact owner/schema ACL records in production; establish least-privilege defaults for each owner; verify effective privileges for anon, authenticated, and service_role after the change; add a regression query/check. Do not apply a broad default-privilege migration without exact owner-level evidence.

### P1 — Production E2E acceptance is not complete

The architecture notes explicitly state that live two-account acceptance remains outstanding. The relay integration tests are useful but do not establish correct end-to-end behavior across real authenticated browser sessions, device registration, key rotation, offline delivery, and recovery.

**Risk:** a passing unit/relay suite may coexist with account/session/device integration failures.

**Required work:** perform a controlled two-account acceptance run with separate browser contexts and real Supabase auth, including initial key registration, encrypted send/receive, offline recovery, duplicate delivery, device/session changes, and fail-closed behavior. Do not claim production E2E readiness until this is complete.

### P1 — Legacy entrypoint remains a large change surface

The root `index.html` still contains extensive classic inline JavaScript and legacy DOM workflows. Modular application surfaces coexist with this compatibility layer.

**Risk:** global function replacement, implicit load-order dependencies, duplicated event ownership, and DOM mutations outside controller lifecycles make changes difficult to isolate.

**Required work:** migrate one vertical slice at a time. For each slice, give one controller ownership of its events/state/rendering, add integration tests, route old entrypoints through a narrow adapter, and remove old code only after parity is demonstrated. Do not attempt a one-shot deletion of the compatibility layer.

### P2 — HTML injection audit is heuristic, not a complete XSS proof

The project check counts selected interpolated `innerHTML` sites under `src/`; the dedicated audit script scans `src/` and non-legacy `assets/js/`. The checks use nearby textual escape-helper detection. This does not prove context-correct escaping for every HTML text, attribute, URL, CSS, or JavaScript context, and it does not comprehensively audit every inline script in the root HTML.

**Risk:** a helper name near an assignment can create a false sense of safety; an escaping helper valid for HTML text may not be valid for a URL or script context.

**Required work:** inventory every dynamic HTML sink, classify its output context, prefer DOM APIs and `textContent`, centralize safe URL validation, and add adversarial tests for usernames, message bodies, titles, links, filenames, and malformed Unicode. Keep intentional static templates separate from untrusted interpolation.

### P2 — Architecture map was stale

Before this audit, the module map reported 856 tests and a production migration ledger of 127 applied versions with 54 missing local sources. The current reconciled ledger reports 136/136 exact sources and zero missing sources. The regression suite reached 985 passing tests in verification run 1273; two additional migration-contract tests were then added and are awaiting the latest CI result.

**Change made:** updated the module map's current verification snapshot and added structured migration counters. Updated `scripts/check-project.mjs` to compare those structured counters with the ledger so this specific documentation drift becomes a CI failure.

### P2 — Capacity claim is not load-tested

The module map correctly says 10,000 concurrent users is a design target, not a demonstrated capacity.

**Required work:** define workload profiles and service-level objectives; load-test authentication, conversation list reads, message writes, realtime fanout, presence, feed pagination, and media signing separately; record p50/p95/p99 latency, error rates, database saturation, and recovery behavior. Do not advertise 10k capacity until measured.

### P2 — Browser and mobile acceptance remain different gates

Playwright smoke tests verify a narrow browser path. They do not establish Android WebView/browser behavior under memory pressure, backgrounding, keyboard/viewport changes, audio capture, service-worker updates, or poor connectivity.

**Required work:** keep automated browser smoke tests and add a repeatable Android acceptance checklist on a real device.

## Positive technical observations

- `scripts/check-project.mjs` validates package/lock consistency, migration filename uniqueness, test SQL fixture references, production-ledger source reconciliation, architecture-map completeness, dependency boundaries, local HTML assets, and a bounded innerHTML review count.
- `scripts/check-syntax.mjs` parses JavaScript files with the active Node runtime.
- `scripts/check-inline-scripts.mjs` parses classic inline scripts without executing them.
- `scripts/run-e2e.mjs` distinguishes optional local E2E execution from required CI execution.
- The Iteration 216 role mutation RPC uses explicit SQLSTATEs for unauthenticated, invalid-input, missing-group, and unauthorized conditions, and pins `search_path` to an empty value.

## Changes made in this audit and follow-up implementation

1. Updated `RIM_MODULE_MAP.json` and the production migration ledger to 136 applied versions with 136 exact local SQL sources.
2. Added structured migration-counter checks to `scripts/check-project.mjs`.
3. Added a read-only production catalog audit at `supabase/diagnostics/rim_security_catalog_audit.sql`.
4. Added manager-only `rim_group_get_invite_code(uuid)`, using SECURITY DEFINER, an empty search_path, `auth.uid()`, and the existing server-side group-manager predicate.
5. Removed direct authenticated SELECT on `conversations.invite_code`; authenticated retains column-level SELECT on the 14 non-secret columns, while service_role retains table-level SELECT.
6. Removed invite-code reads from conversation list/hydration paths and routed both modular and reviewed legacy group settings through the manager RPC.
7. Removed broad default grants to anon/authenticated for future public objects created by postgres, while preserving service_role defaults.
8. Added regression tests for manager-only invite access, non-manager data minimization, migration privilege contracts, and default-ACL hardening.

Three production migrations were applied for the invite-code RPC, column restriction, and postgres-owned default-ACL hardening. No conversation rows, messages, profiles, or other user data were modified.

## Explicitly not done

- The three remaining supabase_admin-owned default-ACL records still grant API-role defaults; only the postgres-owned defaults were changed.
- No production `db push` was run; it remains explicitly blocked pending a full schema diff and local migration replay.
- No E2E protocol or key-management code was rewritten.
- No legacy UI code was deleted.
- No claim is made that all 68 authenticated-callable SECURITY DEFINER functions or all dynamic HTML sinks have been exhaustively reviewed.
- No real Android-device or production two-account acceptance was performed.

## Next implementation sequence

1. Complete real two-account acceptance for invite retrieval, non-manager denial, valid invite joining, and conversation loading.
2. Coordinate the three supabase_admin default-ACL records through the supported Supabase administrative path.
3. Review all 68 authenticated-callable SECURITY DEFINER functions and test cross-user/cross-group authorization.
4. Migrate the highest-risk legacy UI vertical slice behind existing compatibility entrypoints.
5. Replace heuristic-only HTML sink checks with context-aware tests and safer DOM construction.
6. Establish reproducible Android smoke and performance/load test baselines.
