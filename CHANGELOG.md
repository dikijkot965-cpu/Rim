# Changelog

## Unreleased — non-E2E platform hardening

### Security
- Validate Web Push navigation targets against the app origin before storing or opening them; reject protocol-relative, external, malformed and backslash-based URLs.
- Restrict notification icons to same-origin paths to avoid remote tracking requests from push payloads.
- Revalidate notification data at click time and recover from stale app-window navigation failures.
- Bind private message-search results to the account that started the request; discard responses after an account switch.
- Resolve profile avatar URLs concurrently instead of serially blocking the complete search result.
- Harden 15 non-E2E/non-financial/non-RIN SECURITY DEFINER functions against temporary-schema shadowing by putting pg_temp last in search_path.
- Add supporting indexes for 87 eligible foreign keys; leave E2E, banking/finance, RIN/MCP, wallet and ledger scopes unchanged.
- Track actual Realtime channel subscription state in the connection indicator and retry own-presence heartbeat after browser network recovery.
- Add staging-only k6 REST/Realtime load suites and an Android Chrome emulator smoke workflow; neither is represented as a completed 10,000-user or physical-device test.

### Tests
- Add isolated service-worker tests for unsafe URLs, same-origin routing, remote icons, malformed payloads and stale-window recovery.

## 4.1.8-iteration.236 — 2026-12-09
