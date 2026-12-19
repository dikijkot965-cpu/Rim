# Legacy inventory — current state (2026-12-17)

## Historical source tree

The repository retains 24 ordered classic scripts under `assets/js/legacy/`. They are **not loaded by the current `index.html` runtime**. The Cloudflare build removes this directory from both `dist/` and `cloudflare-pages/`, and fails if it appears in either public output.

The source files remain available for regression tests, historical comparison and migration archaeology. Their presence in Git must not be interpreted as runtime execution. Do not mass-delete them until their test-fixture and historical dependencies have been inventoried.

## Active compatibility surface

The current application still has compatibility work, but it is narrower and separate from the historical directory:

- `assets/js/rim-runtime-bootstrap.js` — active classic bootstrap extracted from legacy script 02. It provides the Supabase client, lexical application state, auth/session initialization and the module-readiness barrier.
- `assets/js/core/rim-primitives.js` and `assets/js/core/rim-core-release.js` — active classic core entrypoints.
- `src/compatibility/legacy-bridge.js` — strict adapter for the remaining bootstrap-owned state. Every state and notification port is required; optional no-op/fallback ports are forbidden.
- `src/application/legacy-entrypoint-registry.js` — registry for classic entrypoint ownership. Conversation list, message rendering, conversation opening, timeline loading/subscription, read receipts, reply cancellation and list rendering now use injected modular ports; the temporary `__RIM_MODULAR_OPEN_IMPL` global shim, unused `__RIM_OPEN_CONVERSATION_OWNED` flag and redundant list/message-renderer ownership flags are retired. The classic `initializeApp` function is now only a readiness-gated trampoline into `AppBootstrapController`; the shell composition no longer reaches into `__RIM_LEGACY_CONTEXT` for client/user fallbacks, and the bootstrap controller and ImperialFeaturesController read their injected user ports only. its duplicate profile/settings/chat hydration body is removed. Auth, session, profile, appearance, chat, channel, composer, modal, music and navigation entrypoints now delegate by function identity rather than mutable `_OWNED` flags. The classic bootstrap retains only fail-visible stubs and early platform setup; duplicate credential handling, profile/settings queries, message input behavior, modal HTML injection and section switching and back-navigation DOM mutation have been removed.
- `index.html` — still owns shell/auth markup, parts of Feed and some inline event/bootstrap behavior. Separate bridge scripts also remain explicit entrypoints.

## Migration rules

1. New application behavior belongs under `src/`; do not add new runtime features to `assets/js/legacy/`.
2. Keep the old source tree out of public build artifacts.
3. Move one bounded responsibility at a time behind an injected port or application service.
4. Add unit/contract tests and browser characterization coverage before retiring a live bootstrap or compatibility port.
5. Do not delete the bootstrap, bridge, registry or inline shell/feed code until all consumers have moved and login, open/send, channels, groups, media and mobile keyboard smoke tests pass.

## Verification

- Inspect `index.html` for direct references to `assets/js/legacy/`.
- Run `npm run build:cloudflare` and verify the build guard confirms the directory is absent from both public outputs.
- Run `npm run check`, syntax checks, the full unit suite and required browser smoke tests.
- Treat physical Android and authenticated two-account acceptance as separate gates; a green Node suite does not replace them.


## Retired duplicate creation fallback — 2026-12-19

- Removed `assets/js/rim-creation-fallback.js` from the runtime and source tree. It duplicated Feed composer open/close/draft/publish delegation already owned by the inline Feed controller in `index.html` and the `FeedPostCommandService` published through `bindFeedSurface`.
- Its local-only Feed renderer was unreachable in normal startup: the inline Feed code installs `window.renderFeedList` before the fallback script is loaded. The fallback's creation selector had no matching `data-rim-fallback-create` element in `index.html`.
- No Feed publishing, draft, media, or community-creation behavior was removed. The canonical handlers and server-backed publisher remain in place.
- Regression guard: `tests/creation-fallback-retirement.test.js` verifies the obsolete script is neither shipped nor referenced and that the canonical Feed composer/publisher entrypoints remain present.
