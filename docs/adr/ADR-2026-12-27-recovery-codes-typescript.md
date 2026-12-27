# ADR — TypeScript recovery-codes boundary and account binding

- Status: accepted
- Date: 2026-12-27
- Scope: recovery codes, recovery phrases and account-security service

## Context

Authenticated recovery-management calls checked that a session existed but relied on the Supabase client to select the bearer token at invocation time. If the active account changed during an asynchronous operation, a result could be returned to the wrong account context. The client also trusted any ten-element code array and treated a phrase-save response as successful even when the server did not confirm the write. Phrase validation assumed WebCrypto was available.

## Decision

- Expose the service through a TypeScript-owned public API with explicit Auth, Functions, session, user and options contracts.
- Pass the access token captured from the authenticated session as the request Authorization header.
- Re-read the active session after the request and reject the result if the user identity (or fallback access token) changed.
- Validate that all ten recovery codes are unique and match the exact server-generated 32-hex-character grouped format.
- Require the server's saved=true confirmation from the Edge Function before reporting a recovery phrase as saved.
- Return false from phrase validation when WebCrypto is unavailable.

## Compatibility

The rim-account-security Edge Function, request action names, response payload fields, Auth setSession/verifyOtp flows, database schema, and RLS policies are unchanged. Raw recovery credentials remain one-time values and are not persisted in browser storage.
