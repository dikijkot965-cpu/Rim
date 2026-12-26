# RIM — Product & Engineering Roadmap

> Living engineering charter for turning RIM (Русский Императорский Мессенджер) into a dependable, secure, maintainable application. This document describes intended architecture and acceptance criteria; it is not a claim that every item is already implemented.

**Status baseline:** 2026-12-26  
**Current code posture:** RIM is in a staged JavaScript/TypeScript transition. The `src/` tree contains 37 strict TypeScript runtime modules plus three shared `.d.ts` declaration files and 189 committed JavaScript runtime files. The sync manifest covers all 37 TypeScript runtime modules and generates their JavaScript ESM compatibility entrypoints before tests/builds. The remaining 152 JavaScript-only modules are not yet covered by strict TypeScript. This is an incremental typed foundation, not project-wide type safety.  
**Current production posture:** the repository retains its Supabase-backed services, Signal-based E2E subsystem and Cloudflare static build. E2E reactions and cross-scope forwarding remain incomplete. Production deployment is a separate, explicitly authorized operation.

## 1. Product principles

1. **Correctness before feature count.** A message must not silently disappear, duplicate, reorder unpredictably, or appear delivered when it is not.
2. **Privacy by construction.** E2E content, keys, search terms, and decrypted attachments stay on trusted devices. Server-side metadata is minimized.
3. **No silent downgrade.** A protected conversation never falls back to plaintext because a component, key, schema, or network path is unavailable.
4. **One source of truth per concern.** Domain rules, application orchestration, infrastructure adapters, and UI composition have explicit boundaries.
5. **Recoverable operations.** Sending, uploads, edits, deletion, and synchronization use stable operation IDs, idempotency, and observable state transitions.
6. **Progressive migration.** Replace JavaScript with TypeScript in tested vertical slices. Keep working runtime behavior and public contracts stable during migration.
7. **Production changes are deliberate.** Schema changes, policy changes, secret changes, and deployments require explicit review and verification.
8. **Accessibility and performance are product requirements**, not final polish.

## 2. Target architecture

Use a modular, ports-and-adapters architecture:

- **Domain:** pure entities, value objects, invariants, parsing and validation. No DOM, Supabase, network, or global state.
- **Application:** use cases and orchestration. Depends on domain contracts and injected ports.
- **Infrastructure:** Supabase repositories, Storage, Signal relay, IndexedDB, browser APIs, push and platform adapters.
- **Composition:** constructs services, binds lifecycle, and connects application events to UI.
- **Presentation:** feature-owned UI components, view models, accessibility and interaction state.
- **Platform:** browser/PWA, Android wrapper, future desktop shell. Platform-specific behavior stays behind adapters.

Target dependency direction:

`presentation → application → domain`  
`infrastructure → application ports + domain`  
`composition → all layers`

Avoid importing infrastructure from domain/application. Avoid adding new `window.*` globals. Existing legacy globals are compatibility boundaries and should be removed only after callers are migrated and regression-tested.

### Module ownership

Each feature owns its domain contracts, application services, infrastructure adapters, UI composition, and tests. Cross-feature calls go through explicit application interfaces or typed events—not direct DOM mutation or shared mutable globals.

## 3. TypeScript migration programme

**2026-12-26 checkpoint:** The strict runtime manifest covers 37 modules, including profile Realtime synchronization and avatar image processing, including own-presence heartbeat, connection status, peer-avatar storage and DOM lifecycle, reply-target composer state, conversation shell/open/navigation, typing, read receipts, message commands/outbox/search/timeline, forwarding, pinned messages, and channel feed/policy modules. Remaining work should prioritize high-risk application boundaries and stale-session regressions.

### Goals

- Strict type checking for application-owned TypeScript.
- Branded identifiers for user, conversation, message, device, operation and storage object IDs.
- Discriminated unions for message kinds, E2E scope states, delivery states and application events.
- Typed repository ports and typed Supabase row mappers.
- Runtime validation at trust boundaries: network payloads, local storage, URL/deep-link input and persisted legacy data.
- No `any` at security-sensitive boundaries without a documented narrow adapter.
- Generated Supabase database types must be checked against migrations and production schema before use.

