# Telegram OAuth Edge Function v8 — 2026-12-09

## Deployment

- Function: telegram-auth
- Production version: 9
- Status: ACTIVE
- JWT gateway verification: false, unchanged. The function performs its own Telegram ID-token signature, issuer, audience, expiry and nonce checks, and enforces the registered redirect URI and PKCE verifier.
- Deployment source snapshot: commit 10b4e5f6631ea3668bced430c6cc58d4b7f6fcfc. The current main source at commit 41b95a102c4d961d2a4aabfcfcf4f73ade776589 was subsequently compared and remains byte-for-byte identical.

## Change

The unauthenticated OAuth callback previously parsed request JSON directly without a byte limit. Version 8 adds:

- a 16 KiB maximum request body;
- validation of Content-Length when supplied (safe integer, non-negative and within limit);
- an actual UTF-8 byte-length check after reading the body, covering absent or inaccurate Content-Length;
- explicit malformed-JSON handling;
- rejection of null, arrays and non-object JSON before reading OAuth fields.

The OAuth protocol checks and identity provisioning behavior are unchanged. No database migration, user lookup change, token change, or session mutation was introduced by this hardening.

## Verification

- Supabase deployment API returned version 9 with status ACTIVE. Version 8 was replaced after a post-deploy comparison showed the request parser update had not been included in that artifact; version 9 was redeployed from the committed source and verified byte-for-byte.
- The deployment includes the 16 KiB request-body cap, declared-length validation, actual byte-length validation, strict JSON object parsing and explicit malformed-JSON handling.
- Regression tests assert the body limit and preserve the existing PKCE, nonce, issuer, audience and redirect URI checks.
- No live Telegram authorization round-trip was executed; deployment success is not represented as a full OAuth integration test.
