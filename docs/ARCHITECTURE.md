# RIM 2.1 — architecture and operating model

## TypeScript migration snapshot — 2027-01-02

- The runtime synchronization manifest registers **182 TypeScript-owned runtime modules**. The `src/` inventory contains **203 JavaScript runtime entrypoints**, of which 182 have authoritative TypeScript sources and 21 remain JavaScript-only: **89.7% runtime ownership by unique module count**. This is not a line-of-code or feature-completion percentage.
- The source inventory contains 399 files: 203 JavaScript runtime entrypoints and 196 TypeScript files. Fourteen TypeScript files provide type-only contracts and do not emit runtime modules.
- `src/application/message-send-queue-service.ts` is now registered as the authoritative source for the existing per-conversation FIFO send queue. Its generated JavaScript entrypoint remains unchanged in behavior; the typecheck now covers generic async/synchronous results and rejects invalid identifiers/operations. Runtime tests additionally cover blank IDs, numeric IDs, synchronous throws, queue recovery and idempotent disposal. Queue semantics remain: serial sends within one conversation, independent concurrency across conversations, and rejection of not-yet-started work on disposal.
- `src/composition/features-surface.ts` owns the typed browser route, message identity, logger, lifecycle and conversation-list activity contracts for Favorites, Lite Writer and local music. Its generated `.js` entrypoint preserves the existing runtime import path.
- `src/composition/social-surface.ts` is now the authoritative typed composition root for direct chat, profile lookup, group invitations, reports and forwarding. It uses the service-owned client/user/message/conversation contracts, typed report and E2E scope inputs, browser globals, logger and lifecycle ports; the generated `.js` entrypoint preserves the runtime import path. Forwarding keeps the hide-sender and caption arguments intact.
- `src/features/favorites-workspace.ts` is now the authoritative implementation for the Favorites overlay, note/message persistence, deletion, user/session guards and Lite Writer launch. The Supabase query contract, favorite rows, identity, UI tabs, browser dialogs and logger are typed; the generated JavaScript keeps the existing feature import path. The TypeScript migration does not change the database schema or RLS policy.
- Feature-surface browser routes and `__RIM_FEATURES_SURFACE_OWNED` use nested `bindOwnedGlobal` leases. Parent and child surfaces can be disposed out of order without resurrecting a dead handler or clearing a live ownership marker. Teardown closes Favorites, flushes/disposes Lite Writer, disposes music/player resources, removes the owned music root, then releases route leases.
- `LiteWriterWorkspace.dispose()` is idempotent, invalidates pending document loads, flushes the active draft and queued saves, clears autosave timers, and removes the editor root. Regression tests cover repeated disposal and feature-surface resource release.
- `src/composition/conversation-open-surface.ts`, `src/composition/chat-runtime-surface.ts` and `src/composition/conversation-session-surface.ts` expose explicit adapter contracts for repository access, authenticated identity, conversation/message projections, Realtime bindings, lifecycle scopes and browser globals. Compile-time negative tests reject incomplete conversation and message identities.
- Chat-runtime and conversation-session global routes are registered with `bindOwnedGlobal` leases. Teardown restores prior handlers and markers, supports nested owners and out-of-order disposal, and does not erase unrelated later replacements. This also closes the prior stale `getProfiles` and `rimApplyConversationShell` global lifetime gaps.
- `bindOwnedGlobal` tracks the active lease by identity, not only by the value installed on `window`. This is required for nested scopes that intentionally publish the same primitive ownership marker; disposing a parent cannot erase a live child marker.
- `src/composition/groups-surface.ts` owns the typed composition ports for group commands, settings, public directory and Zladen administration. It registers browser compatibility routes and ownership flags through nested leases; disposal restores a previous owner only if the current surface still owns the binding, skips already-disposed parents during out-of-order teardown, and is idempotent. The generated JavaScript remains the browser ESM import target.
- `src/security/e2e/media-crypto.ts` owns the typed AES-256-GCM media encryption/decryption boundary. It snapshots caller bytes before asynchronous work, binds account/conversation/message identity and media metadata into AAD, validates untrusted descriptors, and clears owned plaintext/content-key byte arrays on all exit paths. The Signal-protected descriptor shape and existing JS runtime import remain unchanged.
- `src/security/e2e/protocol-provider.ts` owns the typed adapter contract between RIM and the pinned Signal SDK. It validates provider/client surfaces, module namespace shapes and relay connection state while keeping SDK imports lazy and memoized. The RIM protocol profile and existing JavaScript runtime import remain stable.
- Feature and group composition teardown restore prior routes only while the current handlers are still owned by the disposing composition instance; a later owner is not overwritten, and nested leases prevent out-of-order disposal from resurrecting an inactive parent. Group controller disposal is consolidated behind one idempotent lifecycle function.
- Favorites, Lite Writer and local music implementation files remain JavaScript-only. This increment migrates their composition boundary, not their internal feature implementations.
- The pinned TypeScript compiler and generated-runtime parity checks remain enforced by GitHub Actions. Group form-input type contracts now represent missing values explicitly, preserving the existing runtime validation. Media crypto input snapshots and descriptor cleanup are hardened without changing the AES-GCM wire format or Signal envelope. No SQL, RLS, storage, message payload or production deployment changes are part of this increment.


- `src/composition/community-creation-surface.ts` owns the typed browser, DOM, lifecycle, logger, profile lookup, container and group/channel command ports for the shared community-creation modal. The generated JavaScript entrypoint preserves the existing runtime import path; compile-time negative tests reject incomplete command and browser contracts. Secret visibility continues to map to the existing E2E-required domain commands. External directory and secret-chat routes now normalize synchronous throws and rejected promises into logged, user-visible failures. No SQL, RLS or authorization behavior changed.

## TypeScript migration continuation — channel read boundaries — 2026-12-29

