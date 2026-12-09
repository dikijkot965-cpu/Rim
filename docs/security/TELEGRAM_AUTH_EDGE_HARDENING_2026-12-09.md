# Telegram OAuth Edge Function v8 — 2026-12-09

## Deployment

- Function: telegram-auth
- Production version: 8
- Status: ACTIVE
- JWT gateway verification: false, unchanged. The function performs its own Telegram ID-token signature, issuer, audience, expiry and nonce checks, and enforces the registered redirect URI and PKCE verifier.
- Source snapshot: current main at commit c7da492ca15b91003347d9845426469c83dbb61c; the deployed entrypoint was retrieved and compared with the committed source after publication.

## Change

The unauthenticated OAuth callback previously parsed request JSON directly without a byte limit. Version 8 adds:

- a 16 KiB maximum request body;
- validation of Content-Length when supplied (safe integer, non-negative and within limit);
- an actual UTF-8 byte-length check after reading the body, covering absent or inaccurate Content-Length;
- explicit malformed-JSON handling;
- rejection of null, arrays and non-object JSON before reading OAuth fields.

The OAuth protocol checks and identity provisioning behavior are unchanged. No database migration, user lookup change, token change, or session mutation was introduced by this hardening.

## Verification

- Supabase deployment API returned version 8 with status ACTIVE.
- The deployment was built from the same source patch committed to GitHub.
- Regression tests assert the body limit and preserve the existing PKCE, nonce, issuer, audience and redirect URI checks.
- No live Telegram authorization round-trip was executed; deployment success is not represented as a full OAuth integration test.