### Migration rules

1. Establish shared type contracts first; do not rename a large set of `.js` files in one operation.
2. Convert pure domain modules first, then application services, then infrastructure, then UI composition.
3. Convert one vertical slice end-to-end (for example message delivery) so imports, tests, bundling and runtime behavior are proven.
4. Preserve ESM import paths and browser bundling. The existing esbuild pipeline can transpile TypeScript, but transpilation alone is **not** type checking.
5. Add a pinned TypeScript compiler to the lockfile before making strict type checking a required CI gate. The initial contract check is isolated and must not be misrepresented as project-wide type safety.
6. Do not use blanket `@ts-nocheck`, mass `any`, or broad suppression to make migration green.
7. Keep JavaScript tests runnable until their corresponding modules have migrated; then move tests deliberately to TypeScript or retain JS integration harnesses where appropriate.
8. Remove duplicate JS implementations only after all imports, build outputs, test coverage and rollback paths are accounted for.

### Initial migration order

- [x] Add an initial TypeScript contract module for message and E2E boundaries.
- [x] Introduce the strict TypeScript 5.9.3 compiler invocation and required typecheck CI gate. The compiler is pinned in the npm script via `npx`; moving it into `devDependencies` and the lockfile remains a reproducibility follow-up.
- [x] Convert `src/domain/message.js` and `src/domain/outbox.js` as one tested domain slice.
- [x] Convert the message outbox application service and its injected ports. Message command service migration remains open.
- [ ] Convert message command service and its ports.
- [ ] Convert message repository and Supabase row mappers.
- [ ] Convert E2E runtime interfaces, local message store and relay adapters.
- [x] Convert the message timeline controller with typed repository, Realtime, offline-cache and E2E local-history ports; guard catch-up commits by subscription epoch.
- [x] Convert forwarding service to strict TypeScript; verify both source and destination E2E scope before server-side copying, and make modal listener binding idempotent. Cross-scope E2E forwarding remains unimplemented.\n- [x] Convert message search controller.\n- [ ] Convert remaining reaction application services.
- [ ] Convert composition and presentation feature-by-feature.
- [x] Convert conversation navigation/open controllers and the viewport controller.\n- [x] Convert channel-feed date, gesture, media URL, tab and plaintext/E2E policy helpers.
- [x] Convert pure delivery, connection, conversation, channel and membership domain helpers.
- [ ] Reach zero untyped application-owned JavaScript; keep only deliberate platform/legacy adapters.

## 4. Messaging: delivery, history and synchronization

### Delivery state machine

Represent delivery states explicitly: `composing → queued → encrypting → submitted → accepted → delivered`, with terminal or recoverable `failed` and `cancelled` states where applicable. Do not equate server insert, relay acceptance, recipient delivery, or read receipt.

Requirements:

- One stable `client_message_id` per user intent, reused across retries and queue transitions.
- Server uniqueness and conflict verification; a reused ID with different immutable payload must fail.
- Durable outbox with account and conversation ownership, bounded retry/backoff, cancellation and recovery after reload.
- Explicit acknowledgement semantics for server persistence, Signal relay acceptance, device receipt and read receipt.
- Idempotency for text, media, voice, forwarding and other message classes—not only text.
- Realtime reconciliation must merge by stable identity without duplicate bubbles or scroll jumps.
- Clock skew must not corrupt ordering; server timestamps and deterministic tie-breakers define canonical order.

### Sparse history and navigation

- Maintain independent loaded ranges/windows, not a false assumption that all history is contiguous.
- Support initial latest page, older/newer paging, jump-to-message and search-result anchors.
- Merge overlapping windows by canonical message ID and preserve disjoint windows.
- Track per-window cursors and loading/error states.
- Persist only safe navigation metadata when useful; never persist decrypted E2E content outside the encrypted local store.
- Test deleted anchors, unavailable messages, empty ranges, realtime inserts during paging and account switching.