- Channel directory and channel settings read adapters now have TypeScript-owned query/result contracts. Authorization remains in existing RLS/RPC boundaries; invite retrieval remains opt-in and avatar signing best-effort.
- The active classic-bootstrap bridge validates unknown input before exposing its frozen required-port adapter. The E2E lab marker parser returns a closed scope union or null.
- Existing JavaScript ESM entrypoints are generated compatibility artifacts. No SQL, RLS, membership mutation, E2E cryptography or message payload behavior changed.


## TypeScript migration snapshot — 2026-12-29

- The runtime synchronization manifest registers **139 TypeScript-owned runtime modules**. Sixteen additional `.ts` / `.d.ts` files provide type-only contracts and do not emit runtime modules.
- The current `src/` inventory contains 194 JavaScript runtime files: 139 generated JavaScript ESM compatibility entrypoints and 55 JavaScript-only modules. Runtime TypeScript ownership is **71.6% by unique runtime module count** (not lines of code). The pinned compiler and generated-runtime parity checks run in GitHub Actions.
- The banking application service and RPC-only repository now have typed commands for bank administration, deposit/loan products, applications and contract operations. The central-bank policy domain, application service and RPC-only Supabase repository also have typed contracts for rate decisions, liquidity operations and server-authorized RCB operations. Username-handle and general marketplace services/repositories are now typed, with canonical minor-unit price validation and strict product-attribute keys. Channel securities domain, authenticated service and RPC repository now have explicit equity/bond, order and Realtime contracts. The financial Ledger and exchange RPC adapter now implements the existing FinancialRepository port with typed payloads and Result errors. The music domain has TypeScript-owned track validation and listening statistics modules. The marketplace domain now has typed product validation and username-handle listing contracts; product prices use the shared canonical integer-minor-unit parser.
- `ChannelCommandService` fails closed when browser confirmation is unavailable. Leave, invite revocation and destructive moderation cannot proceed merely because the confirmation adapter is missing.
- The Zladen bot lifecycle service and public group-directory RPC repository/controller now have typed Edge Function, storage, pagination, DOM, modal and visibility contracts. Installation requests are coalesced per authenticated user, telemetry failures cannot replace operation results, group visibility filtering fails closed for malformed private/secret/E2E flags, and directory request-sequence cancellation remains intact.
- Existing JavaScript import specifiers remain stable. Migrated `.js` entrypoints are generated compatibility artifacts; corresponding `.ts` files are authoritative.
- The migration remains incremental. The 55 JavaScript-only modules are not considered migrated, and large UI/composition boundaries are not converted by adding declaration-only wrappers.

## Typed group administration and imperial session lifecycle — 2026-12-28

- `group-command-service.ts` and `group-settings-controller.ts` provide strict TypeScript contracts for group creation, membership, settings, invitations, ownership transfer, avatar storage and delegated modal interactions while preserving the existing Supabase RPC and browser-global compatibility boundaries.
- Group leave and member removal now fail closed when no confirmation adapter exists. The admin session-revocation command follows the same rule; callers must explicitly opt into bypass through the existing option.
- `imperial-session-controller.ts` now owns the imperial role and notification projection. It safely handles a missing browser window, invalidates stale reads, resets authorization and badge state when the active account changes, and prevents a failed role lookup for a newly selected account from retaining the previous account's superadmin projection.
- No SQL migrations, RLS policies, financial ledger behavior or E2E cryptographic protocol changes are included.


## Typed administrative command boundary — 2026-12-28

- `src/application/admin-command-service.ts` owns the typed application boundary for platform settings, role updates, user listing/search, ad campaigns, notification campaigns, notices, analytics and session revocation.
- The Supabase adapter surface, query builder operations, storage operations, authenticated user identity and command inputs are explicit TypeScript contracts; response identifiers are narrowed before use.
- Missing Supabase client state returns a controlled Result failure rather than throwing from the admin command boundary.
- Notification campaign image uploads are cleaned up when the campaign row cannot be persisted, avoiding orphaned advertising objects.
- Existing RPC names, table names, storage bucket, JavaScript ESM import path and fail-closed session-revocation confirmation are preserved.
- No SQL, RLS, ledger or deployed-resource changes.


## Imperial cabinet feature controller TypeScript boundary — 2026-12-28

- `src/application/imperial-features-controller.ts` owns bulletin-board, notification, achievement, member-card and notification-settings UI behavior.
- Supabase query-builder, authenticated-user, browser-window, modal and notification ports are explicit; database result arrays and nested achievement/profile records are narrowed before rendering.
- Browser-global binding safely no-ops without a window adapter, invalid dates render as a neutral placeholder, and bulletin moderation accepts only approved/rejected transitions.
- Existing table names, query ordering/limits, DOM selectors, delegated close behavior and JavaScript ESM import path are preserved.
- No SQL, RLS or deployed-resource changes.


## Typed calls placeholder and shell modal controllers — 2026-12-28

- `calls-placeholder-controller.ts` defines the typed page-rendering port and preserves the explicit “not yet connected” state; it does not pretend to initiate media calls.
- `shell-modal-controller.ts` owns the typed DOM/window modal contract, tracks and removes backdrop listeners, restores prior global functions only when its own bindings are still installed, and safely no-ops when a browser window is unavailable.
- Existing modal root ID, backdrop behavior, nested-settings return callback and legacy global names are preserved.
- No call signaling, media server, database, RLS or deployed-resource changes.

## Typed chat and navigation application services — 2026-12-26

- `src/application/navigation-section-controller.ts` now owns typed primary-tab navigation and catches both synchronous loader errors and rejected asynchronous section loads, preventing unhandled promise rejections during channel/music/feed navigation.
- `src/application/member-card-controller.ts` now types the member-card profile query, rendering and delegated close action. Malformed profile dates fall back to an em dash instead of rendering `Invalid Date`.
- `src/application/resolve-chat-header.ts` and `src/application/direct-chat-service.ts` now provide strict contracts for peer resolution and direct/secret conversation creation. Resolver refresh failures preserve cached peer identity; direct-chat operations retain account-switch guards and per-target in-flight exclusion.
- `src/application/paint-direct-peer-header.ts` is the authoritative strict TypeScript source for direct-chat header title, presence and avatar projection; its existing JavaScript ESM path remains the runtime compatibility surface and is generated by `scripts/sync-typescript-runtime.mjs`.
- The boundary explicitly models cached peer identity, presence timestamps, avatar application, DOM nodes and stale-navigation predicates. The cached identity/presence still paints before the asynchronous authoritative header refresh.
- A missing document adapter is now treated as an unavailable presentation surface rather than causing a dereference failure. Resolved profile activation remains owned by `ConversationShellController`; this module does not add duplicate click handlers.
- No database, RLS, message payload, presence authorization or E2E behavior changes.


