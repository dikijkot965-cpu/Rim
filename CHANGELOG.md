# Changelog

## Unreleased — non-E2E platform hardening

### Security
- Validate Web Push navigation targets against the app origin before storing or opening them; reject protocol-relative, external, malformed and backslash-based URLs.
- Restrict notification icons to same-origin paths to avoid remote tracking requests from push payloads.
- Revalidate notification data at click time and recover from stale app-window navigation failures.
- Bind private message-search results to the account that started the request; discard responses after an account switch.
- Resolve profile avatar URLs concurrently instead of serially blocking the complete search result.

### Tests
- Add isolated service-worker tests for unsafe URLs, same-origin routing, remote icons, malformed payloads and stale-window recovery.

## 4.1.8-iteration.236 — 2026-12-09