### Message features

- Replies, edits, deletes, pins, saved messages, forwarding, reactions, polls, scheduled messages and media galleries use explicit permissions and typed operations.
- Each operation has authorization checks in application logic and server-side RLS/RPC where server state is involved.
- Optimistic UI must be reversible and reconciled with authoritative state.
- Avoid coupling a UI action to arbitrary DOM selectors or hidden global functions.

## 5. End-to-end encryption

Signal Protocol remains the cryptographic protocol authority. RIM-specific code must not invent replacement cryptography or export long-lived private keys.

### Scope and device lifecycle

- Explicit protected-scope state: off, pending, required, unavailable/quarantined.
- Membership and scope epoch are checked for every incoming protected event.
- Device registration, linking, revocation, key rotation and recovery have auditable state transitions.
- Multi-device synchronization is authenticated and does not expose plaintext to the relay.
- A missing SDK, unverified device, stale epoch or failed decryption fails closed.

### Encrypted events

Define versioned, discriminated application event types for text, media, reactions, edits, deletes, receipts and future features. Each event needs a stable operation ID, scope ID/type/epoch, sender/device context, schema version and bounded payload. Signal authenticates/encrypts transport; application authorization checks current membership and event semantics.

**Reactions (not yet implemented for E2E):**
- Add a dedicated encrypted reaction event.
- Validate target message belongs to the same protected scope and is available locally.
- Store reaction state in the encrypted local database, keyed by scope/message/actor/emoji.
- Use operation IDs and deterministic toggle semantics to handle duplicates and reordering.
- Project local reaction state into the timeline.
- Never write E2E reactions to plaintext `message_reactions`.

**Forwarding (not yet implemented for cross-scope E2E):**
- Read source content only from the authorized local decrypted store.
- Authorize source read and target send independently.
- Create a new message identity and a new encrypted event in the destination scope.
- For attachments, download ciphertext, authenticate/decrypt locally, then encrypt under a fresh destination media key and upload to the destination scope.
- Never reuse source media keys, descriptors, object paths or recipient lists across scopes.
- Make the operation resumable and idempotent; avoid partially visible target messages if media transfer fails.
- Sender attribution/hide-sender behavior must be explicit and privacy-reviewed.

### Local data and search

- Encrypt local message records and metadata with account-scoped keys.
- Clear or cryptographically isolate account state on sign-out/account switch.
- Search E2E messages locally only; never send plaintext queries or decrypted snippets to Supabase, analytics or logs.
- Bound cache sizes and define eviction/export/recovery behavior.
- Corrupt local records are skipped or quarantined, never interpreted as plaintext.

## 6. Media, voice and files

- Private Storage buckets with narrow object path conventions and membership-bound RLS.
- Server rejects plaintext writes into E2E scopes.
- MIME sniffing, size limits, extension allowlists, content hash verification and safe previews.
- Signed URLs are short-lived and scoped; no public bucket for private chat content.
- Upload lifecycle: local validation → encryption → upload → encrypted descriptor send → recipient verification/download → local decrypt.
- Clean up abandoned ciphertext objects without deleting referenced media.
- Voice messages share the same encrypted media pipeline; recording lifecycle handles cancel, permission denial, interruption, backgrounding and retry.
- Playback URLs and object references are revoked when no longer needed.
- Never claim an upload is delivered until the required acknowledgement is observed.

## 7. Calls and real-time presence

- Calls require explicit permission, consent, clear call state and reliable teardown.
- Evaluate WebRTC/LiveKit and self-hosted options against operational cost, privacy, TURN reliability, mobile background behavior and scale; do not hardwire a vendor before a documented decision.
- Presence is advisory and expires; it must not be used as an authorization control.
- Typing indicators and presence payloads are minimized and rate-limited.
- Test reconnects, network changes, permission denial, multi-device sessions and resource cleanup.

## 8. Communities, channels and moderation