## Typed compatibility, financial identity and community creation — 2026-12-27

- `legacy-entrypoint-registry.ts` is now the typed source for the classic-script wrapper registry. Its ownership-aware disposal behavior is unchanged; the generated JavaScript file remains the runtime compatibility path.
- `financial-recipient-resolver.ts` formalizes the immutable recipient identity contract: username lookup resolves once to an auth UUID, validates the returned UUID and username, and freezes the result before confirmation/settlement.
- `community-creation-service.ts` types the existing group/channel command boundary, including the separate group-invite username and channel-handle validation contracts.
- `shell-page-controller.ts` types the full-page overlay and legacy navigation-global bridge while retaining the existing DOM/CSS contract. Disposal now restores prior globals only when the controller still owns them, so stale shell callbacks do not survive teardown and later owners are not overwritten.
- Runtime synchronization now registers these four modules and rejects duplicate TypeScript source/output mappings. No database schema, RLS policy, Storage policy, message payload or E2E cryptographic behavior was changed.

## Typed appearance preferences — 2026-12-27

- `src/application/appearance-preferences-service.ts` is now the strict TypeScript source for theme and language preference hydration, local application, and `user_settings` synchronization. Its contracts cover the supported theme/language values, storage, Supabase query boundary, DOM labels, and optional Android native system-bar bridge.
- Invalid persisted theme/language values are rejected in favor of a supported preference; missing Supabase client state for a signed-in user's save returns a controlled synchronization error rather than leaking a property-access exception.
- The generated JavaScript ESM entrypoint remains the runtime compatibility path. Existing theme aliases (`halloween-imperial` and `new-year`), storage keys, settings payload, and native system-bar behavior are preserved. No schema, RLS, auth, message delivery or E2E cryptography changed.

## Current runtime status — 2026-12-17

- `assets/js/legacy/` contains 24 historical scripts retained for regression tests and migration archaeology. `index.html` has no script tags referencing this directory.
- `scripts/build-cloudflare.mjs` removes the historical directory from both Cloudflare and Pages outputs and fails if it leaks into a public artifact.
- Active classic entrypoints include `assets/js/rim-runtime-bootstrap.js`, `assets/js/core/rim-primitives.js` and `assets/js/core/rim-core-release.js`. The bootstrap was extracted from legacy script 02 and still owns the Supabase client, lexical state, auth/session bootstrap and module-readiness barrier.
- `src/compatibility/legacy-bridge.js` remains the single strict, fail-fast adapter for the classic bootstrap state; only `src/app.js` reads the `__RIM_LEGACY_CONTEXT` global, and `ImperialFeaturesController` no longer falls back to `window.currentUser` when its injected user port is absent, and composed feature modules consume the adapter ports; message commands and channel feed mutations no longer read the global context/database fallback; channel publishing requires its repository client and message action state comes only from injected getters. all state and notification ports are required, with no silent getter/notifier fallback. `src/application/legacy-entrypoint-registry.ts` is the source of truth for the remaining bootstrap entrypoint wrappers; `src/application/legacy-entrypoint-registry.js` is its generated compatibility artifact. Conversation loading, rendering, timeline loading, subscription, read receipts, reply cancellation and list rendering are injected modular ports. The conversation-open path no longer publishes a temporary global opener shim and ownership flag; only the initial-session bootstrap trampoline and minimal platform shims and the explicitly used translation helper remain classic; the old profile/settings/chat initialization body has been removed. `index.html` still contains shell/auth/feed markup and some inline behavior.
- Do not delete the bootstrap, bridge, registry or inline shell/feed code solely because the old legacy directory is no longer loaded. Move each remaining responsibility behind tested module contracts and browser smoke coverage first.

## Honest status

RIM has a modular, dependency-injected application core. The historical `assets/js/legacy/` tree is retained in the source repository for regression fixtures and migration archaeology, but is not loaded by the current `index.html` runtime and is removed from Cloudflare/Pages build outputs. This does **not** mean all compatibility work is complete: the active classic bootstrap, compatibility adapter, entrypoint registry and portions of the inline shell/feed remain.

## Layers

- `src/core/`: Result values, domain errors, event bus, dependency container, structured logger and health registry. No Supabase or DOM business rules.
- `src/domain/`: pure rules and conversation title policy.
- `src/application/`: use cases orchestrating domain and repositories.
- `src/infrastructure/supabase/`: database adapters. RLS remains the authorization boundary.
- `src/features/`: feature-level UI modules (Favorites and local music).
- `src/compatibility/`: the active adapter boundary for the remaining global application state.
- `assets/js/legacy/`: historical source/test material only; not a current runtime entrypoint. New features must not be added here.

## Dependency direction

`features/application -> domain` and `infrastructure -> domain contracts`. Domain code must not import DOM, Supabase, or legacy globals. Composition and dependency injection happen in `src/app.js`.

## Configuration and secrets

The browser contains only the Supabase publishable key. Never put `service_role` or a secret key into this static application. Browser environment variables are not secret. Privileged operations belong in Edge Functions or another trusted server environment. Authorization must be enforced by RLS/server-side checks, not UI checks.

## Error handling and observability

- Supabase adapters return explicit `{ ok, value }` / `{ ok, error }` results.
- Unexpected errors are normalized to `RimError` at boundaries.
- Logger events carry timestamp, app version and correlation ID.
- `window.RIM.diagnostics()` runs lightweight Supabase Data API and IndexedDB health checks. It is not a complete infrastructure health check.

## Performance rules

