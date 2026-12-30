# ADR-0006: Validate MCP OAuth redirects at the browser trust boundary

- Status: Accepted
- Date: 2026-12-13
- Scope: RIM Studio MCP authorization handoff handled by the RIM Auth browser bridge; this ADR does not change the separate RIM Messenger scoped-token endpoint.

## Context

The browser bridge receives an authorization request, authenticates the user through the existing RIM Auth session, displays requested scopes, and posts the decision to the fixed RIM Studio authorization endpoint. The endpoint returns a redirect URL for the MCP client. Navigating to a URL supplied by a network response without binding it to the original request would let a compromised or misconfigured authorization response redirect the browser to an unrelated origin.

Restricted browser storage can also throw during both reads and cleanup, so storage availability must not be a prerequisite for safely processing an in-memory authorization handoff.

## Decision

- Validate the requested redirect URI before displaying consent: HTTPS, or HTTP only for loopback hosts; no userinfo or fragment.
- Validate the authorization response redirect again before navigation.
- Require the returned origin and path to match the original redirect URI, preserve its original query parameters, and require exactly one OAuth state value equal to the request state.
- Require exactly one non-empty authorization result: either one `code` or one `error`; reject missing, duplicate, empty, or contradictory code/error parameters.
- Require the S256 code challenge to be the canonical 43-character base64url SHA-256 digest length (the 43–128 character range belongs to the verifier, not the S256 challenge).
- Never put the RIM access token in a URL; send it only in the Authorization header to the fixed decision endpoint.
- Treat sessionStorage as best-effort persistence. A storage exception must not abort startup or bypass request validation.

## Consequences

- A redirect response that does not match the initiating request is rejected and the consent action remains retryable.
- OAuth state is checked at the final navigation boundary, not merely when parsing the inbound handoff.
- The browser can complete a valid in-memory handoff even when sessionStorage is blocked.
- The authorization worker remains responsible for registered-client redirect matching, code issuance, PKCE verification, and one-time code semantics; this browser check is defense in depth, not a replacement for server validation.

## Verification

Regression tests cover mismatched origins, mismatched state, blocked storage reads and blocked cleanup. The dedicated MCP Auth browser-bundle workflow runs the focused tests and builds the same-origin RIM Auth entrypoint.