- Clear role and permission matrix for owner, administrator, moderator, member and guest.
- Server-side authorization for membership, channel settings, moderation and administrative actions.
- Auditable moderation log with actor, target, reason, timestamp and reversible action where appropriate.
- Anti-spam/rate-limit controls must not expose private message content to moderators in E2E spaces.
- Channel feed supports media, reactions, pinned posts, search, scheduled publication and role-specific controls.
- Group/channel membership changes trigger appropriate E2E epoch/device rekey policy before further protected delivery.

## 9. Search, navigation and notifications

- Unified search indexes only data the user is authorized to see.
- E2E search is device-local and encrypted at rest.
- Search results navigate to sparse history anchors without losing current context.
- Notifications disclose the minimum content allowed by user privacy settings; E2E notification previews default to safe behavior.
- Deep links validate destination, account, membership and message existence before navigation.
- Notification deduplication uses stable event IDs.

## 10. Finance and marketplace boundaries

Financial features must be isolated from chat delivery and use a separate ledger domain. Monetary values use integer minor units or exact decimal representations—never floating-point arithmetic for balances. All transfers and order operations are server-authoritative, transactional, idempotent and auditable. Separate product-marketplace features from financial custody, brokerage or regulated services; do not imply regulated capabilities without legal, operational and security review.

## 11. Reliability, security and operations

- CI: unit, integration, browser smoke, security regression, E2E two-account tests, build integrity and dependency audit.
- Database: migration review, schema drift detection, RLS policy tests and rollback strategy.
- Observability: structured logs with correlation IDs; no tokens, private keys, plaintext E2E bodies or sensitive payloads.
- Error taxonomy: actionable user errors, retryable transport errors, authorization errors and invariant violations.
- Capacity: measure concurrency, message throughput, fanout, storage, realtime connections and cold-start behavior before claiming a scale target.
- Resilience: offline mode, reconnect, idempotent retries, queue recovery, bounded memory and graceful degradation.
- Security: threat model, dependency pinning, secret scanning, CSP, secure headers, abuse controls and incident response.
- Supply chain: reproducible lockfile installs, pinned CI actions, minimal build output and artifact provenance.

## 12. UX, accessibility and client quality

- Consistent navigation and predictable back/close behavior across chat, channel, profile, settings and media views.
- No layout jumps when chat data, avatar, cover, title or last-message state arrives.
- Keyboard navigation, screen-reader labels, focus management, reduced motion and adequate contrast.
- Responsive behavior for narrow phones, tablets and desktop widths.
- Loading, empty, offline, retry and permission-denied states are designed explicitly.
- Avoid blocking startup on optional features; lazy-load expensive media, editor, music and cryptographic modules while keeping protected chat fail-closed.

## 13. Testing strategy

Every feature slice includes:

1. Domain unit tests for invariants and edge cases.
2. Application tests with fake ports for ordering, retries, cancellation and authorization.
3. Infrastructure contract tests against realistic Supabase query/RLS behavior.
4. Integration tests for composition and realtime event wiring.
5. Browser tests for visible user journeys and accessibility.
6. Security regression tests for plaintext fallback, cross-account leakage, scope confusion and authorization bypass.
7. Performance tests for large history, large media and reconnect storms.

Critical acceptance journeys:
- send once under timeout/retry and observe one canonical message;
- queue offline, reload, reconnect and reconcile without duplicate;
- jump from search to an older sparse window and continue both directions;
- switch accounts while E2E work is pending without cross-account writes;
- E2E text/media/voice across two accounts and multiple devices;
- reject stale-epoch/non-member/unauthenticated E2E events;
- E2E reactions remain local/encrypted and converge under duplicate/reordered events;
- E2E forwarding re-encrypts media for the destination scope;
- no private storage object is readable by a non-member;
- production build contains no server-only files or secrets.

## 14. Delivery phases and gates

### Phase A — Foundation (current)
- Establish roadmap and shared TypeScript contracts.
- Add a reproducible TypeScript compiler/typecheck gate.
- Convert message/outbox domain slice with parity tests.
- Audit E2E event boundaries and local-store schema before feature implementation.