1. Paginate all potentially unbounded reads. Never fetch full message history for a chat view.
2. Query only required columns; avoid `select('*')` on high-volume tables.
3. Batch profile and attachment lookups; never perform one query per message.
4. Realtime subscriptions must be scoped to the current user's conversations and disposed when context changes.
5. Use cursor pagination `(created_at, id)` for message history.
6. Keep static assets on a CDN and enable immutable caching for hashed assets.
7. Use server-side aggregation for analytics; do not count large histories in the browser.

## 100,000 users: what this means

100,000 registered accounts and 100,000 simultaneous active connections are very different capacity targets. This code is stateless at the application boundary and is a better base for horizontal scaling, but this release does **not** certify 100,000 concurrent users. That requires a production Supabase plan and capacity review, realistic workload modelling, connection/Realtime quotas, RLS query plans, storage egress analysis, rate limits, monitoring, and load tests against a staging project. Do not run a 100k-user load test against production.

Before claiming a capacity number, test at least these independent workloads: authenticated sign-in bursts, active Realtime sockets, messages/sec, concurrent channel reads, media uploads/egress, and database p95/p99 latency. Establish target SLOs first. The current frontend cannot manufacture backend capacity by itself.

## Legacy migration plan

1. Characterize existing behavior with browser tests before changing a legacy feature.
2. Move one bounded vertical slice at a time (repository + use case + UI) into `src/`.
3. Add a compatibility adapter only at the boundary; do not create another wrapper chain.
4. Remove the legacy implementation only after tests prove feature parity.
5. Do not merge new features into `assets/js/legacy/`.

## Definition of Done

- Unit and characterization tests pass.
- No unhandled promise rejections in smoke tests.
- No missing local assets or syntax errors.
- RLS and storage policies are reviewed for any touched data path.
- Pagination, retry/timeout behavior and error messages are tested.
- Mobile viewport and keyboard interaction are tested.
- Load test is run in staging and report includes p50/p95/p99, error rate and saturation points.
- Rollback artifact is available.


## Historical modernization snapshots

The following dated increments describe the state at the time each change landed. They are not a replacement for the current runtime status at the top of this document.

## Runtime modernization increment 3.1

- `src/application/conversation-list-controller.js` owns the projection of resolved peer identity into the existing legacy chat-list DOM. Profile resolution is batched; avatar work is concurrent and stale renders are discarded.
- `src/application/legacy-entrypoint-registry.js` is the single registry for compatibility wrappers installed by the modular runtime.
- `src/core/disposable-scope.js` owns observers and event listeners and provides deterministic teardown through `window.RIM.dispose()`.
- `src/features/lite-writer.js` serializes autosaves while resolving a server-generated document ID at execution time, preventing duplicate inserts from rapid queued autosaves.

Historical snapshot for this iteration: classic feature implementations were still loaded. Current runtime status is recorded at the top of this document; the historical `assets/js/legacy/` tree is now source-only, while the bootstrap and explicit compatibility boundary remain.

## Runtime modernization increment 4.0.0 — iteration 8

- `src/application/channel-directory-controller.js` owns channel directory rendering, membership-based subscription filtering, stale-request protection and delegated list actions.
- `src/infrastructure/supabase/channel-repository.js` owns the read-only channel-directory query and selects only the fields used by the list.
- Legacy `17` retains channel mutations, moderation/settings and admin utilities; only its directory query/filter/render slice was retired. No legacy file was deleted.


## Runtime modernization increment 4.0.0 — iteration 14

The architecture inventory is maintained in `RIM_MODULE_MAP.json` and is checked against the actual `src/` tree by `npm run check`. Every source module must be assigned to exactly one layer. The project checker also enforces selected dependency-direction rules and checks local assets referenced by `index.html`.

Current modular responsibilities include conversation list/state, message commands/timeline, read receipts, channel directory/feed/settings, group settings, favorites, Lite Writer and local music. The 24 historical classic scripts remain in the repository but are not loaded as the current runtime. The active compatibility surface is the classic bootstrap plus the explicit bridge/registry and remaining inline shell/feed code.

The checker is an architectural guardrail, not a substitute for code review, browser tests, Supabase RLS review or load testing.


## Runtime modernization increment 4.0.0 — iteration 15

- `src/application/conversation-open-coordinator.js` owns the asynchronous lifecycle surrounding the legacy chat opener: pre-navigation cleanup, latest-request cancellation before the opener starts, and latest-request-only post-open side effects.
- `src/app.js` delegates the compatibility entry point to this coordinator. The legacy opener remains responsible for its existing DOM/rendering work; this iteration does not claim to have migrated the full chat-opening implementation.
- The coordinator preserves the original receiver, arguments and return value, and has explicit lifecycle disposal. Five unit tests cover ordering, rapid switching, stale preflight cancellation, failure handling and disposal.
- The coordinator cannot undo state mutations already performed by an older legacy opener that was already in flight when a newer navigation began. Browser-level characterization and migration of the legacy opener's internal responsibilities remain required.

## Runtime modernization increment 4.0.0 — iteration 17

- `src/application/conversation-navigation-controller.js` now owns the active-conversation selection commit and reply-target reset. It issues request tokens, rejects stale commits and validates that the committed conversation ID matches the requested one. The principal legacy opener retains the existing DOM/rendering sequence but no longer writes active conversation state directly when the modular runtime is available.
- The existing inline compatibility context in `index.html` exposes controlled setter closures for active conversation and reply target; `createLegacyBridge` is the only application-facing access point to those legacy lexical variables.
- `MessageTimelineController` tracks older-page requests per conversation, so an in-flight request from a previous chat does not lock the current chat's history pagination.
- Realtime channel replacement now uses a separate request sequence and rechecks the active conversation after asynchronous channel removal, preventing stale subscription attachment during rapid switching.
- These changes have Node-level unit and static integration coverage. A real browser/device two-account test remains required before further legacy wrapper retirement.


## Retired legacy assets and public build boundary

