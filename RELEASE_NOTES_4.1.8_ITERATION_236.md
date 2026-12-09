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

- MCP PostgreSQL 17 integration and Deno type-check passed (workflow 48231501868). Main CI passed 1,306/1,306 unit/regression tests, 2/2 Signal Relay tests, 3/3 Chromium smoke tests and release publication.
- Production migration `20261209045346_rim_mcp_v1` applied. Both Edge Functions are ACTIVE v1: `rim-mcp` uses custom bearer-token authentication (`verify_jwt=false`); `rim-mcp-manage` requires Supabase JWT (`verify_jwt=true`).
- Catalog: three RLS-protected tables, five service_role-only helper RPCs, zero anon/authenticated helper EXECUTE, zero direct API table grants. No MCP tokens have been seeded.
- V1 uses scoped bearer tokens; it is not an OAuth 2.1 authorization server.
