# ADR: TypeScript search controller and privacy-safe group discovery

- Date: 2026-12-27
- Status: Accepted

## Context

Global search already isolated message queries by account and excluded E2E/secret conversations from message results. Public-group discovery selected the E2E mode but did not filter it, and signed-avatar requests could complete after a controller was disposed or the active account changed. The controller also wrote its search-kind global without guarding a missing window.

## Decision

1. Move SearchController into a TypeScript-owned runtime and preserve the existing JavaScript module path as a generated compatibility facade.
2. Normalize account IDs to strings consistently across search, history, and message membership checks.
3. Exclude secret and non-`off` E2E groups from public-group search results.
4. Bind signed-avatar cache entries to the initiating account and discard responses after account change or disposal.
5. Keep existing search tabs, page markup, delegated navigation, query limits, and CSS classes unchanged.
6. Make search-kind global assignment safe when no window is present.

## Consequences

- Existing application imports and page entrypoints remain unchanged.
- Search no longer offers secret/E2E groups as public join targets.
- A signed-avatar response from a stale account cannot repopulate the disposed or current controller cache.
- No database, RLS, authentication, message-delivery, or E2E cryptographic behavior changes.

## Verification

Run `npm run typecheck`, the search controller/account-switch/navigation tests,
`npm run check:syntax`, and the repository verification workflow.
