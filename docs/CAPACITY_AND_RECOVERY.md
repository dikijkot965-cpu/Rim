# RIM — Capacity, Security and Recovery Validation

Date: 2026-12-10
Scope: non-E2E, non-financial, non-RIN platform hardening.

## Production database findings

The audited Supabase project is the RIM Messenger project (project ref xxvcsaomkyknudoaixbs), not the separate RIM Animation Studio database.

Before this iteration:
- PostgreSQL 17.11, 60 configured maximum connections, 14 current sessions and 1 active session.
- Database size approximately 33 MB; 202 public tables.
- All 202 public tables had RLS enabled.
- No public SECURITY DEFINER function was executable by anon.
- 95 public SECURITY DEFINER functions were executable by authenticated; this is a Supabase linter warning, not 95 confirmed vulnerabilities. The functions must be reviewed by purpose and authorization contract. The user-facing helpers and RPCs are deliberately used by RLS and authenticated app workflows.
- The non-E2E/non-financial/non-RIN authenticated SECURITY DEFINER functions selected for this migration all had an authenticated user context check in their function body. Fifteen functions had search_path=public.
- The performance linter identified 119 foreign keys without a supporting left-prefix index. Eighty-seven were eligible for this remediation after excluding E2E, banking/finance, RIN/MCP, and wallet/ledger scopes.
- One remaining duplicate permissive-policy warning belongs to public.rim_e2e_diagnostics and was intentionally left untouched.

## Changes applied to production

### SECURITY DEFINER search-path hardening

Migration: 20261210135537_rim_non_e2e_definer_search_path_hardening

Fifteen eligible non-E2E/non-financial/non-RIN functions now use:

    SET search_path = pg_catalog, public, pg_temp

This keeps built-ins first, keeps the application schema explicit in the path, and puts the temporary schema last so temporary objects cannot shadow application relations during SECURITY DEFINER execution. No function body, grants, or authorization behavior was changed.

### Foreign-key index coverage

Migration: 20261210135542_rim_non_e2e_fk_index_coverage

Added supporting indexes for all 87 eligible foreign keys using the exact foreign-key column order. The migration is catalog-driven and idempotent. It deliberately excludes E2E, banking/financial, RIN/MCP, wallet and ledger tables.

Post-migration catalog verification:
- Eligible unindexed foreign keys: 0.
- Remaining unindexed foreign keys: 16, all in excluded scopes.
- Eligible SECURITY DEFINER functions still using the old search_path=public: 0.
- Hardened functions: 15.
- Public tables with RLS: 202/202.

## Security findings that remain open

1. **Leaked-password protection is disabled.** This is a Supabase Auth project-level setting and is not exposed by the connected database migration controls. Enable it in Supabase Dashboard → Authentication → Settings → Password Security. It was not possible to change or verify this setting through the available project tools.
2. **Authenticated SECURITY DEFINER linter warnings remain (95).** The warning is based on EXECUTE grants. Revoking all 95 would break intended RLS helper calls and authenticated RPCs. No blanket revoke was performed. A live read-only review of the 62 in-scope non-E2E/non-financial/non-RIN functions found: 62/62 reference `auth.uid()`, 62/62 pin `search_path`, and 0 use dynamic `EXECUTE`. Five functions set `row_security=off`; their definitions were inspected and contain explicit user ownership/membership checks (the setting is used to avoid recursive RLS evaluation). The remaining 33 authenticated-executable functions belong to explicitly excluded domains. These are static review signals, not proof of correct authorization semantics; each function still needs purpose-level review and, where possible, migration to a private schema or SECURITY INVOKER.
3. **Supabase-managed default privileges remain.** A live catalog query found six `supabase_admin` default-ACL records across `public` and `graphql_public` (tables, sequences and functions). They include default grants to `anon` and `authenticated`; future tables still require explicit RLS enablement. Current `anon` and `authenticated` roles have no `CREATE` privilege on `public`, and all 202 existing public tables have RLS enabled. The connected migration role is `postgres`, is not a member of `supabase_admin`, and cannot alter that managed owner's defaults. This is a future-object governance risk, not evidence that current tables bypass RLS; changes require Supabase platform-owner administration.
4. **The duplicate permissive policy on rim_e2e_diagnostics remains** because it is E2E scope and explicitly excluded.
5. **GitHub main branch governance is not enforced.** The live repository reports `main` as unprotected and has no repository rulesets. CI runs on pushes, but GitHub does not require the verification workflows to pass before a direct push. The connected GitHub tools in this session expose settings as read-only, so this could not be changed here. Enable branch protection with pull-request review, required `RIM build and verification` and `RIM platform hardening verification` checks, and force-push/deletion restrictions in repository settings.

## 10,000-user capacity testing

Two k6 suites are included:
- tests/load/rim-rest-load.js: read-only authenticated PostgREST probes rotated across profile lookup, conversation membership and recent message-history reads, with staged ramping and think time.
- tests/load/rim-realtime-load.js: authenticated Realtime WebSocket joins to a public test channel, held open to measure concurrent sockets.

The workflow accepts a JSON array of dedicated staging access tokens. The harness requires at least one distinct test-account token per ten virtual users (for example, at least 1,000 distinct staging accounts for 10,000 VUs) and rejects duplicate tokens. A single token is accepted only for profiles of ten VUs or fewer. This prevents a nominal 10,000-VU run from silently becoming a single-account stress test. All REST operations are GET-only; the Realtime suite joins an isolated public test channel and does not publish messages.

