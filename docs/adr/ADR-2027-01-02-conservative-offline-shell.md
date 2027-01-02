# ADR: Conservative offline application shell

- Date: 2027-01-02
- Status: Proposed in PR #314

## Context

The service worker previously handled push notifications only. After the application had been closed, a device without network access could not reopen the static RIM shell, even when the user had already visited the application.

A broad offline cache would be unsafe for a messenger: authentication, message history, private media, REST responses and Realtime traffic must not be cached by a generic service worker.

## Decision

Use a narrowly scoped same-origin cache in the existing service worker:

- Network-first for document navigations. A successful response refreshes the cached app-shell document; a network failure returns the cached shell.
- Runtime cache only for same-origin static resources under `/assets/`, `/icons/`, and `manifest.json`.
- Never intercept non-GET requests, cross-origin resources, REST/Auth/Storage API routes, or Realtime connections.
- Ignore opaque responses and treat cache quota/write failures as non-fatal.
- Delete obsolete caches with the `rim-shell-` prefix during activation.

## Consequences

- A previously opened RIM installation can reopen its static shell while offline.
- Static resources are available offline only after they have been successfully fetched at least once.
- The decision does not claim offline authentication, background message delivery, media upload, or complete offline chat synchronization.
- The existing push notification URL validation and notification-click behavior remain in the same worker.

## Migration ledger alignment

The production migration was recorded by Supabase as version `20270102051959`. The repository migration filename uses the same version so the CLI ledger and source tree identify the same migration. The PostgreSQL integration workflow references this canonical filename.

## Verification

The service-worker unit tests cover shell fallback during an offline navigation, same-origin static asset caching, and the exclusion of REST API routes. The repository's PR workflow also builds the Cloudflare deployment assets and runs the full regression suite.