The historical `assets/js/legacy/` scripts are retained in the source repository only where regression tests and migration archaeology still depend on their contents. They are not loaded by the current `index.html` runtime entrypoint. The Cloudflare build removes this directory from both `dist/assets/js` and `cloudflare-pages/assets/js` after staging public assets, and fails if the retired directory appears in either deployment output.

This is a deployment-boundary cleanup, not yet a full legacy-runtime removal: `assets/js/rim-runtime-bootstrap.js`, `assets/js/core/rim-core-release.js`, and the explicit `window.__RIM_LEGACY_CONTEXT` compatibility boundary remain active. Replacing those requires incremental migration of the remaining lexical state and entrypoints; do not delete them until their consumers have been moved and covered by tests.


## Account-scoped asynchronous projections — 2026-12-17

Conversation list projections, read cursors and Realtime callbacks are user-scoped state, not globally reusable cache entries. Every asynchronous operation captures the initiating user ID and validates it again before mutating application state. Realtime subscription startup has its own monotonically increasing generation: stopping or replacing a subscription invalidates callbacks from earlier generations. A conversation ID alone is insufficient to identify a live subscription because an account can change while the conversation shell remains mounted.

Read-receipt cursors currently represent a single peer and are therefore rendered only for direct conversations. They must not be interpreted as proof that all members of a group or channel have read a message. The database model must provide per-member receipt state before group-wide receipt semantics are introduced.

RIN trigger processing follows the same least-read principle: the Edge Function validates the installed personal direct-chat scope and obtains a database idempotency claim before selecting message content. Shared conversations remain on the explicit consent-gated analysis path. Request bodies are bounded to 1 MiB before action processing.


## Channel presentation modules

- `src/application/channel-tab-policy.js` owns the pure channel-tab visibility policy, stale-state normalization, accessible tab markup and keyboard navigation. The controller delegates tab policy rather than owning the tab catalogue.
- `src/application/channel-media-renderer.js` owns safe attachment markup for channel posts. It depends only on the shared HTML escaping and media URL policy helpers.
- `ChannelFeedController` remains the lifecycle/orchestration boundary for loading, event delegation, lazy enrichment and server-authorized mutations. New presentation responsibilities should be extracted as bounded pure modules before the controller grows further.
- UI role checks are defense in depth; Supabase RLS and server-side RPC checks remain authoritative.


## Runtime modernization increment 4.0.0 — TypeScript message timeline

- `src/application/message-timeline-controller.ts` is the authoritative typed implementation for cursor pagination, offline cache reconciliation, local E2E history merging and Supabase Realtime lifecycle. The existing `.js` ESM entrypoint is generated from this source by `scripts/sync-typescript-runtime.mjs`.
- Repository, realtime channel, account identity, history-window, offline-cache and local E2E adapter boundaries are represented by explicit ports. This controller does not own SQL authorization or cryptographic key management.
- Every Realtime catch-up request captures the active subscription epoch. Its result is committed only while the epoch, conversation and account still match. Detaching or replacing a subscription invalidates all older catch-up responses, including a reopen of the same conversation by the same account.
- This is a frontend race-safety guarantee, not a substitute for RLS, backend membership checks, or an end-to-end browser test with two real accounts.


## Runtime modernization increment 4.0.0 — TypeScript forwarding service

- 'src/application/forward-message-service.ts' is the authoritative typed implementation for the existing JavaScript forwarding entrypoint. Supabase query/storage, source/target conversation, account, E2E scope and modal event contracts are explicit.
- A server-side forward now verifies both the active source conversation and the destination. Direct/group source scopes are checked through the E2E scope repository; encrypted/local-only rows and pending/required E2E scopes are rejected before any plaintext destination insert or attachment copy.
- Channel sources remain eligible for ordinary forwarding only when no secret/E2E-required state is present. Cross-scope E2E forwarding still requires a separate decrypt-and-re-encrypt protocol and is not implemented here.
- The picker removes prior delegated listeners before rebinding and exposes deterministic disposal, preventing repeated opens from accumulating event handlers.


## Runtime modernization increment 4.0.0 — TypeScript pinned-message controller

- 'src/application/pinned-messages-controller.ts' is the authoritative typed implementation for the pinned-message modal and compact banner; the existing JavaScript ESM entrypoint is generated by 'scripts/sync-typescript-runtime.mjs'.
- Pin reads capture the active account and conversation identity. Results are committed only if both still match after the asynchronous database read, preventing an old account/chat response from rendering in the current view.
- Modal delegated click handlers are replaced rather than accumulated on repeated opens and are removed by 'dispose()' during module teardown.
- No database schema, RLS or message storage semantics change.


## Runtime modernization increment 4.0.0 — typed channel-feed policy boundary

- Channel-feed date formatting, gesture recognition, media URL validation, tab availability/navigation and the legacy plaintext/E2E gate now have strict TypeScript source contracts.
- Media URL policy remains an allowlist: absolute HTTP(S) URLs without embedded credentials and single-slash root-relative paths are accepted; script/data schemes, protocol-relative URLs, control characters and backslashes are rejected.
- Swipe-to-reply accepts only finite numeric pointer coordinates and a predominantly horizontal leftward gesture. Malformed coordinates do not trigger reply actions.
- Channel tab policy is presentation-only. Manager tab visibility does not grant authorization; Supabase RLS and RPC checks remain authoritative.
- The private-channel plaintext gate remains fail-closed when account/channel context, E2E scope lookup or the scope result cannot be confirmed.
- Existing JavaScript ESM paths remain available and are regenerated from TypeScript before tests and builds. No SQL or cryptographic behavior changed.


## Runtime modernization increment 4.0.0 — typed channel-feed rendering helpers

- HTML escaping, reaction categorization and numeric aggregation now have strict TypeScript contracts.
- Reaction categorization validates the input before calling `codePointAt`; malformed or missing values safely fall back to `symbols` rather than throwing during feed rendering.
- Aggregation now ignores non-array inputs and non-record rows while preserving existing numeric-string and null-value semantics.
- The JavaScript ESM entrypoint remains generated from the TypeScript source. No channel data authorization or storage behavior changed.


