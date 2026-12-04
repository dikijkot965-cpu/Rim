# RIM 4.1.8 — Iteration 205 (2026-12-04)

## Authentication and session lifecycle

- Password registration now uses the same bounded timeout policy as password sign-in.
- Rejected network requests are caught and returned as structured errors; the registration button is released in all outcomes.
- Account creation and subsequent application-bootstrap failure are reported as distinct states.
- Email-confirmation feedback is preserved after returning to login mode.
- Successful recovery clears the phrase/code fields before app bootstrap.
- Sign-out clears the legacy lexical user bridge in addition to window.currentUser.

## Telegram OIDC cleanup

- Provider-denied and cancelled callbacks now consume the pending PKCE verifier/state record from sessionStorage.
- Added regression coverage proving the verifier is removed and callback parameters are scrubbed from the URL.

## Local E2E identity-vault integrity

- Stored identity records are checked for required private/public key material, supported CryptoKey algorithms and P-256 public JWK structure.
- One-time-prekey identifiers must be unique and valid.
- The stored signed prekey is cryptographically verified against the stored identity signing key before the record is reused.
- Incomplete or inconsistent records fail closed; the vault does not silently replace a potentially recoverable identity.
- Added regression tests for missing fields, malformed key material, duplicate prekey IDs and tampered signed-prekey signatures.
- Signal SDK version, Signal message format and the E2E cryptographic algorithm are unchanged.

## Runtime version integrity

- Logger, public window.RIM API and rim:ready event now report the same version as package.json.
- Project verification checks the public runtime markers, visible HTML build marker, cache-busting asset versions and BUILD_INFO.txt against package metadata.

## Bootstrap error rendering

- Module startup failure notices are now assembled with DOM nodes and `textContent` instead of interpolating exception messages into `innerHTML`.
- The reload action is bound with `addEventListener`, removing the inline event-handler string from this error path.
- Added regression coverage for text-only error rendering.

## Verification requirements

- Full unit/regression tests, required Playwright browser smoke tests, Signal relay integration tests, Cloudflare build and archive integrity are required before release completion.
- No production SQL migration or Supabase schema mutation is included in this iteration.


### Security follow-up
- Removed inline JavaScript handlers from chat-info actions. Conversation and peer identifiers now travel through escaped DOM data attributes and are consumed by a delegated event listener, avoiding the unsafe HTML-entity-to-JavaScript-string boundary.
- Added regression coverage for a hostile peer identifier containing attribute-breaking characters and for dispatching the intended peer ID through the DOM action handler.
