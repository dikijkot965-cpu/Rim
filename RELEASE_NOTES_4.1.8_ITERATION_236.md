# RIM 4.1.8 — Iteration 236

**Release date:** 2026-12-09  
**Source line:** `main`  
**Build:** `4.1.8-iteration.236`

## RIM MCP v1

- Stateless MCP JSON-RPC HTTP endpoint and a separate authenticated connection manager.
- Six read-only tools for own profile, non-secret/non-E2E conversation metadata, own virtual-currency balances and exchange market data.
- Per-connection scopes, random bearer tokens stored as SHA-256 hashes, one-time token display, expiry, rotation, revocation and a 10-active-connection limit.
- 60 requests/minute/connection rate limit and per-tool audit records without request arguments.
- No message-body, E2E, send-message, transfer, issuance or order-placement tools.

## Verification and production boundary

- MCP SQL remains staged pending dedicated PostgreSQL 17 integration and Deno type-check.
- Edge Functions are not deployed yet. Promote only after CI passes.
- V1 uses scoped bearer tokens; it is not an OAuth 2.1 authorization server.