## Runtime modernization increment 4.0.0 — typed channel media renderer

- Channel post media rendering now has a strict TypeScript input/result contract and explicitly narrows untrusted post and attachment values before property access.
- Null, primitive and malformed media rows produce the existing unavailable-attachment placeholder; they cannot crash the publication list renderer.
- The allowlisted media URL, escaped attributes, native media controls, file-size labels and legacy single-image fallback remain unchanged.
- No database, RLS or E2E protocol changes were made.


## Runtime modernization increment 4.0.0 — typed channel publication renderer

- The channel publication-card renderer now has a strict TypeScript options contract and runtime narrowing for untrusted post, reaction, channel and profile records.
- Invalid/null publication and reaction rows are isolated rather than crashing the entire feed. Invalid dates fall back to the existing no-date presentation.
- Manager-only actions, E2E plaintext-action suppression, escaped markup, date separators, reaction counts and media integration are preserved.
- No database schema, RLS or E2E protocol changes were made.


## Conversation-list startup consistency and query fan-out

- The initial conversation membership snapshot is published once. Direct-peer identity and message activity are then hydrated concurrently, while a first-paint token prevents profile/Realtime callbacks from rendering an intermediate state.
- The first-paint token is invalidated on account changes, explicit controller invalidation, and failed hydration. Stale completions clear only their own token, preventing an old request from unblocking or blocking a newer user's list.
- Activity and device-local E2E preview hydration support `render: false`, allowing startup to join all data before a single DOM reconciliation.
- Channel latest-post preview queries now run in parallel with conversation and channel metadata queries, in bounded batches of at most 200 channel IDs. The previous implementation queried only the first 200 IDs and awaited the preview query sequentially.
- No RLS, SQL schema, E2E storage or Signal protocol changes were made.


## Typed connection status lifecycle — 2026-12-26

- `src/application/connection-status-controller.ts` is the authoritative strict TypeScript implementation for browser connectivity status and online/offline listener lifecycle; the `.js` entrypoint is generated by `scripts/sync-typescript-runtime.mjs`.
- Listener registration is atomic. If the second listener cannot be attached, the first registration is rolled back. If rollback itself fails, the outstanding listener is tracked; a later bind retries cleanup before adding listeners, preventing duplicates.
- Disposal attempts each listener removal independently; a failure removing one listener does not suppress the attempt to remove the other. Missing browser event APIs do not create a false bound state.
- `navigator.onLine` remains a network hint only. The controller does not mark Realtime healthy on the browser `online` event; the active transport must explicitly clear reconnecting state after confirmed recovery.
- No database, RLS, transport protocol, or message semantics change.


## Typed peer-avatar lifecycle — 2026-12-26

- `src/application/peer-avatar-service.ts` is the authoritative strict TypeScript implementation for signed avatar URL batching, cache and sequence-safe DOM painting; the JavaScript ESM entrypoint is generated by `scripts/sync-typescript-runtime.mjs`.
- Signed URL requests remain deduplicated and batched in groups of at most 100. Disposal is terminal: it settles queued and in-flight request promises, invalidates the active batch generation and prevents late Storage responses from repopulating the cache.
- DOM commits are fenced by service disposal, header sequence, node connectivity, request ID and avatar signature. No database or authorization behavior changes.


## Typed reply-target state — 2026-12-26

- `src/application/reply-target-controller.ts` is the authoritative strict TypeScript implementation for composer reply selection and reply-bar presentation; the `.js` entrypoint is generated by the runtime sync manifest.
- Reply selection requires a non-null, non-blank identifier and a row with a real identifier. This prevents malformed rows from matching a missing input through `String(undefined)` equality.
- Disposal continues to prevent later composer state mutations. No message payload, database schema or send protocol changes.


## Runtime modernization increment 4.0.0 — TypeScript profile and avatar services
- `src/application/profile-realtime-controller.ts` is the authoritative strict TypeScript implementation for profile subscriptions, profile projection and active-header synchronization; the JavaScript ESM entrypoint is generated by `scripts/sync-typescript-runtime.mjs`.
- `src/application/avatar-image-processor.ts` is the authoritative strict TypeScript implementation for avatar file validation, image decoding, bounded center-crop and WebP export. Decoded images are limited to 40 million pixels by default and output dimensions are capped at 1024px.
- Existing runtime behavior and ESM paths remain available. No database schema, RLS policy, profile visibility rule or cryptographic behavior changed.


## Runtime modernization increment 4.1 — TypeScript session lifecycle
- `src/application/session-lifecycle-service.ts` is the authoritative strict TypeScript source for local sign-out orchestration; the existing JavaScript ESM entrypoint is generated by the TypeScript runtime sync manifest.
- The adapter contract makes local-only Supabase sign-out, optional session verification, bounded Realtime cleanup, legacy state reset and optional DOM rendering explicit.
- Existing fail-closed behavior is retained: malformed session reads never prove logout completion, failed channel cleanup does not block auth revocation, and local logout does not invalidate other devices.
- No SQL schema, RLS policy, Signal protocol or message payload changes.



## TypeScript auth entrypoint boundary

- `src/application/auth-entrypoint.ts` is authoritative for the early browser auth bootstrap and is synchronized to the existing JavaScript ESM path.
- The entrypoint explicitly models the browser readiness promise/state, initialization callback, optional security onboarding hook and the minimal Supabase Auth capability required to install the existing controller.
- Credential validation, Telegram OIDC/PKCE, recovery-code handling and MCP OAuth consent remain in their existing dedicated services; this migration does not duplicate or redefine those protocols.
- Unexpected asynchronous Telegram callback bootstrap failures are contained and surfaced through the auth status/logger boundary. They must not become unhandled promise rejections.
- The current-user bridge is authoritative for the legacy runtime; a failing logger must never interrupt the fallback window-state mirror. Google OAuth must return a redirect URL before the controller reports success.


## TypeScript auth form controller boundary