### Phase B — Messaging integrity
- Durable idempotency for every message class.
- Sparse history persistence/navigation.
- Typed repository ports and realtime reconciliation.
- Complete E2E reactions with two-account and duplicate/reordering tests.

### Phase C — Protected media and forwarding
- Complete resumable encrypted media lifecycle.
- Implement cross-scope E2E forwarding with fresh destination encryption.
- Add attachment, voice and failure-injection tests.

### Phase D — Application architecture
- Continue vertical TypeScript migration by feature.
- Replace legacy globals with typed composition interfaces.
- Split oversized application/composition modules and enforce dependency boundaries.
- Consolidate error handling and lifecycle ownership.

### Phase E — Product completeness
- Calls, communities, search, notifications, profiles, settings and admin surfaces to agreed acceptance criteria.
- Accessibility and performance budgets.
- Android/PWA parity and installation/update reliability.

### Phase F — Production readiness
- Threat-model review, external security review where appropriate, RLS/storage audit, capacity test and disaster-recovery exercise.
- Staged rollout, feature flags, rollback and monitoring.
- Deployment only after explicit release approval.

A phase is complete only when code, tests, docs, CI evidence and operational prerequisites agree. A checklist item is not complete merely because a plan or UI placeholder exists.

## 15. Engineering session reporting

Every implementation session records:
- exact base and resulting commit;
- files changed and why;
- behavior implemented vs intentionally deferred;
- tests actually run and their run IDs/results;
- database/Storage/Edge Function changes, if any;
- production deployment status;
- known risks and next smallest verifiable slice.

**Non-goal:** this roadmap does not merge RIM with RIN or RIM Studio. They remain separate products and repositories/scopes unless an explicit architecture decision says otherwise.


## 16. TypeScript migration execution checkpoint — 2026-12-24

The first runtime vertical slice is now implemented rather than only specified:

- `src/domain/message.ts` owns message-body normalization, secure client-message ID creation/validation, image attachment validation and sender identity checks.
- `src/domain/outbox.ts` owns typed outbox records, immutable lifecycle transitions, retry eligibility and network-error classification.
- `src/application/message-outbox-service.ts` owns the typed account-scoped offline queue, persistence boundary, Web Locks coordination, send/retry flow and auth/online listener lifecycle.
- The runtime `ClientMessageId` brand is shared with `message-contracts.ts`; the typecheck rejects accidental substitution of arbitrary strings or unrelated identifiers.
- JavaScript ESM compatibility entrypoints remain available for direct source-serving clients. `scripts/sync-typescript-runtime.mjs` regenerates those files from TypeScript with the repository's pinned esbuild before checks, tests and Cloudflare builds. The browser and Node runtime therefore continue to execute ordinary JavaScript; this migration does not depend on experimental Node TypeScript loading.
- `npm run verify` now includes the strict TypeScript compiler. CI separately exercises the committed compatibility entrypoints and the generated runtime entrypoints.

The slice retains the existing message ID, retry timing, account isolation, Web Locks, auth listener and offline behavior. It does not change the Signal wire protocol, plaintext/E2E boundary, database schema, RLS, Storage policies or production deployment.

**Still not implemented:** typed message-command service/repositories, E2E reaction runtime events, E2E forwarding, encrypted media destination re-encryption, and the remaining application/composition migration. Proposed E2E contracts remain non-runtime declarations until their authorization, persistence and two-account integration tests exist.


## 17. TypeScript migration execution checkpoint — 2026-12-25

The incremental migration has expanded from the initial message/outbox slice into navigation and core domain helpers.

