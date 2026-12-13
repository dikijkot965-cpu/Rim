# Changelog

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