- `src/application/auth-form-controller.ts` is the authoritative typed implementation for login, registration, password reset, recovery-code/phrase login, Telegram login/callback and Google OAuth form orchestration.
- Supabase Auth methods, browser Window globals, DOM inputs/buttons, logging and app-bootstrap callbacks are represented by explicit ports. Existing provider-specific protocols remain in `TelegramAuthService` and `RecoveryCodesService`.
- Credential validator, Telegram and recovery JavaScript modules expose declaration contracts; the declarations do not replace runtime validation of credentials, OIDC state/PKCE, recovery secrets or server responses.
- The generated JavaScript ESM entrypoint remains the runtime compatibility surface. This migration does not change Supabase configuration, database/RLS, Signal or token wire formats.


## TypeScript direct-chat application boundary

- `src/application/direct-chat-service.ts` owns username profile lookup, signed-avatar URL enrichment and the start-direct/secret-direct RPC boundary.
- `src/application/compose-chat-service.ts` owns user-prompted direct and secret-direct creation orchestration. Both consume shared typed profile-query/RPC ports from `src/domain/chat-service-contracts.ts`.
- Account identity is captured before asynchronous lookup/RPC work and revalidated before conversation reload/navigation. Idempotency keys include the initiating account, so one account's pending operation does not block another account's equivalent action.
- A successful RPC response without a non-empty conversation ID is an error, not a successful no-op. Existing Supabase RPC names and argument shapes are unchanged.
- These types describe trusted adapters only; Supabase authorization and runtime validation remain authoritative.


## TypeScript group command boundary

- `src/application/group-command-service.ts` is the authoritative strict TypeScript source for group creation, public/invite joins, group settings, membership changes, role updates, avatar storage, invite lifecycle and ownership transfer.
- The service retains the existing Supabase RPC names, argument keys, `avatars` storage bucket and JavaScript ESM import path. The generated runtime is maintained by `scripts/sync-typescript-runtime.mjs`.
- Supabase response payloads are treated as untrusted: profile rows, group identifiers and settings records are narrowed before their fields are read or passed to UI navigation.
- Mutations remain serialized per operation key. Post-commit modal, refresh and logging failures do not turn a committed server mutation into an apparent failure that could trigger duplicate retries.
- A missing Supabase client produces a controlled Result failure inside the operation boundary. No database schema, RLS policy, group RPC contract, Signal/E2E protocol or storage policy is changed.


## TypeScript Zladen owner-settings boundary

- `src/application/zladen-settings-controller.ts` owns the owner-only settings page, profile form binding, avatar preview lifecycle and profile-save interaction.
- It consumes the typed `ZladenBotService` profile API rather than duplicating the system-bot Edge Function contract.
- Profile fields returned by the service are narrowed before being assigned to DOM inputs; avatar previews use revocable object URLs and the existing 3 MiB/JPEG-PNG-WebP client-side selection guard.
- The controller retains the existing Tools page, DOM selectors, CSS classes and JavaScript ESM compatibility path. No server, SQL, RLS or bot command behavior changes.


## Imperial session authorization projection

- `src/application/imperial-session-controller.ts` owns the current-account admin/role and notification-badge projection.
- Role and notification reads have independent request generations and validate the captured user ID again before applying results; disposal invalidates both request streams.
- Switching accounts clears admin role, member number and notification count from controller state and synchronizes the cleared values to `IMPERIAL_FEATURES`. Logging failures cannot change authorization or badge state.
- Supabase remains authoritative for role access; this controller does not grant permissions or modify RLS.


## Zлыдя group console TypeScript ownership

The complete group console is TypeScript-owned. The typed boundary covers Supabase queries/RPC, signed-in user, bot profile service, legacy window actions and DOM event delegation. Group access remains restricted to owner/admin roles; plaintext commands are refused in secret and E2E-protected conversations; asynchronous group and analytics requests are generation-guarded against stale UI writes. The existing JavaScript ESM entrypoint is generated from this source.


## Bot platform controller TypeScript ownership

The bot workspace controller is TypeScript-owned. The typed boundary covers the browser document, event delegation, bot management API, Supabase project/file/version records, runtime-state queries and editor lifecycle. Project paths are validated before persistence, stale async operations are fenced by view epochs, tokens remain one-time display values, and user bot code is not executed in the browser UI; execution remains delegated to the isolated bot runtime.


## Runtime migration inventory — 2026-12-29

- Runtime manifest: **128 TypeScript-owned modules** with generated JavaScript ESM entrypoints.
- Current inventory baseline: 194 JavaScript runtime modules; 64 JavaScript-only modules remain. TypeScript ownership is **66.0%** by runtime-module count.
- The inventory measures unique runtime modules, not source lines or completeness of all application features.


## Navigation pages controller TypeScript ownership

The More/Tools secondary navigation controller is TypeScript-owned. Its typed boundary covers page tile metadata, the browser document, legacy window actions, navigation activation and section rendering. Existing Tools destinations and the five financial workspace entries are preserved.


## Navigation pages controller ownership — 2026-12-29

- The More/Tools secondary navigation controller is TypeScript-owned with explicit page-tile, browser-window, navigation callback and DOM contracts.
- Runtime migration inventory: 129/194 modules (66.5% by module count).


## Settings shell TypeScript ownership

The settings modal shell is TypeScript-owned. The typed boundary covers privacy preferences, appearance/language readers, browser window actions, modal rendering and scoped DOM event bindings. The controller binds controls only to the modal instance captured by the current open sequence and preserves the parent settings return callback when child settings screens replace the modal.


## Settings shell TypeScript ownership — 2026-12-29

- Settings shell and modal-scoped theme, language, privacy, security and integration actions are now TypeScript-owned.
- Runtime migration inventory: 130/194 modules (67.0% by module count).


## Composer chrome TypeScript ownership

- The composer chrome controller is TypeScript-owned; the JavaScript ESM file is generated from the typed source and retains the established global bridge names.
- Browser document/window access is represented by narrow structural ports, while send, notification, logger, focus, resize and delegated attachment behavior remain behind explicit contracts.
- Lifecycle entrypoints tolerate execution before the DOM/window exists. DOM hook installation can be retried after dynamically mounted controls appear and uses per-element binding markers to avoid duplicate listeners.
- No message persistence, attachment upload, voice capture or cryptographic behavior is moved into this controller.
- Current runtime inventory: 140/194 JavaScript modules have TypeScript-owned source (72.2%); 54 remain JavaScript-only.


