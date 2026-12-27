# ADR: TypeScript ownership of authentication and username validation

- Date: 2026-12-27
- Status: Accepted

## Context

Authentication and username validation are pure domain rules used by UI and application services. Their JavaScript implementations relied on implicit input coercion and JSDoc result shapes, so TypeScript callers did not receive a checked discriminated contract.

## Decision

- Make `src/domain/auth-credentials.ts` and `src/domain/username.ts` authoritative.
- Accept `unknown` at untrusted UI/input boundaries and preserve the existing `String(value ?? '')` coercion behavior.
- Model successful and failed validation with explicit discriminated unions.
- Keep generated JavaScript ESM entrypoints and all existing Russian error messages unchanged.
- Preserve password bytes exactly: do not trim, normalize, or silently rewrite passwords.
- Preserve existing optional confirmation semantics for registration.

## Consequences

- TypeScript callers can narrow validation results and only access credential fields on success.
- No authentication protocol, storage format, API payload, database schema, or password policy changes.
- Runtime regression tests continue to execute the JavaScript import paths used by the browser.

## Verification

Run `npm run typecheck`, `node scripts/sync-typescript-runtime.mjs --check`, and the focused auth/username tests. CI additionally runs committed and generated runtime suites.
