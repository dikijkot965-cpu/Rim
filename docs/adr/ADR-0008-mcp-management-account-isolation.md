# ADR-0008: Account-bound MCP connection management UI

- Status: Accepted
- Date: 2026-12-13
- Scope: RIM Messenger MCP connection settings UI and client service.

## Context

MCP token creation and rotation return credentials that are intentionally displayed only once. These operations are asynchronous. A user can close and reopen the settings modal, or switch RIM accounts, before a response arrives. Without lifecycle binding, a late response can place one session's token into a different modal or account context. A token rotated after its modal closes can also become active without being shown to the user.

## Decision

- Give each MCP settings modal a monotonically increasing generation.
- Bind list refreshes, create/revoke/rotate actions and token rendering to both the modal instance and its generation.
- Clear any rendered token when disposing the modal.
- Bind MCP management service responses to the authenticated user ID observed before the request; reject results if the current account changes before the response returns.
- If token creation or rotation completes after the originating modal has been disposed, do not reveal the token. Attempt to revoke the newly created or rotated connection instead.
- If automatic revocation of an undisclosed token fails, emit a user-visible warning.

## Consequences

- Old asynchronous work cannot write into a newly opened settings modal.
- A credential is not shown across an account switch.
- Closing the settings modal during creation or rotation may result in the new token being revoked rather than retained. This is intentionally fail-safe: the user can repeat the operation from the active session.
- Account changes during an Edge Function request cause the client to discard the response. The backend remains authoritative for owner checks.

## Verification

Regression tests cover late rotation, late creation, stale list refresh, and account changes during a management request. The main-branch suite verifies these cases with the full application tests.
