# Chat delivery and mobile composer performance

Date: 2026-12-16  
Scope: message send path, timeline rendering, composer sizing and Android viewport updates.

## Findings

1. The text-send path performed the direct-chat permission check and the mandatory server-side E2E scope check sequentially. Both are independent reads; their latency was additive.
2. Every timeline render fetched sender profiles again, even when the same participants were already displayed.
3. Every render replaced the entire message-list HTML. A single new message therefore recreated existing message DOM nodes and could interrupt media hydration.
4. The message textarea had two input resize paths: the inline `oninput` attribute and the controller's DOM listener.
5. The composer controller allowed 160 px while the CSS limited the visible field to 120 px.
6. Viewport focus and blur handlers scheduled several fixed-delay measurements in addition to visualViewport resize/scroll events. The events could trigger redundant layout work.

## Changes

### Send path
- Show an ephemeral optimistic bubble immediately while the network operation runs; it is local UI state only and is never persisted as plaintext.
- Replace that bubble with the accepted server message, deduplicating an early Realtime copy; on failure remove the temporary row and restore the draft.
- Run the conversation send-permission check and mandatory E2E scope inspection concurrently.
- Preserve fail-closed behavior: unknown conversation types, missing scope dependencies and failed scope checks still stop the send. No plaintext fallback is introduced for E2E-enabled conversations.
- Preserve account-switch checks, rate limits, idempotent outbox behavior and server-side message persistence.

### Timeline rendering
- Cache sender profile projections for five minutes and deduplicate concurrent lookups by user ID.
- Paint message text synchronously before profile lookup or media URL signing; a slow profile request cannot delay the bubble.
- Cache sender profile projections for five minutes and deduplicate concurrent lookups by user ID.
- Append new message articles to the existing timeline when the previous rows are unchanged.
- Retain full reconciliation for edits, deletes, reordered history, changed receipt context and other non-append updates.
- Keep profile and media enrichment asynchronous. If a render supersedes a pending hydration pass, remaining profile and media work is eligible to resume in the next pass.
- Avoid invalidating an in-flight media hydration pass when a render request has no visible timeline changes.
- Render an immediate local outgoing bubble with an explicit “Отправляется” state, then reconcile it with the server row; remove it and restore the draft on failure.
- Deduplicate the server row if Realtime delivers it before the send request resolves.

### Conversation list
- Replace full `innerHTML` rebuilds with keyed DOM reconciliation using conversation IDs.
- Preserve existing row nodes, avatar elements, focus and row-local state when previews, unread counts or ordering change.
- Move existing rows when sort order changes and remove only stale rows.
- Keep the Favorites destination node stable instead of deleting and recreating it on every refresh.
- Use minimal keyed insertions: unchanged rows are not detached and reattached during a no-op render.
- Return the loaded conversation list as soon as the first paint is available; peer/profile and avatar enrichment continues asynchronously and cannot hold navigation open.
- Keep the last visible rows in place while a refresh request is pending; only show a loading state for an initially empty list, and preserve stale-but-usable rows if refresh fails.

### Search
- Cache signed avatar URLs in memory for 55 minutes (shorter than the one-hour URL lifetime).
- Deduplicate concurrent signed-URL requests by account and storage path; share the same cache across people, channels and groups without reusing signed URLs after an account switch.
- Bound the cache to 500 entries and clear it when the search controller is disposed.

### Composer and viewport
- Remove the duplicate inline textarea input handler; the controller owns the resize listener.
- Coalesce textarea measurements to one animation-frame callback.
- Align controller and CSS limits at 40–120 px; long messages scroll inside the textarea.
- Resize after send clears the textarea without retaining the previous expanded height.
- Coalesce visualViewport resize/scroll, orientation, focus and blur updates into one animation-frame callback.
- Avoid rewriting viewport CSS variables when their values have not changed.
- Preserve the user's scroll position when they are reading older messages.

## Files and modules

- `src/application/message-command-service.js` — concurrent permission and E2E preflight.
- `src/application/message-list-renderer.js` — profile cache, append-only DOM updates and media-hydration sequencing.
- `src/application/composer-chrome-controller.js` — animation-frame textarea sizing.
- `src/application/viewport-controller.js` — coalesced viewport measurements.
- `src/composition/message-commands-surface.js` — reset composer sizing after immediate clear.
- `assets/css/rim.css` and `index.html` — single composer input path and aligned mobile layout.

The Cloudflare build script copies `src`, `assets` and `index.html` into the generated `dist` and `cloudflare-pages` outputs. Generated copies must be refreshed by the normal build; do not hand-edit generated output.

## Regression coverage

- Composer resize batching, maximum height and synchronous fallback.
- Viewport event coalescing, stable CSS variable writes and preservation of older-message scroll position.
- Incremental timeline append and sender-profile cache reuse.
- Concurrent send permission and E2E scope preflight.

Run the repository's configured checks:

```sh
npm run check
npm run check:syntax
npm run check:inline-scripts
npm test
npm run build:cloudflare
```

## Verification boundary

The source changes and regression tests are committed to `main`. The build, required browser smoke tests, architecture/syntax checks, full unit/regression suite, Signal relay integration tests, generated browser bundle publication, GitHub Pages deployment and downloadable release publication completed successfully on 2026-12-16. Real Android keyboard behavior and end-to-end send latency on a physical device still require device/session acceptance. No Supabase migration, production database write or E2E policy relaxation is part of this performance work.