- PR #111 (`refactor(types): migrate conversation navigation controllers`) was reviewed against its CI and squash-merged to `main` as `e843baa78ea2ecc27301b01ff34b84e73eaa3f4a`.
- The current `src/` TypeScript source set is: `domain/message-contracts.ts`, `domain/message.ts`, `domain/outbox.ts`, `domain/delivery.ts`, `domain/connection.ts`, `domain/conversation.ts`, `domain/channel.ts`, `domain/membership.ts`, `application/message-outbox-service.ts`, `application/viewport-controller.ts`, `application/conversation-navigation-controller.ts` and `application/conversation-open-coordinator.ts`.
- `scripts/sync-typescript-runtime.mjs` generates the corresponding JavaScript compatibility entrypoints. Existing browser/Node ESM imports and the established runtime paths remain unchanged.
- Compile-time tests cover delivery status unions, receipt timestamp types, connection state/severity unions, conversation field/date contracts, channel role/validation contracts, membership role unions and navigation contracts.
- Existing runtime suites remain JavaScript and exercise the established behavior for delivery, connection, conversation ordering/titles/previews, channel validation/permissions and membership authorization.
- The final code commit for this checkpoint is `ce8f60b010fd137ee47a6c9a98eb2b4aa8596fe7`. Its GitHub TypeScript workflow, strict typecheck, generated-runtime compatibility checks, build and platform verification all completed successfully. GitHub Pages deployment completed successfully.
- Seven external Cloudflare Workers Builds checks (`rim`, `rimx2`, `rimx3`, `rimx4`, `rimx7`, `rimx8`, `rimx9`) reported failures. These are separate from the successful GitHub build/typecheck/verification and Pages deployment; their failure cause is not established by this checkpoint.
- No SQL migration, Supabase schema/RLS policy, Edge Function, Signal protocol, cryptographic behavior, message payload or E2E wire contract was changed in this TypeScript expansion.

**Remaining boundary:** 174 source modules under `src/` are still JavaScript-only. TypeScript is not yet a whole-project guarantee; `bot-runtime/`, `cloudflare-pages/`, legacy assets and most application/infrastructure modules remain outside strict TypeScript coverage. The compiler is pinned by version in the npm script but is not yet a declared `devDependency` in `package-lock.json`.

**Next migration slice:** type the message-command service and its validation/authorization ports, then the message repository and Supabase row mappers. Preserve runtime validation at every external boundary; do not treat compile-time interfaces as validation of untrusted data.


## 18. TypeScript messaging repository and send-policy checkpoint — 2026-12-25

The next messaging infrastructure slice is now implemented and verified:

- `src/infrastructure/supabase/message-repository.ts` (417 lines) defines the typed Supabase query port, message row/cursor/realtime payload contracts, bounded history windows, search result handling, idempotent inserts, scoped mutations and reaction results.
- The repository preserves the existing fail-closed server-search rule: it checks `conversations.e2e_mode === 'off'` before querying message bodies. Unknown, pending and E2E modes do not perform plaintext body search.
- Message inserts retain the existing `sender_id,client_message_id` idempotency key and compare canonical payload fields before accepting an existing row. A reused key with a different payload remains an explicit conflict.
- Request timeout and optional AbortSignal behavior remain in the repository boundary. Cursor ordering remains the composite `created_at,id` ordering used for stable history pagination.
- `src/domain/send-policy.ts` moves send-rate and rolling-burst rules to strict TypeScript, with typed policy options and a discriminated allow/deny result.
- `src/core/result.d.ts` supplies generic declarations for the existing JavaScript `Ok`/`Err` helpers so strict TypeScript consumers do not inherit implicit-any result contracts.
- The runtime synchronization manifest now includes both modules. The TypeScript workflow runs existing JavaScript repository/send-policy regression suites before generation and runs them again against the generated JavaScript entrypoints.
- Compile-time contracts cover repository identifiers, cursors, realtime event payloads, and send-policy numeric parameters.
- CI run `51802073198` passed strict typecheck, committed-runtime regression tests, generated-runtime generation and generated-runtime regression tests.
- Full build/verification run `51802073185` passed browser smoke tests, architecture/syntax checks, isolated bot runtime smoke tests, the complete unit/regression suite, Signal relay integration tests and release-input packaging.
- Platform hardening run `51802073175` passed. Pages build/deployment run `51802071963` passed. The build workflow then published verified browser assets in commit `bba4878eb878639ea64aac307f1c2bc88575d710`.
- Seven external Cloudflare Workers Builds checks (`rim`, `rimx2`, `rimx3`, `rimx4`, `rimx7`, `rimx8`, `rimx9`) still report failures. The GitHub workflow evidence does not expose their underlying Cloudflare build logs, so their cause is not attributed to this TypeScript change.
- No SQL migration, Supabase schema, RLS policy, Edge Function, Storage policy, Signal protocol, cryptographic implementation, message wire payload or production database state was changed.

