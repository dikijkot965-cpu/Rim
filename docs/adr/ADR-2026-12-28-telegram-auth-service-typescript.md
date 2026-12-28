# ADR-2026-12-28 — TypeScript ownership of Telegram OIDC authentication

## Status
Accepted.

## Context
Telegram OIDC authentication owns PKCE state, nonce and verifier lifecycle, redirect URI normalization, browser storage, callback URL cleanup, Supabase Edge Function exchange, OTP verification, and account linking. It was implemented as untyped JavaScript despite being a security-sensitive authentication boundary.

The callback path also set its processing lock before performing redirect URL cleanup, but cleanup was outside the try/finally block. A browser History API or redirect-resolution exception could leave the lock set and prevent another callback attempt in the same page lifetime.

## Decision
- Make TypeScript the source of truth while preserving the existing JavaScript ESM import path.
- Model the Supabase auth client, session, fetch adapter, callback capture, and browser dependencies with explicit contracts.
- Treat sessionStorage contents as untrusted input and validate state, verifier, nonce, redirect URI, and bounded creation time before exchanging the authorization code.
- Consume the one-time verifier before URL cleanup and keep every post-lock operation inside try/catch/finally so the processing lock is always released.
- Validate the Edge Function response shape before using a token hash or link result.

## Consequences
- Existing login and Telegram account-link flows retain their public API and Supabase contracts.
- Invalid or malformed pending PKCE state fails closed.
- History API failures return a controlled callback failure instead of leaving the service permanently busy.
- No SQL, Edge Function, RLS, or provider configuration changes are included.

## Verification
- `npm run typecheck`
- `node scripts/sync-typescript-runtime.mjs --check`
- `node --test tests/telegram-auth-service.test.js`
- Full PR verification workflows.
