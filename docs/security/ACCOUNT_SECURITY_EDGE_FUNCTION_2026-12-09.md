# Account security Edge Function v16 — 2026-12-09

## Deployment

- Function: rim-account-security
- Production version: 16
- Status: ACTIVE
- JWT gateway verification: disabled, unchanged from version 15; the handler validates bearer tokens with Supabase Auth for authenticated actions. Recovery actions without a session require valid recovery material and server-side rate limits.
- Entrypoint: index.ts
- Companion file: recovery-words.ts
- Deployment source snapshot: commit 0ca0493007850dfd54a9520815a301581acf622b. The current main source at commit f9d12974ba10fddb0a6e33fe86b51e0108297be6 was also compared with production and remains byte-for-byte identical.
- Deployed entrypoint length: 22,513 bytes; the deployed file was compared with GitHub and matched byte-for-byte.

## Defects corrected

The previously deployed v15 artifact diverged from the committed source:

1. Several whitespace-normalization expressions were double-escaped. That caused literal \\s matching rather than whitespace collapsing in legacy phrase hashing, v3 phrase hashing, and seed-only credential paths.
2. The base64url encoder had double-escaped + and / replacements, so output could retain characters that should be translated to URL-safe equivalents.
3. Two endpoints retained 24-word-only checks even though the shared validator supported both 12-word and 24-word formats.

Version 16 was deployed from the committed source, which contains the corrected expressions and shared phrase validation. No database migration was required.

## Verification and limits

- Supabase deployment API returned version 16 with status ACTIVE.
- A subsequent source retrieval confirmed the deployed index.ts exactly matches GitHub.
- The function's verify_jwt=false setting was preserved; no weakening of its internal bearer validation was introduced.
- No user records or credentials were read or modified as part of this deployment.
- A non-destructive authenticated end-to-end smoke test has not yet been executed. Do not claim the entire account recovery lifecycle is verified solely from deployment success.

## Regression coverage

tests/recovery-codes-security.test.js now guards:
- canonical whitespace normalization in all recovery phrase paths;
- correct base64url replacement of + and /;
- acceptance of both supported phrase lengths by the shared validator;
- prevention of the previously deployed double-escaped patterns.