**Current TypeScript boundary:** 26 runtime modules are authored in TypeScript. The source tree still contains 163 JavaScript-only modules; the migration is not complete. The TypeScript compiler remains pinned in the `typecheck` script through `npx --package typescript@5.9.3`; adding it as a locked `devDependency` remains a reproducibility task.

**Next slice:** migrate `MessageCommandService` with explicit injected ports and typed operation results, then connect it to the typed repository contract. Preserve runtime validation for all data received from Supabase, storage, realtime, browser APIs and the E2E runtime. Do not change the Signal wire protocol as part of this migration.


## TypeScript migration checkpoint — MessageCommandService

The message mutation application boundary now has a TypeScript source at `src/application/message-command-service.ts`. Its constructor exposes explicit ports for repository mutations, account and conversation context, authorization, UI refresh/local-apply callbacks, notifications, and optional E2E adapters. The existing JavaScript entrypoint is generated from that source by `scripts/sync-typescript-runtime.mjs`, preserving browser imports while making the TypeScript module authoritative. The existing comprehensive `tests/message-command-service.test.js` suite is included in the TypeScript migration CI before and after runtime generation. Dynamic Signal and legacy storage payloads remain an explicitly marked adapter boundary; this checkpoint does not claim that all E2E wire payloads have been statically modeled.


## TypeScript auth entrypoint checkpoint — 2026-12-26

- Migrated `src/application/auth-entrypoint.js` to authoritative strict TypeScript at `src/application/auth-entrypoint.ts`, retaining the existing generated ESM path and early-load ordering.
- Added explicit contracts for the browser bootstrap readiness barrier, app initializer, optional security onboarding hook and minimal auth client capability.
- Fixed an unhandled rejection during fire-and-forget Telegram callback bootstrap; unexpected failures are now surfaced through auth status and contained diagnostics.
- Added compile-time auth entrypoint contracts and runtime regressions for the existing email/Telegram entrypoint integration and callback failure path.
- Existing Telegram PKCE, recovery-code, Google OAuth and MCP OAuth services were not rewritten; no provider settings, SQL, RLS or token protocol changes.


## TypeScript auth form controller checkpoint — 2026-12-26

- Added `src/application/auth-form-controller.ts` as the authoritative typed auth-form orchestration module and registered its generated JavaScript entrypoint.
- Added explicit ports for Supabase Auth, browser Window globals, DOM controls, logging, signed-in callbacks and provider-specific services.
- Added declaration contracts for the existing credential validator, Telegram Auth service and recovery-code service.
- Preserved existing email, registration, password-reset, recovery, Telegram and Google flows; no provider configuration, SQL/RLS, Edge Function or token protocol changes.
- Added regression coverage for logger failure during current-user mirroring and Google OAuth responses that omit the redirect URL.


## TypeScript direct-chat services checkpoint — 2026-12-26

- Added authoritative TypeScript implementations for `DirectChatService` and `ComposeChatService`, with generated JavaScript ESM compatibility entrypoints.
- Added shared type-only contracts for Supabase profile queries/RPC, user identity and logging, plus the username-validator declaration.
- Added account-switch guards before post-RPC reload/navigation and scoped in-flight operation keys by initiating account.
- Direct and secret direct creation now reject missing conversation IDs instead of returning success with an unusable payload.
- Added runtime regressions for missing IDs, account switches during profile/RPC awaits and normalized username lookup.
- No SQL/RLS, Edge Function, E2E cryptography or Signal protocol changes.
- Current inventory before this slice: 40 runtime TypeScript modules and 147 JavaScript-only modules; after integration: 42 runtime TypeScript modules and 145 JavaScript-only modules (one additional type-only contracts file).
