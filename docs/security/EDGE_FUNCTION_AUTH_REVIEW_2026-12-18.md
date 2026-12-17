# Edge Function authentication review — 2026-12-18

## Scope and method

Read-only review of the live RIM Messenger Supabase project `xxvcsaomkyknudoaixbs` and the corresponding GitHub source on `main`. This is a source/configuration review, not a penetration test. No production secrets, user records, Auth settings, SQL, or Edge Functions were changed during the review.

Supabase currently reports 15 ACTIVE Edge Functions. Seven have `verify_jwt=false`. That flag disables the gateway's Supabase-JWT check; it does not, by itself, prove that a function is unauthenticated. These seven use application-level authentication and must retain it.

## Functions with gateway JWT verification disabled

| Function | Live version | Application-level authentication observed |
|---|---:|---|
| `rim-account-security` | 17 | Verifies Supabase access tokens with `auth.getUser` for signed-in actions; recovery/seed flows use hashed credentials, per-action database rate limits, and IP/credential limits. |
| `rim-bot-api` | 3 | Requires a bot bearer token, hashes it before lookup, checks that the bot is active, and applies per-bot database rate limits. |
| `rim-mcp` | 4 | Requires a `rim_mcp_` bearer token; stores/compares its hash, checks expiry and revocation, enforces per-tool scopes, and records an audit event. |
| `rim-id` | 13 | Implements RIM ID OAuth/OIDC: exact registered redirect URI, PKCE S256, one-use authorization codes, confidential-client secret verification, hashed access/refresh tokens, expiry/revocation, enabled-client checks, and endpoint scopes. Administrative routes additionally require a Supabase user with the superadmin role. |
| `rim-rin` | 17 | Resolves Supabase JWT, RIM ID access token, or narrowly scoped one-time RIN worker token according to action. Shared-conversation reads require consent from every participant and recheck consent before using/capturing shared context. |
| `telegram-auth` | 12 | Exchanges Telegram authorization codes with PKCE, verifies RS256 signature via Telegram JWKS, and checks issuer, audience, expiry, issued-at, nonce, redirect URI, and request origin. |
| `telegram-channel-bridge` | 15 | Uses a Telegram webhook secret token for webhook delivery and verifies Supabase users for authenticated management actions. |

CORS settings are not treated as an authentication control. The custom credential checks above are the relevant boundaries for these endpoints. Do not blanket-enable gateway JWT verification on webhook, OAuth, bot-token, MCP-token, or worker-token endpoints without replacing their protocol-specific authentication.

## Source-to-production parity findings

### RIN

- Live `rim-rin` version 17 is byte-for-byte identical to `supabase/functions/rim-rin/index.ts` on `main` at the time of review.
- Shared-chat reading checks that every conversation participant has `read_enabled=true`; background capture additionally requires every participant's `background_read_enabled=true`.
- Consent is checked again after reads/capture. Revocation deletes shared context. This is the intended privacy boundary; no bypass was introduced.

### Telegram Channel Bridge

- Live version 15's `telegram-media.js` helper is identical to the helper on `main`.
- The live `index.ts` is older than the current `main` entrypoint. In particular, live v15 lacks the current `getWebhookInfo` idempotency check and structured `retry_after` handling.
- The corrected webhook path is present in both source versions. The current `main` entrypoint is not yet deployed. Deploy only after the current build and Telegram contract tests pass, then verify the live function version and webhook state.

### RIM ID

- Live version 13 was active but its source file was missing from the repository.
- The deployed source has now been restored to `supabase/functions/rim-id/index.ts` on `main`. A 32 KiB streaming request-body limit and explicit 400/413 handling were added to the repository copy.
- The production function remains v13 and has not received this request-size hardening. Deploy only after CI passes and the OIDC/PKCE contract is reviewed against the live provider.

## Additional gateway-JWT-enforced functions restored to source control

Two more live functions had no source directory in the repository. Their deployed source has been restored to `main` without behavior changes:

- `rim-id-connections` v9 (`verify_jwt=true`): verifies the current Supabase user and scopes connection listing/revocation to that user's access and refresh tokens.
- `rim-auto-lab` v2 (`verify_jwt=true`): verifies the Supabase user, requires the unique configured/superadmin owner, caps requests, and performs read-only table diagnostics except for inserting the diagnostic-run record.

The architecture map now tracks all 15 active production Edge Function entrypoints. These source restorations are not deployments; live versions remain unchanged.

## Database security findings still open

- 103 public `SECURITY DEFINER` functions are executable by `authenticated`; none of this set are executable by `anon`. This is an inventory requiring function-by-function semantic review, not proof that all 103 are vulnerabilities. Do not apply a blanket revoke.
- Supabase Auth leaked-password protection remains disabled.
- `pg_net` remains installed in the `public` schema. Review dependencies before moving it.
- The 196 applied production migrations have 196 matching repository migration sources. Broad `supabase db push` remains disabled.

## Required follow-up

1. Run the full main build, platform hardening, SQL integration, and Music API checks on the final candidate commit.
2. Deploy the reviewed Telegram Bridge and RIM ID source updates as separate, observable production changes; verify their live versions and endpoint behavior after deployment.
3. Add live integration tests for webhook secret rejection, Telegram admin permissions, RIM ID PKCE replay rejection, refresh-token rotation, token revocation, and scoped access.
4. Keep RIN shared-chat consent unanimous; test with two distinct accounts and verify revocation purges cached context.
5. Complete semantic review of the 103 SECURITY DEFINER functions, enable leaked-password protection through supported project administration, and review the `pg_net` schema placement.
6. Keep the Music API sidecar disabled from public deployment until shared edge/gateway rate limiting, authentication policy, and bounded conversion behavior are independently verified.

## Change boundary

No production Edge Function was deployed and no production database, secret, Auth setting, or user record was modified as part of this review.
