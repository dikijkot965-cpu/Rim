# ADR-2026-12-28 — TypeScript ownership for HTML escaping

## Status
Accepted.

## Context
RIM's canonical HTML escaping helpers were implemented in JavaScript with a
separate declaration file. This split allowed the implementation and its
public type surface to drift. The JavaScript-string helper also escaped the
HTML script-closing delimiter but did not encode U+2028 and U+2029, which are
JavaScript line terminators in quoted source contexts.

## Decision
Make `src/core/html.ts` the source of truth and generate the existing
`src/core/html.js` ESM compatibility entrypoint. Type all helper inputs as
`unknown`, preserving the established nullish-to-empty-string coercion.
Remove the standalone declaration file. Keep HTML text/attribute escaping
separate from JavaScript quoted-string escaping. Encode U+2028 and U+2029 in
addition to backslashes, quotes, CR/LF and the less-than sign.

The helper remains a narrow compatibility utility, not a sanitizer for rich
HTML and not a substitute for JSON serialization or safe DOM APIs.

## Consequences
- Existing JavaScript import paths and named exports remain unchanged.
- Type declarations are derived from the TypeScript implementation.
- Existing HTML escaping output remains unchanged for existing inputs.
- JavaScript line separators cannot leak unescaped through this helper.
- No callsite behavior, database schema, RLS policy, auth payload or E2E
  cryptographic protocol changes.

## Verification
Run strict TypeScript checks, generated-runtime parity, the focused XSS
regression test, the full test suite, security checks and Cloudflare build.
