# ADR — TypeScript channel directory and lifecycle-safe interactions

- Status: accepted
- Date: 2026-12-27
- Scope: channel directory read model and browser interaction layer

## Context

The channel directory attached listeners to search, category and scope controls only when creating those controls. Disposal left the controls in the DOM with closures over the old controller, so a replacement controller could not reliably take ownership. In addition, unjoined private-channel cards exposed the same open action and keyboard focus path as public or subscribed channels. Subscription IDs could also arrive as numbers while rendering compared them as strings, and avatar URLs were HTML-escaped but not protocol-validated.

## Decision

- Introduce a TypeScript-owned public controller boundary and explicit repository, channel, user and result contracts.
- Normalize subscription identifiers to strings at the read-model boundary.
- Permit card-level open/click/keyboard actions only for public channels or channels the user has joined.
- Validate avatar media URLs with the existing channel media URL policy before rendering image elements.
- Bind filter controls idempotently and detach their listeners on disposal; a replacement controller can safely bind existing DOM controls.
- Preserve the existing repository API, public browser methods and channel action names.

## Consequences

The UI no longer presents an open action for an unjoined private channel. Recreating the controller does not retain listeners from the previous instance. The database, RLS policies, E2E behavior and channel-feed runtime remain unchanged.