The scripts refuse both known production RIM project refs, require an explicit staging opt-in, require an exact project-ref/hostname match, and perform no writes. The manual GitHub workflow expects an isolated Supabase staging branch/project and a dedicated test-user token in the rim-load-test GitHub Environment.

**No 10,000-VU test was run against production.** Supabase currently reports zero development branches. Creating a branch for this project is quoted at $0.01344/hour; it was not created without explicit cost approval. A real 10,000-user result is therefore not claimed. A single GitHub-hosted runner may also become the bottleneck; final capacity testing should use a suitably provisioned generator or distributed runners.

The current production database is small (about 34 MB) and its configured PostgreSQL connection limit is 60 (latest observed snapshot: 8 sessions, 1 active, 0 idle-in-transaction). Ten thousand app users must not be interpreted as ten thousand direct PostgreSQL connections. Validate PostgREST, Realtime sockets, connection pooling, and database query throughput as separate capacity dimensions. The current `extensions.pg_stat_statements` sample is not representative of live application load: the highest-mean statements are one-off migration/test statements, and the filtered app-facing SELECT workload returned no rows. Do not infer production latency SLOs from this sample.

## Android validation

scripts/android-emulator-smoke.mjs uses Android Chrome's DevTools Protocol to inspect the rendered app DOM, Android user agent, responsive viewport, horizontal overflow, service-worker support, IndexedDB, WebCrypto and uncaught exceptions.

The manual RIM Android emulator smoke workflow uses a pinned Android emulator action and can be dispatched with a deployment URL.

This is an Android emulator test, not a physical-device certification. No physical Android device is attached to the GitHub runner or this session. A real-device pass still requires testing on actual devices and browser versions, especially the target Xiaomi/Android handset.

## Recovery improvements

- Browser online/offline status no longer treats a missing navigator.onLine value as proof of connectivity.
- Offline state takes precedence over a stale reconnecting flag. After the browser returns online, the indicator stays in reconnecting state until the active Realtime channel confirms `SUBSCRIBED`; unexpected channel `CLOSED` status is treated as a transport failure.
- The connection status controller binds listeners idempotently and removes them on disposal.
- The active typing Realtime channel drives the shared reconnecting indicator on SUBSCRIBED, CHANNEL_ERROR, TIMED_OUT and unexpected CLOSED.
- Conversation switches cancel local typing-idle and peer-presence timers before replacing the old channel, preventing stale events from crossing conversations.
- Own-presence heartbeats are skipped while the browser is offline and retried immediately when the browser reports network recovery; overlapping triggers coalesce into one follow-up request.
- Repeated starts do not duplicate online listeners, and disposal suppresses queued heartbeat retries.
- Offline text outbox flushes use an account-scoped exclusive Web Lock where supported, so two open tabs serialize queue processing and the later tab re-reads the queue after the earlier flush. Browsers without Web Locks retain per-instance protection and server-side `client_message_id` idempotency.
- Notification preference load/save and push subscribe/unsubscribe convert thrown browser, service-worker and transport exceptions into explicit `Err` results, preventing unhandled promise rejections from modal actions.
- Existing periodic and foreground heartbeats remain in place.

## Reproducible checks

    npm ci
    npm run verify
    npm run build:cloudflare

Capacity tests are intentionally manual and staging-only. Android emulator tests are intentionally manual and require a deployment URL. Neither suite is silently treated as a successful 10,000-user or physical-device test when it has not been run.


## Automated verification result — 2026-12-10

- Platform hardening workflow 48569206064: passed, 1,411/1,411 unit and contract tests, Cloudflare build, and protected-artifact exclusion checks.
- Full RIM build workflow 48569206077: passed; 1,411/1,411 unit tests, 3/3 Chromium smoke tests, 6/6 Relay integration tests, and Cloudflare browser build passed.
- Pages deployment workflow 48569203506: succeeded.
- Release `v4.1.8-iteration.238` refreshed to include the latest functional source changes; archive size 9,565,670 bytes, SHA-256 `7e57b4740a619b66be53d1468bf301c8cbefd3e9875c0f477c88923a46919c71`.
- Staging k6 tests were not run because no isolated Supabase development branch or staging credentials were available. Production project refs are hard-blocked by the harness.
- Android emulator workflow was added but not dispatched in this session. Physical Android-device acceptance remains outstanding.


## Load-harness correction — 2026-12-10

- Realtime join attempts now have a 15-second deadline. A socket that upgrades but never acknowledges `phx_join` is counted as a join timeout and closed, rather than occupying a VU for the entire hold period.
- The previous 3,600-second post-socket sleep was replaced with a wait derived from the configured scenario duration. This prevents a VU from starting repeated WebSocket iterations while ensuring the wait is bounded by the current ramp/hold profile. The prior fixed sleep did not necessarily hold the workflow for an hour because k6 terminates the ramping scenario at its configured end; the change makes the bound explicit rather than relying on that interaction.
- Hold duration is parsed as an integer in the 60–900 second range; invalid, fractional, NaN and infinite values fail closed before the load starts.
- The workflow timeout is 75 minutes to accommodate the maximum 10,000-VU ramp/hold profile when both suites are selected sequentially.
- REST hold duration is bounded by the same validated setting (up to 120 seconds of steady-state REST traffic).
- These changes improve the validity of the test harness; they do not constitute a 10,000-VU result. Actual capacity still requires an isolated staging project and the required distinct test-account token pool.