## Channel directory controller runtime TypeScript ownership

- The channel directory runtime is now TypeScript-owned end-to-end with the existing controller wrapper and repository contracts. The wrapper imports the typed runtime source; the browser/Node .js path remains a generated ESM compatibility artifact.
- Directory records and repository results are narrowed at the boundary. DOM event targets, search/category/scope controls, navigation actions and logger context are typed explicitly.
- Existing category/search/subscription filtering, safe avatar URL policy, delegated open/join actions, request-sequence stale-response fencing, and dispose cleanup are preserved.
- Current runtime inventory: 141/194 JavaScript modules have TypeScript-owned source (72.7%); 53 remain JavaScript-only.


## Chat audience composition TypeScript ownership

- The chat audience composition root is TypeScript-owned and checks the shared Supabase query port against both ChatInfoController and PinnedMessagesController contracts.
- Global window entrypoints, state-container registration, lifecycle callbacks, profile identity normalization and message-pin upsert payloads are explicitly typed.
- Existing browser globals, modal ownership, message pin conflict target and controller lifecycle behavior remain unchanged. No SQL, RLS or E2E cryptography changed.
- Current runtime inventory: 142/194 JavaScript modules have TypeScript-owned source (73.2%); 52 remain JavaScript-only.


## Report service runtime TypeScript ownership

- The report service implementation is TypeScript-owned and shares the public report contracts; the handwritten runtime declaration file has been retired.
- The runtime's report type/reason allowlists, DOM input validation, username lookup, self-report prevention, 2,000-character detail cap, persistence payloads and modal listener lifecycle remain intact.
- JavaScript ESM compatibility is generated by the central TypeScript runtime sync script. No SQL, RLS or moderation policy changes.
- Current runtime inventory: 143/194 JavaScript modules have TypeScript-owned source (73.7%); 51 remain JavaScript-only.


## Recovery codes runtime TypeScript ownership

- The recovery-code service runtime is TypeScript-owned and shares the public recovery client/session contracts; its handwritten runtime declaration has been retired.
- Session account-switch fencing, server-only recovery credential handling, phrase validation, one-time code format checks, seed-only flows and Supabase Auth exchanges remain unchanged.
- Cryptographic phrase algorithms, server-side HMAC/derivation, SQL migrations and Edge Function code are untouched.
- Current runtime inventory: 144/194 JavaScript modules have TypeScript-owned source (74.2%); 50 remain JavaScript-only.


## Feed and legacy bootstrap composition TypeScript ownership

- The feed publisher surface and remaining classic bootstrap entrypoint surface are TypeScript-owned.
- Feed publisher global ownership restoration, container/lifecycle registration, legacy wrapper names and order, auth startup sequencing, and background message-decoration/read-receipt scheduling are preserved.
- Current runtime inventory: 146/194 JavaScript modules have TypeScript-owned source (75.3%); 48 remain JavaScript-only.


## Channel settings renderer boundary and TypeScript ownership

- Extracted channel settings HTML projections (shell, member roster, moderation, group options and invite list) into a dedicated renderer module. The controller now owns event handling, repository reads, lifecycle and modal orchestration; rendering is a separate boundary.
- The renderer has explicit channel, member, moderation, group, invite and permission contracts in TypeScript. The browser-compatible JavaScript module is generated from that source by the central runtime sync manifest.
- Existing controller exports remain re-exported for compatibility. Owner protection, escaped user-controlled values, Telegram bridge visibility and fail-closed expired-invite presentation are covered by focused regression tests.
- Current runtime inventory: 147/195 JavaScript modules have TypeScript-owned source (75.4%); 48 remain JavaScript-only.


## Conversation session composition TypeScript ownership

- Migrated the conversation-session composition root to TypeScript with explicit repository, client, window, container, lifecycle, event bus and logger boundaries.
- Typed the returned controller graph and auth subscription boundary while preserving startup ordering, activity hydration, E2E preview events, global ownership flags and idempotent cleanup behavior.
- Generated JavaScript remains the browser/Node ESM compatibility artifact. No query semantics, RLS, database schema or E2E cryptography changed.


## Channel settings controller TypeScript ownership

- Migrated the channel settings controller to TypeScript after separating pure HTML projection into `channel-settings-renderer.ts`. The controller now owns modal lifecycle, event delegation, permission checks, ancillary reads and Telegram bridge orchestration; renderer functions remain a distinct presentation boundary.
- Added typed channel, repository, ancillary-result and dependency contracts while preserving existing named renderer exports and legacy browser commands.
- The generated JavaScript runtime remains the compatibility artifact. No Telegram Edge Function, database, RLS or E2E cryptography behavior changed.


## Chat runtime composition TypeScript ownership

- Migrated the in-chat runtime composition root to TypeScript. The boundary explicitly describes the Supabase client, E2E media dependencies, user/conversation/message readers, logger, container, lifecycle, document and window ports, plus the controller graph it returns.
- Preserved construction order and ownership flags for read receipts, decorations, message rendering, pinned messages, voice, typing and own-presence controllers; cleanup remains registered with the existing lifecycle owner.
- Current runtime inventory: 150/195 JavaScript modules have TypeScript-owned source (76.9%); 45 remain JavaScript-only.


## Channels composition TypeScript ownership

- Migrated the channels composition root to TypeScript. It now declares the container/lifecycle/logger ports and the complete controller graph while keeping the legacy browser-command adapter and event wiring explicit.
- Preserved channel directory/feed/settings/controller initialization, the shared fail-closed plaintext gate, Telegram-related window command routes, invite creation validation, and cleanup ownership.
- Current runtime inventory: 151/195 JavaScript modules have TypeScript-owned source (77.4%); 44 remain JavaScript-only.
